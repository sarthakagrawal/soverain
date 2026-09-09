import { readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";

import { isRagNameForVersion, writtenTags, type RenownGraph, type SequenceId, type SequenceRecord } from "@soverain/renown-core";

import { countUnits, type UnitCount } from "./units.js";

export const META_VOCABULARY: ReadonlySet<string> = new Set([
  "definition", "fact", "judgment", "confidence", "salience", "well-being", "excitement", "drift",
  "verbatim", "recorded", "quote", "source", "cites", "example", "elaboration", "history", "sense",
  "period", "origin", "counter", "objection", "reply", "falsifier", "confirms", "revises", "new",
]);

export type PacketMode = "prose" | "headed";
export const DEFAULT_PACKET_MODE: PacketMode = "headed";

export type ChainCode = "DD002" | "DD003" | "DD004" | "DD005" | "DD006" | "DD007" | "DD008";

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
  readonly unparsable: readonly { readonly path: string; readonly messages: readonly string[] }[];
  readonly duplicates: readonly { readonly path: string; readonly messages: readonly string[] }[];
}

interface MarkdownHeading {
  readonly level: number;
  readonly line: number;
  readonly text: string;
}

function markdownHeadings(source: string): readonly MarkdownHeading[] {
  const headings: MarkdownHeading[] = [];
  for (const [index, line] of source.split(/\r?\n/u).entries()) {
    const match = /^(#{1,6})[ \t]+(.+)$/u.exec(line);
    if (match === null) continue;
    headings.push({ level: match[1]!.length, line: index + 1, text: match[2]!.trim() });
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

export function readRagFile(path: string, source: string): RagFile | { readonly error: readonly string[] } {
  const outcome = countUnits(source, path);
  if (!outcome.ok) return { error: outcome.diagnostics.map((diagnostic) => `${diagnostic.code}: ${diagnostic.message}`) };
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
  const unparsable: { path: string; messages: string[] }[] = [];
  const duplicates: { path: string; messages: string[] }[] = [];
  for (const entry of readdirSync(root).sort()) {
    if (!entry.endsWith(".rn") || entry === "README.rn") continue;
    const path = join(root, entry);
    const read = readRagFile(path, readFileSync(path, "utf8"));
    if ("error" in read) unparsable.push({ path, messages: [...read.error] });
    else if (files.has(read.name)) duplicates.push({ path, messages: [`H1 \`${read.name}\` is already claimed by ${files.get(read.name)!.path}`] });
    else files.set(read.name, read);
  }
  return { root, files, unparsable, duplicates };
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

export function checkCorpus(corpus: Corpus, root?: string): readonly ChainDiagnostic[] {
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
  return out;
}

export interface ChainHop {
  readonly file: string;
  readonly rag: string;
  readonly kind: "heading" | "definition" | "context" | "carrier" | "target";
  readonly line: number;
  readonly prose: string;
  readonly headingLevel?: number;
}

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

function addHeadings(file: RagFile, throughLine: number, proseHops: readonly ChainHop[]): readonly ChainHop[] {
  const headings = markdownHeadings(file.source);
  const h1 = headings.find((heading) => heading.level === 1);
  const titleHop: ChainHop[] = h1 === undefined ? [] : [{
    file: file.path,
    rag: file.name,
    kind: "heading",
    line: h1.line,
    prose: h1.text,
    headingLevel: h1.level,
  }];
  const intervening = headings
    .filter((heading) => heading.level > 1 && h1 !== undefined && heading.line > h1.line && heading.line <= throughLine)
    .map((heading): ChainHop => ({
      file: file.path,
      rag: file.name,
      kind: "heading",
      line: heading.line,
      prose: heading.text,
      headingLevel: heading.level,
    }));
  const ordered = [...proseHops, ...intervening].sort((left, right) => {
    const byLine = left.line - right.line;
    if (byLine !== 0) return byLine;
    return left.kind === "heading" ? -1 : right.kind === "heading" ? 1 : 0;
  });
  return [...titleHop, ...ordered];
}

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
    hops.push(...addHeadings(current, edge.carrier.startLine, proseHops));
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
  hops.push(...addHeadings(file, sequence.startLine, proseHops));
  return hops;
}

export function renderPacket(hops: readonly ChainHop[], mode: PacketMode = DEFAULT_PACKET_MODE): string {
  if (mode !== "prose" && mode !== "headed") throw new Error(`unknown packet mode '${String(mode)}'`);
  return hops
    .filter((hop) => mode === "headed" || hop.kind !== "heading")
    .map((hop) => hop.kind === "heading" ? `${"#".repeat(hop.headingLevel ?? 1)} ${hop.prose}` : hop.prose)
    .join("\n\n");
}
