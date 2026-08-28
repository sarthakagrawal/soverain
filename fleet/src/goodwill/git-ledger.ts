/**
 * GitLedger — the repository's own engagements as Goodwill value evidence.
 *
 * Contract: O1 ruling (DECISIONS.rn 2026-08-20) — "internal value is modeled
 * on the general lens house system; the developer's revealed preferences are
 * what is merged, accepted, and deployed" — read over git-recorded
 * engagements, exactly the LedgerSource seam PLAN v2 §4 named GitLedger.
 * ADR-0041 §Consequences: SVRN rulings are dated attributed engagement lines
 * in git-committed `.rn` files, and this module is the reader that ingests
 * them.
 *
 * {<Three sources, one discipline. Merges to main come from
 * `git log --first-parent main --merges` (the developer's acceptance act is
 * the merge commit itself; a subject tag like `[ADR-0042]` joins the work
 * ref); gate verdicts come from DECISIONS.rn dated entries, and only entries
 * whose date AND verdict both parse cleanly are ingested — MERGE APPROVED is
 * an explicit-acceptance, SEND BACK a correction, everything else is left on
 * the floor rather than guessed at; SVRN rulings are `answer:` lines, read
 * under BOTH grammars this corpus actually carries — the ADR-0041 amendment
 * `answer: <yes|no|alternative> — (<decider>, <YYYY-MM-DD>) <words>` (one
 * record, dq1, at this writing) and the legacy pre-amendment
 * `answer: (<decider>, <YYYY-MM-DD>[, verbatim]) <words>` that every other
 * answered design-questions/*.rn record still uses. Reading only the amended
 * grammar left the ruling arm dead on the real corpus (eleven ratified
 * answers, zero ingested — dogfooding-closure-review-1.rn's finding);
 * parse-not-guess still holds — a line matching NEITHER grammar is left on
 * the floor, exactly like an unparseable DECISIONS entry.
 * ^decision ^conservative-parse>}
 *
 * {<Determinism and idempotence: derivation is a pure function of repo state
 * (candidates ordered oldest-first, then by stable ids), and ingestion
 * assigns emitter sequences only to candidates whose idempotency key is not
 * already stored — so re-ingesting an unchanged repo inserts nothing, and
 * new engagements extend each emitter's tail without renumbering history.
 * A stored event is never rewritten by a changed derivation: the original
 * observation stands, and corrections are the ledger's correction events.
 * ^invariant ^idempotence>}
 *
 * {<Hazard: this reader runs `git` against the working repository. It reads
 * only — `log`, `show`, `ls-files` — and never mutates the tree, the index,
 * or refs. Keep it that way: the ledger observes engagements, it never
 * manufactures them. ^hazard ^contract>}
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { canonicalJson, goodwillDigest } from "./canonical.ts";
import { validateGoodwillEvent, type GoodwillEvidenceEvent, type GoodwillValueEvent, type ValueKind } from "./contracts.ts";
import type { GoodwillStore } from "./store.ts";

/** A fully-derived event, save the emitter sequence ingestion assigns. */
export type SequencelessEvent<E extends GoodwillEvidenceEvent = GoodwillEvidenceEvent> = Omit<E, "sequence">;

export interface IngestOutcome {
  readonly inserted: number;
  readonly skipped: number;
}

function git(root: string, ...args: string[]): string {
  return execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
}

function utc(value: string): string {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) throw new Error(`GitLedger cannot parse timestamp ${value}`);
  return parsed.toISOString();
}

/**
 * {<Ingestion is first-writer-wins per idempotency key: existing keys are
 * skipped BEFORE payload construction is compared, so a re-derivation whose
 * payload drifted (an edited DECISIONS entry, a re-authored ruling line)
 * keeps the original stored observation instead of throwing. New candidates
 * receive the next contiguous sequence for their emitter, satisfying the
 * store's gap-free discipline. ^invariant ^first-writer-wins>}
 */
export function ingestDerivedEvents(store: GoodwillStore, candidates: readonly SequencelessEvent[]): IngestOutcome {
  const existing = store.events();
  const knownKeys = new Set(existing.map((event) => event.idempotencyKey));
  const frontier = new Map<string, number>();
  for (const event of existing) frontier.set(event.emitter, Math.max(frontier.get(event.emitter) ?? 0, event.sequence));
  let inserted = 0;
  let skipped = 0;
  for (const candidate of candidates) {
    if (knownKeys.has(candidate.idempotencyKey)) {
      skipped += 1;
      continue;
    }
    const sequence = (frontier.get(candidate.emitter) ?? 0) + 1;
    frontier.set(candidate.emitter, sequence);
    store.append(validateGoodwillEvent({ ...candidate, sequence }));
    knownKeys.add(candidate.idempotencyKey);
    inserted += 1;
  }
  return Object.freeze({ inserted, skipped });
}

// ─── Source (a): merges to main ──────────────────────────────────────────────

const ADR_TAG = /\[(ADR-\d{4})\]/;

export function deriveMergeEvents(root: string, evaluatorPrincipal: string, ref = "main"): readonly SequencelessEvent<GoodwillValueEvent>[] {
  const raw = git(root, "log", "--first-parent", "--merges", `--format=%H%x1f%cI%x1f%s%x1e`, ref);
  const commits = raw
    .split("\x1e")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0)
    .map((entry) => {
      const [hash, committedAt, subject] = entry.split("\x1f");
      if (!hash || !committedAt) throw new Error("GitLedger merge log entry is malformed");
      return { hash, committedAt: utc(committedAt), subject: subject ?? "" };
    })
    .reverse();
  return Object.freeze(
    commits.map((commit) => {
      const adr = ADR_TAG.exec(commit.subject)?.[1];
      const workId = `git:${ref}:${commit.hash}${adr ? `:${adr}` : ""}`;
      return Object.freeze({
        schema: "goodwill-value-event@1" as const,
        eventId: `git-merge:${commit.hash}`,
        evaluatorPrincipal,
        work: { workId, revision: 1, digest: goodwillDigest({ commit: commit.hash, subject: commit.subject }) },
        kind: "explicit-acceptance" as const,
        evidenceClass: "observed" as const,
        value: { numerator: "1", denominator: "1" },
        unit: "accepted-merge",
        sourceReceipt: { scheme: "git-commit", digest: goodwillDigest(commit.hash) },
        visibility: { scope: `git:${ref}`, sensitivity: "internal" as const },
        emitter: "git-ledger-merges",
        observedAt: commit.committedAt,
        idempotencyKey: `git-ledger:merge:${commit.hash}`,
      });
    }),
  );
}

// ─── Source (b): DECISIONS.rn gate verdicts ──────────────────────────────────

const DECISION_ENTRY = /^- \*\*(\d{4}-\d{2}-\d{2}) — /;
const VERDICTS: readonly { readonly pattern: RegExp; readonly kind: ValueKind }[] = [
  { pattern: /\bMERGE APPROVED\b/, kind: "explicit-acceptance" },
  { pattern: /\bSEND BACK\b/, kind: "correction" },
];

export function deriveDecisionEvents(text: string, evaluatorPrincipal: string): readonly SequencelessEvent<GoodwillValueEvent>[] {
  const lines = text.split("\n");
  const entries: { readonly date: string; readonly body: string }[] = [];
  let current: { date: string; body: string[] } | null = null;
  for (const line of lines) {
    const match = DECISION_ENTRY.exec(line);
    if (match) {
      if (current) entries.push({ date: current.date, body: current.body.join("\n") });
      current = { date: match[1]!, body: [line] };
    } else if (line.startsWith("- ")) {
      if (current) entries.push({ date: current.date, body: current.body.join("\n") });
      current = null;
    } else if (current) current.body.push(line);
  }
  if (current) entries.push({ date: current.date, body: current.body.join("\n") });

  const events: SequencelessEvent<GoodwillValueEvent>[] = [];
  for (const entry of entries) {
    const observedAt = `${entry.date}T00:00:00.000Z`;
    if (Number.isNaN(Date.parse(observedAt))) continue;
    const verdict = VERDICTS.find((candidate) => candidate.pattern.test(entry.body));
    if (!verdict) continue;
    const title = /^- \*\*[^—]*— (.*?)\*\*/.exec(entry.body)?.[1] ?? entry.body.slice(0, 80);
    const titleDigest = goodwillDigest(title).slice(0, 16);
    events.push(Object.freeze({
      schema: "goodwill-value-event@1" as const,
      eventId: `decision:${entry.date}:${titleDigest}`,
      evaluatorPrincipal,
      work: { workId: `decisions:${entry.date}:${titleDigest}`, revision: 1, digest: goodwillDigest(entry.body) },
      kind: verdict.kind,
      evidenceClass: "observed" as const,
      value: { numerator: "1", denominator: "1" },
      unit: "gate-verdict",
      sourceReceipt: { scheme: "decisions-rn-entry", digest: goodwillDigest(canonicalJson({ date: entry.date, body: entry.body })) },
      visibility: { scope: "DECISIONS.rn", sensitivity: "internal" as const },
      emitter: "git-ledger-decisions",
      observedAt,
      idempotencyKey: `git-ledger:decision:${entry.date}:${titleDigest}`,
    }));
  }
  return Object.freeze(events);
}

// ─── Source (c): SVRN ruling lines (both grammars this corpus carries) ──────

/** ADR-0041's amendment grammar — a verdict token, dated and named. */
const RULING_LINE = /^answer:\s*(yes|no|alternative)\s*—\s*\(([^,()]+),\s*(\d{4}-\d{2}-\d{2})\)\s*(.*)$/gm;

/**
 * {<The pre-amendment grammar: `(<decider>, <date>[, verbatim]) <words>`, no
 * verdict token. It is what all eleven of this corpus's other answered
 * design-questions/*.rn records actually wrote, before ADR-0041 gave rulings
 * a verdict token at all. A legacy line carries no accept/reject signal by
 * construction, so `deriveRulingEvents` reads every legacy match as
 * explicit-acceptance: the one fact a ruling always proves, verdict token or
 * not, is that Sarthak engaged and decided. Mining the free-text words that
 * follow for an implied correction (e.g. "overrules the recommendation on
 * file") would be guessing, not parsing, and this reader does not guess
 * (^conservative-parse above). ^decision ^legacy-ruling-kind>}
 */
const LEGACY_RULING_LINE = /^answer:\s*\(([^,()]+),\s*(\d{4}-\d{2}-\d{2})(?:,\s*verbatim)?\)\s*(.*)$/gm;

/** Shaped like SOME ruling grammar (an opening paren or a verdict word) — health signal for `rulingLikeLinesSkipped`, never itself a source of events. */
const RULING_SHAPED_LINE = /^answer:\s*(?:\([^)]*\)|(?:yes|no|alternative)\s*—)/m;

export interface RulingSource {
  readonly path: string;
  readonly text: string;
}

interface RulingLineMatch {
  readonly atIndex: number;
  readonly decider: string;
  readonly date: string;
  readonly verdict: "yes" | "no" | "alternative" | "legacy";
  readonly line: string;
}

/**
 * {<Every ruling line in the text, either grammar, in document order —
 * `matchAll` over both patterns rather than one `exec` so a file carrying
 * more than one dated ruling (an original answer plus a later ADR-0041
 * amendment, say) yields one event per line instead of capping at the
 * first (review 1: "the reader also caps at one ruling per file"). The two
 * grammars never both match the same line — the amended form requires a
 * verdict word directly after `answer:`, the legacy form requires `(` there
 * instead — so a line is never double-counted under two readings.
 * ^invariant ^matchall-not-exec>}
 */
function scanRulingLines(text: string): readonly RulingLineMatch[] {
  const found: RulingLineMatch[] = [];
  for (const match of text.matchAll(RULING_LINE)) {
    found.push({ atIndex: match.index, decider: match[2]!.trim(), date: match[3]!, verdict: match[1] as "yes" | "no" | "alternative", line: match[0] });
  }
  for (const match of text.matchAll(LEGACY_RULING_LINE)) {
    found.push({ atIndex: match.index, decider: match[1]!.trim(), date: match[2]!, verdict: "legacy", line: match[0] });
  }
  return found.sort((left, right) => left.atIndex - right.atIndex);
}

/**
 * {<Idempotency keys and workIds are `path` PLUS the ruling's position among
 * that file's own matches (`#0`, `#1`, …), never `path` alone: today every
 * file happens to hold one ruling, but the ledger's own multi-source
 * discipline (^first-writer-wins above) is about the KEY shape being safe
 * once a second ruling lands, not about today's corpus. Position is stable
 * under re-derivation of the SAME text (matches are re-sorted by byte
 * offset every time), which is all idempotence over an append-only ledger
 * requires. ^decision ^per-ruling-key>}
 */
export function deriveRulingEvents(sources: readonly RulingSource[], evaluatorPrincipal: string): readonly SequencelessEvent<GoodwillValueEvent>[] {
  const events: SequencelessEvent<GoodwillValueEvent>[] = [];
  const ordered = [...sources].sort((left, right) => left.path.localeCompare(right.path));
  for (const source of ordered) {
    const matches = scanRulingLines(source.text);
    matches.forEach((found, index) => {
      const observedAt = `${found.date}T00:00:00.000Z`;
      if (Number.isNaN(Date.parse(observedAt))) return;
      const kind: ValueKind = found.verdict === "no" || found.verdict === "alternative" ? "correction" : "explicit-acceptance";
      events.push(Object.freeze({
        schema: "goodwill-value-event@1" as const,
        eventId: `svrn-ruling:${goodwillDigest({ path: source.path, index, verdict: found.verdict, date: found.date, line: found.line }).slice(0, 16)}`,
        evaluatorPrincipal,
        work: { workId: `svrn-ruling:${source.path}#${index}`, revision: 1, digest: goodwillDigest(source.text) },
        kind,
        evidenceClass: "observed" as const,
        value: { numerator: "1", denominator: "1" },
        unit: "svrn-ruling",
        sourceReceipt: { scheme: "svrn-ruling-line", digest: goodwillDigest(canonicalJson({ path: source.path, index, line: found.line, decider: found.decider })) },
        visibility: { scope: source.path, sensitivity: "internal" as const },
        emitter: "git-ledger-rulings",
        observedAt,
        idempotencyKey: `git-ledger:ruling:${source.path}:${index}`,
      }));
    });
  }
  return Object.freeze(events);
}

function trackedRnFiles(root: string): readonly string[] {
  return git(root, "ls-files", "--", "*.rn")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

// ─── The one ingestion entry point ───────────────────────────────────────────

export interface GitLedgerReport extends IngestOutcome {
  readonly merges: number;
  readonly decisions: number;
  readonly rulings: number;
  readonly rulingLikeLinesSkipped: number;
}

// {<The value events minted here use workIds in the git:/svrn-ruling: namespaces,
// while influence-scan mints rn:<path> workIds — the two namespaces are DISJOINT
// today, so the evaluator propagates nothing and tide goodwill is honestly zero
// until a workId-unification convention lands. Recorded at the P4 gate (minor 1);
// the convention is follow-up work, not this reader's to invent. ^hazard
// ^namespace-gap ^owed>}
export function ingestGitLedger(root: string, store: GoodwillStore, evaluatorPrincipal: string): GitLedgerReport {
  const merges = deriveMergeEvents(root, evaluatorPrincipal);
  const decisionsPath = join(root, "DECISIONS.rn");
  const decisions = existsSync(decisionsPath) ? deriveDecisionEvents(readFileSync(decisionsPath, "utf8"), evaluatorPrincipal) : [];
  const sources = trackedRnFiles(root).map((path) => ({ path, text: readFileSync(join(root, path), "utf8") }));
  const rulings = deriveRulingEvents(sources, evaluatorPrincipal);
  // Both grammars are understood now, so this counts only the residual: a line shaped like SOME ruling grammar that fully matches NEITHER (a malformed date, stray punctuation) — not the legacy form itself, which is a first-class read.
  const rulingLikeLinesSkipped = sources.filter((source) => scanRulingLines(source.text).length === 0 && RULING_SHAPED_LINE.test(source.text)).length;
  const outcome = ingestDerivedEvents(store, [...merges, ...decisions, ...rulings]);
  return Object.freeze({ ...outcome, merges: merges.length, decisions: decisions.length, rulings: rulings.length, rulingLikeLinesSkipped });
}
