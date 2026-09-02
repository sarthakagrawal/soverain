/**
 * `fleet bequest` — will's second sense, made literal: a sealed sequence that
 * opens on a release condition.
 *
 * Contract: PLAN_portrait-one-shot_20260902.rn, Track B, and the portrait's
 * own idea card (portraits/sarthak-2026-09-02.rn §4, Arc): "a `^bequest` rag
 * with a release condition — a tide count, or a confirmed outcome — under
 * which a print opens to others... One rag, no new mechanism." See
 * `bequest-rag.rn` for the grammar this verb enforces and three worked
 * examples (a sealed poem, a letter that opens when a project ships, an
 * archive).
 *
 * `fleet bequest <file.rn> --tide <n> [--outcome <id>...] [--compile --out
 * <path>] [--json]`: reports every `^bequest` sequence as sealed, open, or
 * malformed under the given tide count and confirmed outcomes; `--compile`
 * emits the print with every still-sealed span cut (byte-for-byte, the same
 * technique `scripts/rn-compile-excluding.py` uses for strays), then
 * `stripDocument`s the remainder.
 *
 * {<Grammar (mine to fix, per the brief's own worked examples — I did not
 * invent a new one, I adopted the brief's): a sealed sequence carries the bare
 * rag `^bequest` and exactly one `^release(<condition>)` meta-tree, where
 * `<condition>` is itself a single bare child rag named either `tide-<n>`
 * (digits isolated in their own hyphen segment, satisfying renown 1.1's name
 * grammar) or `outcome-<slug>` (an arbitrarily long kebab id). Zero, two, or
 * an unrecognized condition name is reported as malformed rather than guessed
 * at — a bequest with an ambiguous unlock is worse than one that refuses to
 * compile. ^decision ^why>}
 *
 * {<`--outcome <id>` takes the SUFFIX after `outcome-`, e.g. `--outcome
 * project-ships` confirms `^release(outcome-project-ships)` — not the whole
 * condition name — because the CLI's vocabulary should match how a human
 * names an outcome ("project ships"), not the rag's internal spelling.
 * ^decision ^why>}
 *
 * {<`--compile` cuts at the BYTE level with a `Buffer`, never by converting
 * spans to UTF-16 char indices first: concatenating the kept byte ranges and
 * decoding once at the end is exactly `rn-compile-excluding.py`'s own
 * approach and sidesteps any UTF-8 width arithmetic entirely. The blank-line
 * collapse (`\n{3,}` to `\n\n`) mirrors that script too, applied before the
 * `stripDocument` pass so a fully-cut paragraph does not leave a canyon.
 * ^decision ^why>}
 *
 * {<Exit code: 0 for a clean report or compile REGARDLESS of how many items
 * are sealed (sealed is a normal state, not a defect); 1 only for a malformed
 * bequest or a parse failure; 2 for usage errors. Sealed/open counts are
 * information, not a lint. ^decision ^why>}
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { basename, dirname, resolve as resolvePath } from "node:path";
import { parseArgs } from "node:util";

import { markdownProfile, parseDocument, stripDocument, type DocumentId, type HostProfile, type ParseOutcome } from "../../packages/renown-core/src/index.ts";
import { astDocument, type AstSequenceRow } from "../../packages/renown-index/src/ast.ts";
import type { DocumentParser } from "../../packages/renown-index/src/indexer.ts";
import { EMPTY_ENVIRONMENT } from "../../packages/renown-index/src/registry.ts";

/**
 * {<See `provenance.ts`'s identical helper for why this casts once at the
 * boundary instead of importing `@soverain/renown-core` by bare specifier: a
 * bare specifier resolves, via the shared/symlinked `node_modules`, to the
 * MAIN checkout's copy of the package rather than this worktree's own.
 * ^decision ^why>}
 */
function nativeParser(profile: HostProfile): DocumentParser {
  const parse = (source: string, documentId: DocumentId): ParseOutcome => parseDocument(source, { documentId, profile });
  return { profileName: profile.name, parse } as unknown as DocumentParser;
}

type Condition = { readonly kind: "tide"; readonly n: number } | { readonly kind: "outcome"; readonly id: string };

interface BequestItem {
  readonly line: number;
  readonly preview: string;
  readonly conditionLabel: string;
  readonly status: "sealed" | "open" | "malformed";
  readonly reason?: string;
  readonly span: { readonly startByte: number; readonly endByte: number };
}

const TIDE_CONDITION = /^tide-(\d+)$/;
const OUTCOME_CONDITION = /^outcome-(.+)$/;

function parseCondition(name: string): Condition | null {
  const tide = TIDE_CONDITION.exec(name);
  if (tide?.[1] !== undefined) return { kind: "tide", n: Number(tide[1]) };
  const outcome = OUTCOME_CONDITION.exec(name);
  if (outcome?.[1] !== undefined) return { kind: "outcome", id: outcome[1] };
  return null;
}

function preview(value: string, max = 60): string {
  const trimmed = value.trim().replace(/\s+/g, " ");
  return trimmed.length > max ? `${trimmed.slice(0, max)}…` : trimmed;
}

function evaluate(currentTide: number, confirmedOutcomes: ReadonlySet<string>, condition: Condition): "sealed" | "open" {
  if (condition.kind === "tide") return currentTide >= condition.n ? "open" : "sealed";
  return confirmedOutcomes.has(condition.id) ? "open" : "sealed";
}

interface ScanResult {
  readonly items: readonly BequestItem[];
  readonly malformedCount: number;
}

function scanBequests(envelope: { sequences: readonly AstSequenceRow[] }, occByIdSource: readonly { id: string; name: string; metaRags: readonly string[] }[], tide: number, outcomes: ReadonlySet<string>): ScanResult {
  const occById = new Map(occByIdSource.map((o) => [o.id, o] as const));
  const items: BequestItem[] = [];
  let malformedCount = 0;

  for (const seq of envelope.sequences) {
    if (seq.virtualKind !== null || !seq.span) continue;
    const ownRags = seq.rags.map((id) => occById.get(id)).filter((o): o is (typeof occByIdSource)[number] => o !== undefined);
    if (!ownRags.some((o) => o.name === "bequest")) continue;

    const releaseRags = ownRags.filter((o) => o.name === "release");
    const line = seq.span.startLine;
    const span = { startByte: seq.span.startByte, endByte: seq.span.endByte };
    if (releaseRags.length !== 1) {
      malformedCount++;
      items.push({ line, preview: preview(seq.value), conditionLabel: "(none)", status: "malformed", reason: `expected exactly one ^release(...), found ${String(releaseRags.length)}`, span });
      continue;
    }
    const release = releaseRags[0] as (typeof occByIdSource)[number];
    if (release.metaRags.length !== 1) {
      malformedCount++;
      items.push({ line, preview: preview(seq.value), conditionLabel: "(malformed)", status: "malformed", reason: `^release(...) must name exactly one condition, found ${String(release.metaRags.length)}`, span });
      continue;
    }
    const child = occById.get(release.metaRags[0] as string);
    const condition = child ? parseCondition(child.name) : null;
    if (!child || condition === null) {
      malformedCount++;
      items.push({ line, preview: preview(seq.value), conditionLabel: child?.name ?? "(unknown)", status: "malformed", reason: `unrecognized release condition '${child?.name ?? "?"}' (expected tide-<n> or outcome-<slug>)`, span });
      continue;
    }
    items.push({ line, preview: preview(seq.value), conditionLabel: child.name, status: evaluate(tide, outcomes, condition), span });
  }

  items.sort((a, b) => a.line - b.line);
  return { items, malformedCount };
}

function mergeByteRanges(spans: readonly { startByte: number; endByte: number }[]): { startByte: number; endByte: number }[] {
  const sorted = [...spans].sort((a, b) => a.startByte - b.startByte);
  const merged: { startByte: number; endByte: number }[] = [];
  for (const span of sorted) {
    const last = merged[merged.length - 1];
    if (last && span.startByte <= last.endByte) merged[merged.length - 1] = { startByte: last.startByte, endByte: Math.max(last.endByte, span.endByte) };
    else merged.push({ ...span });
  }
  return merged;
}

/** Cuts every given byte range out of `source` at the byte level (mirrors `rn-compile-excluding.py`), then strips the remainder. */
function compileWithSealedSpansCut(source: string, sealedSpans: readonly { startByte: number; endByte: number }[], documentId: string): { ok: true; text: string } | { ok: false; diagnostics: readonly { code: string; message: string }[] } {
  const buf = Buffer.from(source, "utf8");
  const merged = mergeByteRanges(sealedSpans);
  const keep: Buffer[] = [];
  let cursor = 0;
  for (const { startByte, endByte } of merged) {
    if (startByte > cursor) keep.push(buf.subarray(cursor, startByte));
    cursor = Math.max(cursor, endByte);
  }
  if (cursor < buf.length) keep.push(buf.subarray(cursor, buf.length));
  const cut = Buffer.concat(keep).toString("utf8").replace(/\n{3,}/g, "\n\n");

  const stripped = stripDocument(cut, { documentId: documentId as DocumentId, profile: markdownProfile });
  if (!stripped.ok) return { ok: false, diagnostics: stripped.diagnostics.map((d) => ({ code: d.code, message: d.message })) };
  return { ok: true, text: stripped.output };
}

function printHeader(name: string, from: readonly string[], by: string): string {
  return [`{<print: ${name}`, `provenance: derived`, `from: ${from.join(", ")}`, `by: ${by}`, `^print ^derived>}`].join("\n");
}

const USAGE = `fleet bequest <file.rn> --tide <n> [--outcome <id>...] [--compile --out <path>] [--json]

Reports every ^bequest sequence as sealed or open under the given tide count
and confirmed outcomes. --outcome takes the id AFTER "outcome-" (e.g.
--outcome project-ships confirms ^release(outcome-project-ships)).
  --compile   emit the print with sealed spans cut, then stripped
  --out       write --compile's output here instead of stdout
  --json      emit {ok, tide, outcomes, items} instead of a table
  --help      print this message
`;

export async function run(argv: readonly string[]): Promise<number> {
  let values: { tide?: string; outcome?: string[]; compile?: boolean; out?: string; json?: boolean; help?: boolean };
  let positionals: string[];
  try {
    const parsed = parseArgs({
      args: argv as string[],
      options: {
        tide: { type: "string" },
        outcome: { type: "string", multiple: true },
        compile: { type: "boolean", default: false },
        out: { type: "string" },
        json: { type: "boolean", default: false },
        help: { type: "boolean", default: false },
      },
      allowPositionals: true,
    });
    values = parsed.values;
    positionals = parsed.positionals;
  } catch (error) {
    process.stderr.write(`fleet bequest: ${error instanceof Error ? error.message : "could not parse arguments"}\n`);
    return 2;
  }

  if (values.help) {
    process.stdout.write(USAGE);
    return 0;
  }
  const [file, ...extra] = positionals;
  if (file === undefined) {
    process.stderr.write("fleet bequest: needs a <file.rn> operand\n");
    return 2;
  }
  if (extra.length > 0) {
    process.stderr.write(`fleet bequest: unexpected operand '${extra[0]}'\n`);
    return 2;
  }
  if (values.tide === undefined || !/^\d+$/.test(values.tide)) {
    process.stderr.write("fleet bequest: --tide <n> is required and must be a non-negative integer\n");
    return 2;
  }
  const tide = Number(values.tide);
  const outcomes = new Set(values.outcome ?? []);

  let source: string;
  try {
    source = readFileSync(file, "utf8");
  } catch (error) {
    process.stderr.write(`fleet bequest: ${error instanceof Error ? error.message : `cannot read '${file}'`}\n`);
    return 2;
  }

  const outcome = astDocument(source, file as DocumentId, nativeParser(markdownProfile), EMPTY_ENVIRONMENT);
  if (!outcome.ok) {
    for (const d of outcome.diagnostics) process.stderr.write(`${d.code} ${d.message}${d.span ? ` @${String(d.span.startLine)}` : ""}\n`);
    return 1;
  }

  const { items, malformedCount } = scanBequests(outcome.envelope, outcome.envelope.occurrences, tide, outcomes);

  if (values.compile) {
    const sealedSpans = items.filter((i) => i.status === "sealed").map((i) => i.span);
    const compiled = compileWithSealedSpansCut(source, sealedSpans, file);
    if (!compiled.ok) {
      for (const d of compiled.diagnostics) process.stderr.write(`${d.code} ${d.message}\n`);
      return 1;
    }
    const name = `${basename(file).replace(/\.rn$/, "")}-bequest-compiled`;
    const header = printHeader(name, [file], `fleet bequest ${argv.join(" ")}`);
    const finalText = `${header}\n\n${compiled.text}`;
    if (values.out) {
      mkdirSync(dirname(resolvePath(values.out)), { recursive: true });
      writeFileSync(values.out, finalText, "utf8");
      process.stdout.write(`wrote ${values.out} (${String(sealedSpans.length)} sealed span(s) cut)\n`);
    } else {
      process.stdout.write(finalText);
    }
    return malformedCount > 0 ? 1 : 0;
  }

  if (values.json) {
    process.stdout.write(`${JSON.stringify({ ok: malformedCount === 0, tide, outcomes: [...outcomes], items })}\n`);
    return malformedCount > 0 ? 1 : 0;
  }

  for (const item of items) {
    const reason = item.reason ? ` — ${item.reason}` : "";
    process.stdout.write(`${file}:${String(item.line)} ${item.status} ${item.conditionLabel} — ${item.preview}${reason}\n`);
  }
  process.stdout.write(`${String(items.length)} bequest(s): ${String(items.filter((i) => i.status === "sealed").length)} sealed, ${String(items.filter((i) => i.status === "open").length)} open, ${String(malformedCount)} malformed\n`);
  return malformedCount > 0 ? 1 : 0;
}
