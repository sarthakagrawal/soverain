/**
 * `@soverain/renown-identity` — edit-kind lint: semver for meaning.
 *
 * Contract: specs/contracts/r2-interfaces.rn §2.2 (the closed finding table,
 * pinned kinds/severities; the freeze rule with its two exemptions; honest
 * degradation when the §2.8 vocabulary is missing), §2.1 (the card structures
 * this reads), §2.8 (the drift vocabulary). `readCard` (§2.1) already emits
 * the structural findings it can determine purely from one card's tag tree —
 * `unclassified-edit`, the coarse (presence-only) `missing-drift`,
 * `bad-supersession`, `split-without-freeze`. `lintIdentity` owns everything
 * that needs more than one card, the registry, the lock, or the corpus: the
 * *valid* drift-subtree check (declared kind + scalar likelihood +
 * `judge(…)`), `vocabulary-missing`, `handle-without-card`,
 * `card-without-declaration`, `stale-lock`, `frozen-handle-use`, and
 * `invalid-pin`.
 *
 * `LockFile` and `GitHistory` are declared locally: `.renown/lock.json`
 * (§2.1 subtask 2) and `src/binding.ts` (§2.3) are sibling surfaces that have
 * not landed yet. Both types mirror the pinned contract shapes exactly so
 * that importing the real exports later is a no-op for callers of this file.
 */
import type { RagName, SourceSpan } from "@soverain/renown-core";
import type { RegistryEnvironment } from "@soverain/renown-index";
import { readCard, type CardFinding, type CardOutcome, type DriftAnnotation, type EntityCard } from "./cards.js";
import { lineageAsGitHistory, type Lineage } from "./binding.js";

// ─── Sibling surfaces not yet landed (§2.1 subtask 2, §2.3) ──────────────────

export interface LockClass {
  readonly label: string;
  readonly members: readonly string[];
}

export interface LockHandleEntry {
  readonly card: string;
  readonly cardSha256: string | null;
  readonly activeVersion: string | null;
  readonly versions: number;
  readonly classes: readonly LockClass[];
  readonly frozen: boolean;
}

export interface LockFile {
  readonly schema: "renown-lock/1";
  readonly registryDigest: string;
  readonly handles: Readonly<Record<string, LockHandleEntry>>;
}

export interface GitCommit {
  readonly sha: string;
  readonly committedAt: string;
}

export interface GitHistory {
  repoRoot(pathInside: string): string | null;
  blameLine(repoRoot: string, relPath: string, line: number): GitCommit | null;
  log(repoRoot: string, relPath: string): readonly GitCommit[];
  fileAtCommit(repoRoot: string, relPath: string, sha: string): string | null;
  isAncestor(repoRoot: string, ancestor: string, descendant: string): boolean;
}

// ─── The lint surface (§2.2) ──────────────────────────────────────────────────

/** Handle occurrences from the index, supplied by the caller (the CLI derives them). */
export interface HandleOccurrence {
  readonly handle: RagName;
  readonly ragId: string;
  readonly document: string;
  readonly span: SourceSpan;
  readonly pin: string | null;
}

export interface LintOptions {
  readonly corpusRoot: string;
  readonly environment: RegistryEnvironment;
  readonly cards: readonly CardOutcome[];
  readonly lock: LockFile | null;
  readonly git?: GitHistory | null;
  readonly lineage?: Lineage | null;
  readonly occurrences: readonly HandleOccurrence[];
}

export interface LintReport {
  readonly findings: readonly CardFinding[];
  readonly errorCount: number;
  readonly warningCount: number;
}

// ─── §2.8 vocabulary lookup ───────────────────────────────────────────────────

/** The six drift-kind tags (§2.8), all sharing the `drift-likelihood` dimension. */
const DRIFT_DIMENSION = "drift-likelihood";
const EXPLICIT_PIN = /^def-v[1-9][0-9]*$/;

function vocabularyDeclared(environment: RegistryEnvironment): boolean {
  return environment.dimensions.has(DRIFT_DIMENSION);
}

function driftKindDeclared(environment: RegistryEnvironment, kind: string): boolean {
  const tag = environment.tags.get(kind as RagName);
  return tag !== undefined && tag.dimension === DRIFT_DIMENSION;
}

/** §2.2's "valid `drift(…)` subtree": a declared kind tag, a scalar likelihood, and a `judge(…)` child. */
function isValidDrift(environment: RegistryEnvironment, vocabularyPresent: boolean, drift: DriftAnnotation): boolean {
  if (drift.likelihood === "" || drift.judge === null) return false;
  return vocabularyPresent ? driftKindDeclared(environment, drift.kind) : true;
}

// ─── Outcome helpers ──────────────────────────────────────────────────────────

function outcomeHandle(outcome: CardOutcome): RagName | null {
  if (outcome.ok) return outcome.card.handle;
  return outcome.findings[0]?.handle ?? null;
}

function outcomePath(outcome: CardOutcome): string {
  if (outcome.ok) return outcome.card.path;
  return outcome.findings[0]?.path ?? "";
}

function finding(
  kind: CardFinding["kind"],
  severity: CardFinding["severity"],
  handle: RagName,
  path: string,
  span: SourceSpan | null,
  message: string,
): CardFinding {
  return { kind, severity, handle, path, span, message };
}

// ─── §2.2 checks that need more than one card ────────────────────────────────

/** The deeper drift-subtree validity check §2.1's coarse `readCard` presence check cannot do. */
function driftValidityFindings(environment: RegistryEnvironment, card: EntityCard): readonly CardFinding[] {
  const vocabularyPresent = vocabularyDeclared(environment);
  const findings: CardFinding[] = [];
  for (const version of card.versions) {
    if (version.active || version.editKind === null || version.editKind === "clarify") continue;
    const valid = version.drift.some((drift) => isValidDrift(environment, vocabularyPresent, drift));
    if (!valid) {
      const degraded = vocabularyPresent
        ? ""
        : " (the §2.8 drift vocabulary is not declared in the effective environment — this check is degraded to structural presence only)";
      findings.push(
        finding(
          "missing-drift",
          "error",
          card.handle,
          card.path,
          null,
          `\`${version.atom}\`'s edit kind \`${version.editKind}\` has no valid \`drift(…)\` subtree (declared kind + scalar likelihood + \`judge(…)\`)${degraded}`,
        ),
      );
    }
  }
  return findings;
}

function vocabularyMissingFinding(environment: RegistryEnvironment): readonly CardFinding[] {
  if (vocabularyDeclared(environment)) return [];
  return [
    finding(
      "vocabulary-missing",
      "warning",
      "" as RagName,
      "renown-registry.json",
      null,
      "the effective environment declares no §2.8 drift vocabulary (drift-likelihood dimension absent) — drift lint is degraded to structural presence checks",
    ),
  ];
}

function declaredHandles(environment: RegistryEnvironment): ReadonlySet<string> {
  return new Set<string>([...environment.entities.keys(), ...environment.propositions.keys()]);
}

function declaredPath(environment: RegistryEnvironment, handle: string): string {
  return environment.entities.get(handle as RagName)?.card ?? environment.propositions.get(handle as RagName)?.card ?? "";
}

function crossReferenceFindings(environment: RegistryEnvironment, cards: readonly CardOutcome[]): readonly CardFinding[] {
  const findings: CardFinding[] = [];
  const declared = declaredHandles(environment);
  const present = new Map<string, CardOutcome>();
  for (const outcome of cards) {
    const handle = outcomeHandle(outcome);
    if (handle !== null) present.set(handle, outcome);
  }

  for (const handle of declared) {
    if (!present.has(handle)) {
      findings.push(
        finding(
          "handle-without-card",
          "error",
          handle as RagName,
          declaredPath(environment, handle),
          null,
          `declared handle \`${handle}\` has no readable card file`,
        ),
      );
    }
  }

  for (const [handle, outcome] of present) {
    if (!declared.has(handle)) {
      findings.push(
        finding(
          "card-without-declaration",
          "warning",
          handle as RagName,
          outcomePath(outcome),
          null,
          `card for \`${handle}\` parses but the handle is not declared in the effective environment`,
        ),
      );
    }
  }

  return findings;
}

function staleLockFindings(
  environment: RegistryEnvironment,
  cards: readonly CardOutcome[],
  lock: LockFile | null,
): readonly CardFinding[] {
  if (lock === null) return [];
  const findings: CardFinding[] = [];

  if (lock.registryDigest !== environment.digest) {
    findings.push(
      finding(
        "stale-lock",
        "warning",
        "" as RagName,
        ".renown/lock.json",
        null,
        "lock.json's registryDigest does not match the current effective environment",
      ),
    );
  }

  const byHandle = new Map<string, CardOutcome>();
  for (const outcome of cards) {
    const handle = outcomeHandle(outcome);
    if (handle !== null) byHandle.set(handle, outcome);
  }

  for (const [handle, entry] of Object.entries(lock.handles)) {
    const outcome = byHandle.get(handle);
    if (outcome === undefined || !outcome.ok) continue;
    if (outcome.card.sha256 !== entry.cardSha256) {
      findings.push(
        finding(
          "stale-lock",
          "warning",
          handle as RagName,
          outcome.card.path,
          null,
          `lock.json's cardSha256 for \`${handle}\` does not match the card's current bytes`,
        ),
      );
    }
  }

  return findings;
}

// ─── §2.2's freeze rule ───────────────────────────────────────────────────────

/**
 * The freeze commit: the oldest commit in the card's file history whose
 * content, read as a card, is already frozen (carries the split/merge
 * judgment). `null` when it cannot be determined (no git history, or the
 * history never shows a frozen state at all — the working copy just became
 * frozen and nothing is committed yet).
 */
function findFreezeCommit(
  git: GitHistory,
  repoRoot: string,
  environment: RegistryEnvironment,
  card: EntityCard,
): GitCommit | null {
  for (const commit of git.log(repoRoot, card.path)) {
    const content = git.fileAtCommit(repoRoot, card.path, commit.sha);
    if (content === null) continue;
    const outcome = readCard(content, card.path, card.handle, environment);
    if (outcome.ok && outcome.card.frozen) return commit;
  }
  return null;
}

/** Exemption (a): git available and the occurrence's introduction commit is ancestor-or-equal of the freeze commit. */
function exemptByGitHistory(
  git: GitHistory,
  corpusRoot: string,
  environment: RegistryEnvironment,
  card: EntityCard,
  occurrence: HandleOccurrence,
): boolean {
  const repoRoot = git.repoRoot(corpusRoot);
  if (repoRoot === null) return false;
  const introduction = git.blameLine(repoRoot, occurrence.document, occurrence.span.startLine);
  if (introduction === null) return false;
  const freezeCommit = findFreezeCommit(git, repoRoot, environment, card);
  if (freezeCommit === null) return false;
  return git.isAncestor(repoRoot, introduction.sha, freezeCommit.sha);
}

function explicitPinVersion(pin: string | null): number | null {
  if (pin === null || !EXPLICIT_PIN.test(pin)) return null;
  return Number(pin.slice("def-v".length));
}

function occurrenceFindings(
  options: LintOptions,
  cards: readonly CardOutcome[],
): readonly CardFinding[] {
  const findings: CardFinding[] = [];
  const git = options.lineage === undefined ? options.git ?? null : options.lineage === null ? null : lineageAsGitHistory(options.lineage);
  const byHandle = new Map<string, EntityCard>();
  for (const outcome of cards) {
    if (outcome.ok) byHandle.set(outcome.card.handle, outcome.card);
  }

  for (const occurrence of options.occurrences) {
    const card = byHandle.get(occurrence.handle);
    if (card === undefined) continue;

    const pinnedVersion = explicitPinVersion(occurrence.pin);
    if (occurrence.pin !== null && EXPLICIT_PIN.test(occurrence.pin)) {
      const exists = card.versions.some((version) => version.n === pinnedVersion);
      if (!exists) {
        findings.push(
          finding(
            "invalid-pin",
            "error",
            occurrence.handle,
            occurrence.document,
            occurrence.span,
            `pin \`${occurrence.pin ?? ""}\` names a version \`${card.handle}\` does not have`,
          ),
        );
      }
    }

    if (!card.frozen || occurrence.document === card.path) continue;

    const explicitPin = occurrence.pin !== null && EXPLICIT_PIN.test(occurrence.pin);
    const exemptGit = git !== null && exemptByGitHistory(git, options.corpusRoot, options.environment, card, occurrence);
    const exemptNoGit = git === null && explicitPin;
    if (exemptGit || exemptNoGit) continue;

    findings.push(
      finding(
        "frozen-handle-use",
        "error",
        occurrence.handle,
        occurrence.document,
        occurrence.span,
        `\`${occurrence.handle}\` is frozen; this unpinned use outside its card is not exempted`,
      ),
    );
  }

  return findings;
}

// ─── The public surface (§2.2) ────────────────────────────────────────────────

export function lintIdentity(options: LintOptions): LintReport {
  const findings: CardFinding[] = [];

  for (const outcome of options.cards) {
    findings.push(...outcome.findings);
    if (outcome.ok) findings.push(...driftValidityFindings(options.environment, outcome.card));
  }

  findings.push(...vocabularyMissingFinding(options.environment));
  findings.push(...crossReferenceFindings(options.environment, options.cards));
  findings.push(...staleLockFindings(options.environment, options.cards, options.lock));
  findings.push(...occurrenceFindings(options, options.cards));

  let errorCount = 0;
  let warningCount = 0;
  for (const f of findings) {
    if (f.severity === "error") errorCount += 1;
    else warningCount += 1;
  }

  return { findings, errorCount, warningCount };
}
