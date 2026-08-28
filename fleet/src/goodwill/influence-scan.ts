/**
 * Influence scanner — `^influence(...)` stamps in `.rn` docs become
 * GoodwillInfluenceEvents.
 *
 * Contract: plans/dogfooding-closure_20260828.rn §2 T2 — an agent stamps
 * `^influence(<principle-atom>[<materiality-decimal>],…)` on the decision
 * sequence of the work it lands, and this scanner converts stamped sequences
 * into the graph's edges. README §"Relevance is goodwill": "an undeclared
 * influence is a missing edge, never a repaired one" — the scanner therefore
 * only ever reads stamps; it never infers edges.
 *
 * {<The stamp is renown structure, not text: it is parsed with renown-core's
 * `parseDocument` + `writtenTags` + `metaTree` (a rag named `influence` whose
 * meta-tree children are the principle atoms, each carrying a scalar decimal
 * modifier) — never with a regex over the source. A document that fails to
 * parse is skipped AND named in the scan report, because a guessed edge is
 * worse than a missing one. ^decision ^parse-not-regex>}
 *
 * {<Materiality: the contract's tiers are primary/substantial/supporting;
 * the stamp carries a decimal. The mapping is fixed and exact-rational —
 * modifier ≥ 7/10 → primary, ≥ 2/5 → substantial, else supporting; a bare
 * atom (no modifier) is supporting — and the raw decimal is preserved
 * verbatim in the event's rationale so no information is lost to the
 * tiering. ^decision ^materiality-mapping>}
 *
 * {<Canonical grammar is bracket-decimal only, `^influence(name[0.75])` — a
 * bare word that spells a tier name instead (`^influence(name,primary)`, the
 * comma-word form already stamped in chorus-proposal.rn and documented in
 * the unlanded README) is a SECOND convention this corpus has also used, and
 * it must never resolve through the bare-atom default above: that path
 * exists for an atom whose author never expressed a tier, and silently
 * routing a word-form atom through it reports "supporting" — the WEAKEST
 * tier — for an author who explicitly wrote "primary" or "substantial" and
 * meant the opposite. So a tier-word sibling is never read as its own atom
 * (it is not a principle named "primary") and never silently resolves the
 * atom it modifies either; the pair produces exactly one named warning
 * instead, same discipline as an unparseable document or an undated stamp
 * above. Reconciling the README's own comma-word example is w8's, not this
 * scanner's. ^decision ^word-form-materiality>}
 *
 * {<Targets are SYNTHETIC unratified principle refs (revision "unratified",
 * digest derived from the atom name alone): no principle constitution has
 * ratified these atoms yet, and the ref says so rather than pretending.
 * When `principles/goodwill.rn` (or a sibling) ratifies an atom, ratified
 * refs enter through fresh events — the stored unratified edges stand as
 * history, corrected by the ledger's correction mechanism if ever needed.
 * ^decision ^unratified-targets>}
 *
 * {<Registry finding (Track T, this plan): a `renown/registry@{1,2}` CORPUS
 * layer would live at `<corpusRoot>/renown-registry.json` per
 * `packages/renown-index/src/registry.ts`'s `loadRegistryEnvironment` — that
 * is the one place this stack lets an author DECLARE a rag (a dimension plus
 * a `tags` entry naming it, per specs/normative/renown-spec-1.0.md §4.6). No
 * such file exists at this repo's root, and `.renown/` holds only
 * `sequences.json` and `analysis/`, no `registry.json`. The one hit under
 * `design_questions/contributions-and-conjectures/renown-registry.json`
 * (note the underscore — a DIFFERENT directory from this repo's real
 * `design-questions/`) is an unrelated, self-contained example corpus for
 * `products/renown-vscode/src/registry-write.ts`, declaring confidence /
 * novelty / argument-strength / guarantee / adr / authored-on — nothing
 * about `influence`, and not this corpus's registry by any reading. Per this
 * plan's own instruction (absent registry ⇒ do not create one — a root
 * registry is a corpus-wide governance surface, not a Track T-scoped edit,
 * and `checkDeclarations` starts firing RN006 for every declared tag the
 * moment one exists), `influence` stays undeclared and its targets stay
 * synthetic/unratified until a real corpus registry is authored as its own
 * ceremony — this scanner makes no addition. ^finding ^registry-absent>}
 *
 * {<Actor and clock: the actor is the document's `authored:` record line
 * (its parenthetical author, e.g. "2026-08-28 (Fable)" → Fable), falling
 * back to "unknown" when a timestamp exists but no author does; observedAt
 * is the authored date, else the file's last git commit time. A stamp with
 * no derivable timestamp at all is skipped and named — evidence without a
 * clock cannot enter an append-only, replayable ledger. ^decision ^clock>}
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  markdownProfile,
  metaTree,
  parseDocument,
  writtenTags,
  type RagTree,
  type RenownGraph,
  type SourceSpan,
} from "../../../packages/renown-core/src/index.ts";
import { goodwillDigest } from "./canonical.ts";
import type { GoodwillInfluenceEvent, Materiality, PrincipleRef } from "./contracts.ts";
import { ingestDerivedEvents, type IngestOutcome, type SequencelessEvent } from "./git-ledger.ts";
import type { GoodwillStore } from "./store.ts";

export interface InfluenceSource {
  readonly path: string;
  readonly text: string;
  /** RFC3339 UTC fallback timestamp (e.g. the file's last commit time). */
  readonly fallbackObservedAt?: string;
}

export interface InfluenceStamp {
  readonly path: string;
  readonly atom: string;
  readonly modifier: string | null;
  readonly actor: string;
  readonly observedAt: string;
  readonly docDigest: string;
}

/** One flagged non-canonical stamp, named rather than silently resolved (^word-form-materiality). */
export interface InfluenceWarning {
  readonly path: string;
  readonly span: SourceSpan | null;
  readonly reason: string;
}

export const WORD_FORM_MATERIALITY_REASON = "word-form materiality — bracket-decimal is canonical";

export interface InfluenceScan {
  readonly stamps: readonly InfluenceStamp[];
  /** Paths whose stamps could not be honestly extracted, named per ^parse-not-regex. */
  readonly skipped: readonly string[];
  /** Word-form materiality sightings, named per ^word-form-materiality instead of silently tiered. */
  readonly warnings: readonly InfluenceWarning[];
}

const AUTHORED_LINE = /^authored:\s*(\d{4}-\d{2}-\d{2})?\s*(?:\(([^)]+)\))?/m;

function provenance(source: InfluenceSource): { readonly actor: string; readonly observedAt: string } | null {
  const match = AUTHORED_LINE.exec(source.text);
  const date = match?.[1];
  const actor = match?.[2]?.trim();
  if (date) return { actor: actor && actor.length > 0 ? actor : "unknown", observedAt: `${date}T00:00:00.000Z` };
  if (source.fallbackObservedAt) return { actor: actor && actor.length > 0 ? actor : "unknown", observedAt: source.fallbackObservedAt };
  return null;
}

/** Exact tier mapping per ^materiality-mapping — decimal compared as a rational, no floats. */
export function materialityTier(modifier: string | null): Materiality {
  if (modifier === null) return "supporting";
  const match = /^(\d+)(?:\.(\d+))?$/.exec(modifier);
  if (!match) return "supporting";
  const whole = match[1]!;
  const fraction = match[2] ?? "";
  const numerator = BigInt(whole + fraction);
  const denominator = 10n ** BigInt(fraction.length);
  // numerator/denominator >= 7/10  ⇔  10·numerator >= 7·denominator
  if (10n * numerator >= 7n * denominator) return "primary";
  if (5n * numerator >= 2n * denominator) return "substantial";
  return "supporting";
}

/** The deterministic unratified ref for a stamped atom, per ^unratified-targets. */
export function syntheticPrincipleRef(atom: string): PrincipleRef {
  return Object.freeze({
    principleId: `principle:${atom}`,
    displayLabel: atom,
    handle: atom,
    revision: "unratified",
    digest: goodwillDigest(`principle-atom:${atom}`),
    clauses: Object.freeze(["unratified-atom"]),
  });
}

/** The three materiality tier names — legal as bracket-decimal's OUTPUT, never as a bare sibling atom name. */
const MATERIALITY_TIER_WORDS: ReadonlySet<string> = new Set(["primary", "substantial", "supporting"]);

/**
 * {<A parse failure whose raw text shows the comma-word shape right where an
 * `^influence(...)` tag was attempted (`influence(name, primary)` — the
 * literal chorus-proposal.rn/README spelling, WITH the space) gets the same
 * named warning as the parseable no-space sibling form below, in addition to
 * (never instead of) the existing skip: the document still produced zero
 * edges — a guessed edge is worse than a missing one, per ^parse-not-regex —
 * this only makes the skip's reason legible instead of generic. Bounded to
 * the text already flagged unparseable, so it is a diagnostic hint on a
 * failure the real parser already found, never a second, regex-based way of
 * extracting tag structure. ^decision ^parse-failure-hint>}
 */
const WORD_FORM_PARSE_FAILURE_HINT = /\^influence\([^()\n]*,\s+(?:primary|substantial|supporting)\)/;

/**
 * Splits an `influence` occurrence's meta-tree children into real atoms and
 * word-form-materiality warnings (^word-form-materiality). A tier-word
 * sibling disqualifies the atom immediately before it in document order —
 * `tree.children` is already document order (graph.ts `buildTree` sorts via
 * `documentOrder`) — so `atoms.pop()` always removes the right one.
 */
function partitionInfluenceChildren(
  tree: RagTree,
  graph: RenownGraph,
  path: string,
): { readonly atoms: readonly { readonly atom: string; readonly modifier: string | null }[]; readonly warnings: readonly InfluenceWarning[] } {
  const atoms: { readonly atom: string; readonly modifier: string | null }[] = [];
  const warnings: InfluenceWarning[] = [];
  for (const child of tree.children) {
    if (child.modifier === null && MATERIALITY_TIER_WORDS.has(child.name)) {
      if (atoms.length > 0) atoms.pop();
      warnings.push({ path, span: graph.sequences.get(child.occurrence)?.span ?? null, reason: WORD_FORM_MATERIALITY_REASON });
      continue;
    }
    atoms.push({ atom: child.name, modifier: child.modifier?.kind === "scalar" ? child.modifier.value : null });
  }
  return { atoms: Object.freeze(atoms), warnings: Object.freeze(warnings) };
}

export function scanInfluenceSources(sources: readonly InfluenceSource[]): InfluenceScan {
  const stamps: InfluenceStamp[] = [];
  const skipped: string[] = [];
  const warnings: InfluenceWarning[] = [];
  for (const source of [...sources].sort((left, right) => left.path.localeCompare(right.path))) {
    const outcome = parseDocument(source.text, { documentId: `doc:${source.path}` as never, profile: markdownProfile });
    if (!outcome.ok) {
      if (source.text.includes("^influence")) {
        skipped.push(source.path);
        if (WORD_FORM_PARSE_FAILURE_HINT.test(source.text)) {
          warnings.push({ path: source.path, span: null, reason: WORD_FORM_MATERIALITY_REASON });
        }
      }
      continue;
    }
    const found: { readonly atom: string; readonly modifier: string | null }[] = [];
    for (const [id, record] of outcome.graph.sequences) {
      if (outcome.graph.ragIds.has(id as never) || record.virtualKind !== null) continue;
      for (const pair of writtenTags(outcome.graph, id)) {
        if (pair.name !== "influence") continue;
        const partitioned = partitionInfluenceChildren(metaTree(outcome.graph, pair.occurrence), outcome.graph, source.path);
        found.push(...partitioned.atoms);
        warnings.push(...partitioned.warnings);
      }
    }
    if (found.length === 0) continue;
    const origin = provenance(source);
    if (origin === null) {
      skipped.push(source.path);
      continue;
    }
    const docDigest = goodwillDigest(source.text);
    for (const { atom, modifier } of found) {
      stamps.push(Object.freeze({ path: source.path, atom, modifier, actor: origin.actor, observedAt: origin.observedAt, docDigest }));
    }
  }
  return Object.freeze({ stamps: Object.freeze(stamps), skipped: Object.freeze(skipped), warnings: Object.freeze(warnings) });
}

export function influenceEventsFromStamps(stamps: readonly InfluenceStamp[], evaluatorPrincipal: string): readonly SequencelessEvent<GoodwillInfluenceEvent>[] {
  return Object.freeze(
    stamps.map((stamp) => {
      const tier = materialityTier(stamp.modifier);
      return Object.freeze({
        schema: "goodwill-event@1" as const,
        eventId: `influence-scan:${goodwillDigest({ path: stamp.path, atom: stamp.atom, modifier: stamp.modifier }).slice(0, 24)}`,
        evaluatorPrincipal,
        actorPrincipal: stamp.actor,
        work: { workId: `rn:${stamp.path}`, revision: 1, digest: stamp.docDigest },
        target: { kind: "principle" as const, principle: syntheticPrincipleRef(stamp.atom) },
        relation: "applied" as const,
        materiality: tier,
        rationale: `^influence stamp in ${stamp.path}: ${stamp.atom}${stamp.modifier === null ? "" : `[${stamp.modifier}]`} (mapped to ${tier})`,
        otherInfluences: Object.freeze([]) as readonly string[],
        sourceReceipt: { scheme: "rn-influence-stamp", digest: stamp.docDigest },
        visibility: { scope: stamp.path, sensitivity: "internal" as const },
        emitter: "influence-scan",
        observedAt: stamp.observedAt,
        idempotencyKey: `influence-scan:${stamp.path}:${stamp.atom}`,
      });
    }),
  );
}

function workingTreeRnFiles(root: string): readonly string[] {
  const raw = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "--", "*.rn"], { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return raw
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith(".worktrees/") && !line.includes("node_modules/"));
}

function lastCommitTime(root: string, path: string): string | undefined {
  const raw = execFileSync("git", ["log", "-1", "--format=%cI", "--", path], { cwd: root, encoding: "utf8" }).trim();
  if (raw.length === 0) return undefined;
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed.toISOString();
}

export interface InfluenceScanReport extends IngestOutcome {
  readonly stamps: number;
  readonly files: number;
  readonly skippedPaths: readonly string[];
  /** Word-form materiality sightings this pass named instead of silently tiering (^word-form-materiality). */
  readonly wordFormWarnings: readonly InfluenceWarning[];
  readonly wordFormWarningCount: number;
}

export function ingestInfluenceStamps(root: string, store: GoodwillStore, evaluatorPrincipal: string): InfluenceScanReport {
  const files = workingTreeRnFiles(root);
  const sources: InfluenceSource[] = files
    .map((path) => {
      let text: string;
      try {
        text = readFileSync(join(root, path), "utf8");
      } catch {
        return null;
      }
      if (!text.includes("^influence")) return null;
      const fallback = lastCommitTime(root, path);
      return { path, text, ...(fallback ? { fallbackObservedAt: fallback } : {}) };
    })
    .filter((source): source is InfluenceSource => source !== null);
  const scan = scanInfluenceSources(sources);
  const outcome = ingestDerivedEvents(store, influenceEventsFromStamps(scan.stamps, evaluatorPrincipal));
  return Object.freeze({
    ...outcome,
    stamps: scan.stamps.length,
    files: files.length,
    skippedPaths: scan.skipped,
    wordFormWarnings: scan.warnings,
    wordFormWarningCount: scan.warnings.length,
  });
}
