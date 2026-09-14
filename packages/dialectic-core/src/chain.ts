/**
 * `@soverain/dialectic-core` — `chain.ts`: the rag-file corpus, its
 * resolution graph, and the reading chain (ADR-0050 §3; rags/README.rn
 * "Resolution", "The chain").
 *
 * {<One rag, one file. `rags/<name>.rn` defines `<name>`; its H1 is the name;
 * its first top-level prose sequence is the definition. Every level-0 rag in
 * the file outside the closed meta vocabulary must be a sibling file. The
 * definition edges (rags used inside the definition sequence, nested
 * included) must be acyclic, because the chain a reader follows is a walk
 * down definitions and a cycle is a walk that never reaches ground.
 * ^definition ^invariant>}
 *
 * {<The chain of a sequence is what a zero-context reader has read before it:
 * the root's definition, then for each hop the sequence in the parent file
 * that carried the rag the reader opened next, then the target file's
 * definition and the target's ancestors inside its own file. Every hop is
 * the parser's reconstructed `value` — the core strip's projection, nested
 * prose folded in, rags removed — which is exactly the "vanilla markdown
 * with no rag data" his rule names. ^definition ^projection>}
 *
 * Pure over an in-memory corpus; `loadCorpus` is the one function that reads
 * the filesystem, and it is the only IO in the module.
 */
import { readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";

import { isRagNameForVersion, writtenTags, type RenownGraph, type SequenceId, type SequenceRecord } from "@soverain/renown-core";

import { countUnits, type UnitCount, type UnitsOutcome } from "./units.js";

export const META_VOCABULARY: ReadonlySet<string> = new Set([
  "definition", "fact", "judgment", "confidence", "salience", "well-being", "excitement", "drift",
  "verbatim", "recorded", "quote", "source", "cites", "example", "elaboration", "history", "sense",
  "period", "origin", "counter", "objection", "reply", "falsifier", "confirms", "revises", "new",
]);

export type PacketMode = "prose" | "headed";
export const DEFAULT_PACKET_MODE: PacketMode = "headed";

/** {<An unknown schema on the first top-level sequence declares corpus data ^invariant ^why>} */
export const RAG_FILE_RECORD_SCHEMAS: ReadonlySet<string> = new Set([
  "soverain/rag-file@1",
  "soverain/format@1",
  "soverain/soul@1",
  "soverain/soul-sources@1",
  "soverain/comprehension-item@1",
]);

export type ChainCode = "DD002" | "DD003" | "DD004" | "DD005" | "DD006" | "DD007" | "DD008" | "DD011";

export interface ChainDiagnostic {
  readonly code: ChainCode;
  readonly file: string;
  readonly line: number | null;
  readonly message: string;
}

export interface ComprehensionItem {
  readonly file: string;
  readonly line: number;
  readonly target: string;
  readonly question: string;
  readonly answer: string;
}

export interface DepthRegistration {
  readonly alpha: string;
  readonly maxHops: number;
}

export interface RootDefinitionReport {
  readonly root: string;
  readonly declared: readonly string[];
  readonly missing: readonly string[];
  readonly unresolved: readonly string[];
  readonly complete: boolean;
}

export interface CorpusExclusion {
  readonly path: string;
  readonly line: number;
  readonly record: string;
  readonly schema: string;
}

export interface RagFile {
  readonly name: string;
  readonly path: string;
  readonly source: string;
  readonly title: string | null;
  readonly basename: string;
  readonly graph: RenownGraph;
  readonly counts: readonly UnitCount[];
  readonly definition: UnitCount | null;
  readonly definitionEdges: readonly string[];
  readonly references: readonly string[];
  readonly referenceEdges: readonly { readonly rag: string; readonly carrier: UnitCount }[];
  readonly items: readonly ComprehensionItem[];
}

export interface Corpus {
  readonly root: string;
  readonly files: ReadonlyMap<string, RagFile>;
  readonly excluded: readonly CorpusExclusion[];
  readonly unparsable: readonly { readonly path: string; readonly messages: readonly string[] }[];
  readonly duplicates: readonly { readonly path: string; readonly messages: readonly string[] }[];
}

export interface MarkdownHeading {
  readonly level: number;
  readonly line: number;
  readonly text: string;
}

export function markdownHeadings(source: string): readonly MarkdownHeading[] {
  const headings: MarkdownHeading[] = [];
  let fence: { readonly marker: "`" | "~"; readonly length: number } | null = null;
  for (const [index, line] of source.split(/\r?\n/u).entries()) {
    if (fence !== null) {
      const closing = new RegExp(`^ {0,3}${fence.marker}{${fence.length},}[ \\t]*$`, "u");
      if (closing.test(line)) fence = null;
      continue;
    }
    const opening = /^(?: {0,3})(`{3,}|~{3,})(?:.*)$/u.exec(line);
    if (opening !== null) {
      fence = { marker: opening[1]![0] as "`" | "~", length: opening[1]!.length };
      continue;
    }
    const match = /^(?: {0,3})(#{1,6})(?:[ \t]+)(.+)$/u.exec(line);
    if (match !== null) headings.push({ level: match[1]!.length, line: index + 1, text: match[2]!.trim() });
  }
  return headings;
}

function firstH1(source: string): string | null {
  return markdownHeadings(source).find((heading) => heading.level === 1)?.text ?? null;
}

function parentOf(graph: RenownGraph, id: SequenceId): SequenceRecord | undefined {
  const record = graph.sequences.get(id);
  const parent = record?.sequence[0];
  return parent === null || parent === undefined ? undefined : graph.sequences.get(parent);
}

function descendantIds(graph: RenownGraph, root: SequenceId): Set<SequenceId> {
  const found = new Set<SequenceId>([root]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const record of graph.sequences.values()) {
      if (graph.ragIds.has(record.id as never) || found.has(record.id)) continue;
      const parent = record.sequence[0];
      if (parent !== null && found.has(parent)) {
        found.add(record.id);
        grew = true;
      }
    }
  }
  return found;
}

function recordFields(value: string): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const raw of value.split(/\r?\n/u)) {
    const line = raw.trim();
    const colon = line.indexOf(":");
    if (colon <= 0) continue;
    fields[line.slice(0, colon).trim()] = line.slice(colon + 1).trim();
  }
  return fields;
}

type ParsedUnits = Extract<UnitsOutcome, { readonly ok: true }>;

function firstTopLevelSequence(counts: readonly UnitCount[]): UnitCount | undefined {
  return counts.find((count) => count.depth === 0);
}

function exclusionFor(path: string, counts: readonly UnitCount[]): CorpusExclusion | null {
  const first = firstTopLevelSequence(counts);
  if (first === undefined || !first.isRecord) return null;
  const fields = recordFields(first.value);
  const schema = fields["schema"];
  if (schema === undefined || schema.length === 0 || RAG_FILE_RECORD_SCHEMAS.has(schema)) return null;
  return {
    path,
    line: first.startLine,
    record: fields["record"] ?? "record",
    schema,
  };
}

export function readRagFile(path: string, source: string, parsed?: ParsedUnits): RagFile | { readonly error: readonly string[] } {
  const outcome = parsed ?? countUnits(source, path);
  if (!outcome.ok) return { error: outcome.diagnostics.map((d) => `${d.code}: ${d.message}`) };
  const { graph, counts } = outcome;
  const title = firstH1(source);
  const name = title !== null && isRagNameForVersion(title, "renown/1.1") ? title : basename(path).replace(/\.rn$/u, "");
  const topLevel = counts.filter((count) => {
    const parent = parentOf(graph, count.id);
    return parent !== undefined && parent.virtualKind === "document";
  });
  const definition = topLevel.find((count) => !count.isRecord) ?? null;
  const defIds = definition === null ? new Set<SequenceId>() : descendantIds(graph, definition.id);
  const definitionEdges = [...defIds]
    .flatMap((id) => {
      const record = graph.sequences.get(id);
      if (record === undefined) return [];
      return record.sequence[2].map((ragId) => {
        const occurrence = graph.sequences.get(ragId);
        const pair = writtenTags(graph, id).find((written) => written.occurrence === ragId);
        return { name: pair?.name as string | undefined, at: occurrence?.span?.startByte ?? 0 };
      });
    })
    .filter((edge): edge is { name: string; at: number } => edge.name !== undefined && !META_VOCABULARY.has(edge.name))
    .sort((a, b) => a.at - b.at)
    .map((edge) => edge.name);
  const referenceEdges = counts
    .filter((count) => !count.isRecord)
    .flatMap((count) => count.ragNames.filter((rag) => !META_VOCABULARY.has(rag)).map((rag) => ({ rag, carrier: count })));
  const items: ComprehensionItem[] = counts
    .filter((count) => count.isRecord)
    .map((count) => ({ count, fields: recordFields(count.value) }))
    .filter(({ fields }) => fields["record"] === "comprehension-item")
    .map(({ count, fields }) => ({
      file: path,
      line: count.startLine,
      target: fields["target"] ?? "",
      question: fields["question"] ?? "",
      answer: fields["answer"] ?? "",
    }));
  return {
    name,
    path,
    source,
    title,
    basename: basename(path).replace(/\.rn$/u, ""),
    graph,
    counts,
    definition,
    definitionEdges: [...new Set(definitionEdges)],
    references: [...new Set(referenceEdges.map((edge) => edge.rag))],
    referenceEdges,
    items,
  };
}

export function loadCorpus(root: string): Corpus {
  const files = new Map<string, RagFile>();
  const excluded: CorpusExclusion[] = [];
  const unparsable: { path: string; messages: string[] }[] = [];
  const duplicates: { path: string; messages: string[] }[] = [];
  for (const entry of readdirSync(root).sort()) {
    if (!entry.endsWith(".rn") || entry === "README.rn") continue;
    const path = join(root, entry);
    const source = readFileSync(path, "utf8");
    const outcome = countUnits(source, path);
    if (!outcome.ok) {
      unparsable.push({ path, messages: outcome.diagnostics.map((d) => `${d.code}: ${d.message}`) });
      continue;
    }
    const exclusion = exclusionFor(path, outcome.counts);
    if (exclusion !== null) {
      excluded.push(exclusion);
      continue;
    }
    const read = readRagFile(path, source, outcome);
    if ("error" in read) unparsable.push({ path, messages: [...read.error] });
    else if (files.has(read.name)) duplicates.push({ path, messages: [`H1 \`${read.name}\` is already claimed by ${files.get(read.name)!.path}`] });
    else files.set(read.name, read);
  }
  return { root, files, excluded, unparsable, duplicates };
}

export function reachableFrom(corpus: Corpus, root: string): ReadonlySet<string> {
  const seen = new Set<string>();
  const queue = corpus.files.has(root) ? [root] : [];
  while (queue.length > 0) {
    const current = queue.shift()!;
    if (seen.has(current)) continue;
    seen.add(current);
    for (const edge of corpus.files.get(current)?.references ?? []) if (corpus.files.has(edge) && !seen.has(edge)) queue.push(edge);
  }
  return seen;
}

export function rootDefinition(corpus: Corpus, root: string): RootDefinitionReport {
  const file = corpus.files.get(root);
  const declared = [...(file?.definitionEdges ?? [])];
  const names = [...corpus.files.keys()].filter((name) => name !== root);
  const missing = names.filter((name) => !declared.includes(name));
  const unresolved = declared.filter((name) => !corpus.files.has(name));
  return {
    root,
    declared,
    missing,
    unresolved,
    complete: file?.definition !== null && file?.definition !== undefined && missing.length === 0 && unresolved.length === 0,
  };
}

/**
 * DD002 unresolved, DD003 cycle, DD004 title, DD005 untested, DD006 no definition,
 * DD007 unparsable, DD008 unreachable (a note: a file in the directory no chain from the root reaches —
 * a build's working files, for instance — which is therefore not held to DD005/DD006).
 */
/** {<A declared root may register a chain bound; DD011 is a note when a path exceeds it, never a failure. ^contract ^deep-chain>} */
export function checkCorpus(corpus: Corpus, root?: string, registration?: number | DepthRegistration): readonly ChainDiagnostic[] {
  const out: ChainDiagnostic[] = [];
  const inCorpus = root === undefined ? null : reachableFrom(corpus, root);
  for (const bad of corpus.unparsable) out.push({ code: "DD007", file: bad.path, line: null, message: bad.messages.join("; ") });
  for (const duplicate of corpus.duplicates) out.push({ code: "DD004", file: duplicate.path, line: 1, message: duplicate.messages.join("; ") });
  for (const file of corpus.files.values()) {
    if (file.title === null || !isRagNameForVersion(file.title, "renown/1.1")) {
      out.push({ code: "DD004", file: file.path, line: 1, message: `H1 is ${JSON.stringify(file.title)}; a rag file's title IS its rag name and must be a legal renown 1.1 rag name` });
    }
    const reachable = inCorpus === null || inCorpus.has(file.name);
    if (!reachable) out.push({ code: "DD008", file: file.path, line: null, message: `not reachable from root ${root}; not held to DD005/DD006 (a working file, or an orphan)` });
    if (reachable && file.definition === null) out.push({ code: "DD006", file: file.path, line: null, message: "no prose sequence — a rag file's first top-level non-record sequence is its definition" });
    for (const rag of file.references) {
      if (!corpus.files.has(rag)) {
        const line = file.counts.find((count) => count.ragNames.includes(rag))?.startLine ?? null;
        out.push({ code: "DD002", file: file.path, line, message: `^${rag} has no sibling file ${rag}.rn and is not in the meta vocabulary` });
      }
    }
    if (reachable && file.items.length === 0) out.push({ code: "DD005", file: file.path, line: null, message: "no comprehension-item record; an untested rag file is a defect" });
  }
  const state = new Map<string, "open" | "done">();
  const walk = (name: string, path: string[]): void => {
    const mark = state.get(name);
    if (mark === "done") return;
    if (mark === "open") {
      const cycle = [...path.slice(path.indexOf(name)), name];
      const file = corpus.files.get(name);
      out.push({ code: "DD003", file: file?.path ?? name, line: file?.definition?.startLine ?? null, message: `definition cycle: ${cycle.join(" -> ")}` });
      return;
    }
    state.set(name, "open");
    for (const edge of corpus.files.get(name)?.definitionEdges ?? []) if (corpus.files.has(edge)) walk(edge, [...path, name]);
    state.set(name, "done");
  };
  for (const name of corpus.files.keys()) walk(name, []);
  const maxHops = typeof registration === "number" ? registration : registration?.maxHops;
  if (root !== undefined && maxHops !== undefined) {
    const emitted = new Set<string>();
    for (const file of corpus.files.values()) {
      for (const sequence of file.counts.filter((count) => !count.isRecord)) {
        const hops = chainFor(corpus, root, file, sequence);
        if (hops === null || hops.length <= maxHops) continue;
        const key = `${file.path}\u0000${sequence.startLine}\u0000${hops.length}`;
        if (emitted.has(key)) continue;
        emitted.add(key);
        out.push({
          code: "DD011",
          file: file.path,
          line: sequence.startLine,
          message: `deep-chain: ${hops.length} hops from root ${root} to ${file.name} exceeds max ${maxHops}`,
        });
      }
    }
  }
  return out;
}

export interface ChainHop {
  readonly file: string;
  readonly rag: string;
  /**
   * "definition" — the file's first top-level prose sequence; "context" — a later top-level sequence
   * the reader passed on the way to the carrier; "carrier" — the sequence carrying the rag the reader
   * opens next (the top-level one, then the nested clause if the rag is nested); "target" — the
   * sequence asked about (its top-level ancestor, then itself if nested).
   */
  readonly kind: "definition" | "context" | "carrier" | "target";
  readonly line: number;
  readonly prose: string;
  readonly headingHops?: readonly HeadingHop[];
}

export interface HeadingHop {
  readonly file: string;
  readonly rag: string;
  readonly kind: "heading";
  readonly line: number;
  readonly prose: string;
  readonly headingLevel: number;
}

/**
 * Shortest path of REFERENCE edges from `root` to `target` (BFS, document order), or null.
 * Definition edges are the subset DD003 keeps acyclic; the reader's path may use any carrier,
 * since his rule has the reader read "the base document to the point of the parent sequence of
 * the sequence being carried" — wherever in the document that carrier sits.
 */
export function pathBetween(corpus: Corpus, root: string, target: string): readonly string[] | null {
  if (root === target) return [root];
  const previous = new Map<string, string>([[root, ""]]);
  const queue = [root];
  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const edge of corpus.files.get(current)?.references ?? []) {
      if (previous.has(edge) || !corpus.files.has(edge)) continue;
      previous.set(edge, current);
      if (edge === target) {
        const path = [edge];
        let cursor = current;
        while (cursor !== "") {
          path.unshift(cursor);
          cursor = previous.get(cursor)!;
        }
        return path;
      }
      queue.push(edge);
    }
  }
  return null;
}

function addHeadingHops(file: RagFile, throughLine: number, proseHops: readonly ChainHop[]): readonly ChainHop[] {
  if (proseHops.length === 0) return proseHops;
  const headings = markdownHeadings(file.source);
  const h1 = headings.find((heading) => heading.level === 1);
  const selected = headings
    .filter((heading) => h1 !== undefined && heading.level > 1 && heading.line > h1.line && heading.line <= throughLine)
    .map((heading): HeadingHop => ({
      file: file.path,
      rag: file.name,
      kind: "heading",
      line: heading.line,
      prose: heading.text,
      headingLevel: heading.level,
    }));
  let cursor = 0;
  return proseHops.map((hop, index) => {
    const previousLine = index === 0 ? Number.NEGATIVE_INFINITY : proseHops[index - 1]!.line;
    const headingHops: HeadingHop[] = h1 === undefined || index !== 0 ? [] : [{
      file: file.path,
      rag: file.name,
      kind: "heading",
      line: h1.line,
      prose: h1.text,
      headingLevel: h1.level,
    }];
    while (cursor < selected.length) {
      const heading = selected[cursor]!;
      if (heading.line > hop.line) break;
      if (heading.line > previousLine || index === 0) headingHops.push(heading);
      cursor += 1;
    }
    return headingHops.length === 0 ? hop : { ...hop, headingHops };
  });
}

/**
 * The reading chain for `sequence` (a UnitCount of `file`), entered by `root`.
 * Null when the target file is unreachable from the root by definition edges.
 */
export function chainFor(corpus: Corpus, root: string, file: RagFile, sequence: UnitCount): readonly ChainHop[] | null {
  const path = pathBetween(corpus, root, file.name);
  if (path === null) return null;
  const hops: ChainHop[] = [];
  const topLevelOf = (candidate: RagFile, count: UnitCount): UnitCount => {
    let cursor: UnitCount = count;
    for (;;) {
      const parent = parentOf(candidate.graph, cursor.id);
      if (parent === undefined || parent.virtualKind !== null) return cursor;
      const up = candidate.counts.find((item) => item.id === parent.id);
      if (up === undefined) return cursor;
      cursor = up;
    }
  };
  const topLevelProse = (candidate: RagFile): UnitCount[] => candidate.counts.filter((count) => !count.isRecord && count.depth === 0).sort((a, b) => a.startLine - b.startLine);
  for (let index = 0; index < path.length - 1; index += 1) {
    const current = corpus.files.get(path[index]!)!;
    const next = path[index + 1]!;
    const edge = current.referenceEdges.find((entry) => entry.rag === next);
    if (edge === undefined) continue;
    const carrierTop = topLevelOf(current, edge.carrier);
    const proseHops: ChainHop[] = [];
    for (const seq of topLevelProse(current)) {
      const isDefinition = seq.id === current.definition?.id;
      const kind: ChainHop["kind"] = isDefinition ? "definition" : seq.id === carrierTop.id ? "carrier" : "context";
      proseHops.push({ file: current.path, rag: current.name, kind, line: seq.startLine, prose: seq.value });
      if (seq.id === carrierTop.id) break;
    }
    if (edge.carrier.id !== carrierTop.id) proseHops.push({ file: current.path, rag: next, kind: "carrier", line: edge.carrier.startLine, prose: edge.carrier.value });
    hops.push(...addHeadingHops(current, edge.carrier.startLine, proseHops));
  }
  const targetTop = topLevelOf(file, sequence);
  const proseHops: ChainHop[] = [];
  for (const seq of topLevelProse(file)) {
    const isDefinition = seq.id === file.definition?.id;
    const kind: ChainHop["kind"] = isDefinition ? "definition" : seq.id === targetTop.id ? "target" : "context";
    proseHops.push({ file: file.path, rag: file.name, kind, line: seq.startLine, prose: seq.value });
    if (seq.id === targetTop.id) break;
  }
  if (sequence.id !== targetTop.id) proseHops.push({ file: file.path, rag: file.name, kind: "target", line: sequence.startLine, prose: sequence.value });
  hops.push(...addHeadingHops(file, sequence.startLine, proseHops));
  return hops;
}

/** The packet a zero-context judge reads: hops rendered as plain prose or headed markdown. */
export function renderPacket(hops: readonly ChainHop[], mode: PacketMode = "prose"): string {
  if (mode !== "prose" && mode !== "headed") throw new Error(`unknown packet mode '${String(mode)}'`);
  const packet: string[] = [];
  for (const hop of hops) {
    if (mode === "headed") {
      for (const heading of hop.headingHops ?? []) packet.push(`${"#".repeat(heading.headingLevel)} ${heading.prose}`);
    }
    packet.push(hop.prose);
  }
  return packet.join("\n\n");
}
