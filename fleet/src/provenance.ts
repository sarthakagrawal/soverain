/**
 * `fleet provenance` — the projection-proposal invariant, as a type.
 *
 * Contract: PLAN_portrait-one-shot_20260902.rn, Track B, and
 * `projection-proposal.rn` §4.0 (read via `git show
 * design/print-proposal:projection-proposal.rn`, since this worktree's
 * merge-base predates that file — it is not reachable at this branch's HEAD):
 * "a transcoding preserves the provenance of its input... provenance
 * therefore descends monotonically along any transform path and can never be
 * raised by one" and "no transform path may launder a `derived` rendering
 * into an `authored` one." This verb makes that law checkable: three levels
 * (`^authored` > `^verified` > `^derived`, bare rags on any sequence, or a
 * `provenance: <level>` text field on a print record's header), and three
 * violation codes (RNP01 overclaimed, RNP02 two levels on one sequence, RNP03
 * a rendering with no declared level at all). See `provenance-rag.rn` for the
 * declaration this verb enforces.
 *
 * {<Level detection reads TWO places on a sequence and unions them: the bare
 * rags `^authored`/`^verified`/`^derived` (by NAME only — a stray modifier on
 * one, e.g. a mistaken `^derived[2]`, still counts as claiming "derived"; the
 * three names are mutually exclusive by construction, not by grammar, so nothing
 * stops an author writing two, which is exactly RNP02's job to catch) and a
 * `provenance: <level>` line inside the sequence's own text value (the print
 * record's plain-text field, per ADR-0047 §1's print-header template). Two
 * agreeing sources (a rag AND a matching text field) are still ONE level, not
 * a conflict — only two DIFFERENT claimed values on the same sequence are
 * RNP02. ^decision ^why>}
 *
 * {<RNP01's "sequences nested in it" is the FULL transitive descendant set via
 * `parentId`, not just direct children — a fact three levels deep inside a
 * claimed-`authored` container still has to be at least `authored` for the
 * container's claim to stand. Only descendants that THEMSELVES have a
 * well-defined single level participate in the minimum; a descendant with no
 * opinion contributes nothing to overclaim the container (silence is not a
 * demotion). Descendants with an RNP02 conflict of their own are excluded from
 * the minimum too, since their level is not "well-defined" and using it would
 * make one violation manufacture a second, unrelated one. ^decision ^why>}
 *
 * {<Rank for comparison: authored=2, verified=1, derived=0 (the order the
 * brief states, high to low). RNP01 fires when the container's rank is
 * STRICTLY GREATER than the minimum rank among its qualifying descendants —
 * claiming no more than your weakest evidence is honest; claiming less is
 * conservative and never flagged. ^invariant ^monotone>}
 */
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";

import { markdownProfile, parseDocument, type DocumentId, type HostProfile, type ParseOutcome } from "../../packages/renown-core/src/index.ts";
import { astDocument, type AstEnvelope, type AstSequenceRow } from "../../packages/renown-index/src/ast.ts";
import type { DocumentParser } from "../../packages/renown-index/src/indexer.ts";
import { EMPTY_ENVIRONMENT } from "../../packages/renown-index/src/registry.ts";

const LEVELS = ["authored", "verified", "derived"] as const;
type Level = (typeof LEVELS)[number];
const RANK: Readonly<Record<Level, number>> = { authored: 2, verified: 1, derived: 0 };
const RENDERING_NAMES = new Set(["print", "rendering", "projection"]);

function isLevel(value: string): value is Level {
  return (LEVELS as readonly string[]).includes(value);
}

const PROVENANCE_FIELD = /^provenance:[ \t]*(authored|verified|derived)[ \t]*\r?$/m;

export interface ProvenanceViolation {
  readonly code: "RNP01" | "RNP02" | "RNP03";
  readonly message: string;
  readonly line: number;
}

export interface FileProvenanceResult {
  readonly file: string;
  readonly ok: boolean;
  readonly parseError?: readonly { readonly code: string; readonly message: string; readonly line: number | null }[];
  readonly violations: readonly ProvenanceViolation[];
}

/**
 * {<`DocumentParser` (from `renown-index/src/indexer.ts`) types `parse`
 * against whatever `@soverain/renown-core` resolves to FOR THAT FILE — which,
 * because `ast.ts` imports the package by bare specifier, is a different
 * (structurally identical, nominally distinct) type instance than this
 * file's own relative import of the same source. A bare-specifier import
 * here would "fix" the nominal mismatch but resolve, via the
 * shared/symlinked `node_modules`, to the MAIN checkout's copy of the
 * package rather than this worktree's own — exactly the cross-worktree
 * contamination the brief's isolation rule forbids. So: build `parse` fully
 * in THIS file's own (self-consistent) type universe, then cast the
 * finished object once at the boundary. The runtime shape is identical
 * either way; only the type-checker sees two universes. ^decision ^why>}
 */
function nativeParser(profile: HostProfile): DocumentParser {
  const parse = (source: string, documentId: DocumentId): ParseOutcome => parseDocument(source, { documentId, profile });
  return { profileName: profile.name, parse } as unknown as DocumentParser;
}

/** Own level(s) claimed directly on a sequence: bare rag names union the print header's text field. Size 0 = none, 1 = well-defined, 2+ = RNP02. */
function ownLevels(row: AstSequenceRow, ragName: (id: string) => string | undefined): ReadonlySet<Level> {
  const claimed = new Set<Level>();
  for (const ragId of row.rags) {
    const name = ragName(ragId);
    if (name !== undefined && isLevel(name)) claimed.add(name);
  }
  const field = PROVENANCE_FIELD.exec(row.value);
  if (field?.[1] !== undefined && isLevel(field[1])) claimed.add(field[1]);
  return claimed;
}

function isRendering(row: AstSequenceRow, ragName: (id: string) => string | undefined): boolean {
  return row.rags.some((id) => {
    const name = ragName(id);
    return name !== undefined && RENDERING_NAMES.has(name);
  });
}

function checkDocument(envelope: AstEnvelope): readonly ProvenanceViolation[] {
  const real = envelope.sequences.filter((s) => s.virtualKind === null);
  const occById = new Map(envelope.occurrences.map((o) => [o.id, o] as const));
  const ragName = (id: string): string | undefined => occById.get(id)?.name;
  const byId = new Map(real.map((s) => [s.id, s] as const));
  const childrenOf = new Map<string, string[]>();
  for (const seq of real) {
    const parent = seq.parentId ?? "";
    const list = childrenOf.get(parent);
    if (list) list.push(seq.id);
    else childrenOf.set(parent, [seq.id]);
  }

  const levelById = new Map<string, ReadonlySet<Level>>();
  for (const seq of real) levelById.set(seq.id, ownLevels(seq, ragName));

  function descendantsOf(id: string): string[] {
    const out: string[] = [];
    const queue = [...(childrenOf.get(id) ?? [])];
    while (queue.length > 0) {
      const next = queue.shift() as string;
      out.push(next);
      queue.push(...(childrenOf.get(next) ?? []));
    }
    return out;
  }

  const violations: ProvenanceViolation[] = [];
  const sorted = [...real].sort((a, b) => (a.span?.startByte ?? 0) - (b.span?.startByte ?? 0));

  for (const seq of sorted) {
    const levels = levelById.get(seq.id) as ReadonlySet<Level>;
    const line = seq.span?.startLine ?? 0;

    if (levels.size >= 2) {
      violations.push({ code: "RNP02", message: `sequence claims ${[...levels].sort().join(" and ")}`, line });
      continue;
    }

    if (levels.size === 0) {
      if (isRendering(seq, ragName)) {
        violations.push({ code: "RNP03", message: "carries ^print/^rendering/^projection with no declared provenance level", line });
      }
      continue;
    }

    const own = [...levels][0] as Level;
    let minRank: number | null = null;
    let minLine = line;
    for (const descendantId of descendantsOf(seq.id)) {
      const descendantLevels = levelById.get(descendantId);
      if (!descendantLevels || descendantLevels.size !== 1) continue;
      const rank = RANK[[...descendantLevels][0] as Level];
      if (minRank === null || rank < minRank) {
        minRank = rank;
        minLine = byId.get(descendantId)?.span?.startLine ?? line;
      }
    }
    if (minRank !== null && RANK[own] > minRank) {
      violations.push({
        code: "RNP01",
        message: `claims '${own}' but a nested sequence at line ${String(minLine)} claims only '${LEVELS[LEVELS.findIndex((l) => RANK[l] === minRank)]}'`,
        line,
      });
    }
  }

  return violations;
}

function checkFile(file: string): FileProvenanceResult {
  let source: string;
  try {
    source = readFileSync(file, "utf8");
  } catch (error) {
    return {
      file,
      ok: false,
      parseError: [{ code: "ENOENT", message: error instanceof Error ? error.message : `cannot read '${file}'`, line: null }],
      violations: [],
    };
  }
  const outcome = astDocument(source, file as DocumentId, nativeParser(markdownProfile), EMPTY_ENVIRONMENT);
  if (!outcome.ok) {
    return {
      file,
      ok: false,
      parseError: outcome.diagnostics.map((d) => ({ code: d.code, message: d.message, line: d.span?.startLine ?? null })),
      violations: [],
    };
  }
  const violations = checkDocument(outcome.envelope);
  return { file, ok: violations.length === 0, violations };
}

const USAGE = `fleet provenance <file...> [--json]

Enforces the provenance invariant (authored > verified > derived, monotone
under composition) over one or more renown files.
  --json   emit {ok, results: FileProvenanceResult[]} instead of a table
  --help   print this message
`;

export async function run(argv: readonly string[]): Promise<number> {
  let values: { json?: boolean; help?: boolean };
  let positionals: string[];
  try {
    const parsed = parseArgs({ args: argv as string[], options: { json: { type: "boolean", default: false }, help: { type: "boolean", default: false } }, allowPositionals: true });
    values = parsed.values;
    positionals = parsed.positionals;
  } catch (error) {
    process.stderr.write(`fleet provenance: ${error instanceof Error ? error.message : "could not parse arguments"}\n`);
    return 2;
  }

  if (values.help) {
    process.stdout.write(USAGE);
    return 0;
  }
  if (positionals.length === 0) {
    process.stderr.write("fleet provenance: needs at least one <file>\n");
    return 2;
  }

  const results = positionals.map(checkFile);
  const allOk = results.every((r) => r.ok);

  if (values.json) {
    process.stdout.write(`${JSON.stringify({ ok: allOk, results })}\n`);
    return allOk ? 0 : 1;
  }

  for (const result of results) {
    if (result.parseError) {
      for (const d of result.parseError) process.stdout.write(`${result.file}: PARSE ${d.code} ${d.message}${d.line !== null ? ` @${String(d.line)}` : ""}\n`);
      continue;
    }
    if (result.violations.length === 0) {
      process.stdout.write(`${result.file}: ok\n`);
      continue;
    }
    for (const v of result.violations) process.stdout.write(`${result.file}:${String(v.line)} ${v.code} ${v.message}\n`);
  }
  const totalViolations = results.reduce((n, r) => n + r.violations.length + (r.parseError?.length ?? 0), 0);
  process.stdout.write(`${String(totalViolations)} violation(s) across ${String(results.length)} file(s)\n`);
  return allOk ? 0 : 1;
}
