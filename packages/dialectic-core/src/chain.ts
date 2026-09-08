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

import { countUnits, type UnitCount } from "./units.js";

/** Rags that describe a sequence's standing, not its meaning — no file owed (rags/README.rn). */
export const META_VOCABULARY: ReadonlySet<string> = new Set([
  "definition", "fact", "judgment", "confidence", "salience", "well-being", "excitement", "drift",
  "verbatim", "recorded", "quote", "source", "cites", "example", "elaboration", "history", "sense",
  "period", "origin", "counter", "objection", "reply", "falsifier", "confirms", "revises", "new",
]);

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
  /** The file's basename without .rn — a filing convention, reported beside the name. */
  readonly basename: string;
  readonly graph: RenownGraph;
  readonly counts: readonly UnitCount[];
  /** The first top-level prose sequence, or null. */
  readonly definition: UnitCount | null;
  /** Rags used inside the definition (nested included), outside the meta vocabulary. */
  readonly definitionEdges: readonly string[];
  /** Every non-meta level-0 rag anywhere in the file, in document order. */
  readonly references: readonly string[];
  /** The same, with the sequence that carries each — the reader's path follows these. */
  readonly referenceEdges: readonly { readonly rag: string; readonly carrier: UnitCount }[];
  readonly items: readonly ComprehensionItem[];
}

export interface Corpus {
  readonly root: string;
  readonly files: ReadonlyMap<string, RagFile>;
  readonly unparsable: readonly { readonly path: string; readonly messages: readonly string[] }[];
  readonly duplicates: readonly { readonly path: string; readonly messages: readonly string[] }[];
}

function firstH1(source: string): string | null {
  for (const line of source.split(/\r?\n/u)) {
    if (line.startsWith("# ")) return line.slice(2).trim();
  }
  return null;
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

/** `key: value` lines of a record sequence's value. */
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
  if (!outcome.ok) return { error: outcome.diagnostics.map((d) => `${d.code}: ${d.message}`) };
  const { graph, counts } = outcome;
  // His rule: "every renown file can be seen as a rag where the title of the file is the rag name".
  // The H1 is the name; the basename is a filing convention (rags/<name>.rn) and is only reported.
  const title = firstH1(source);
  const name = title !== null && isRagNameForVersion(title, "renown/1.1") ? title : basename(path).replace(/\.rn$/u, "");
  const topLevel = counts.filter((count) => {
    const parent = parentOf(graph, count.id);
    return parent !== undefined && parent.virtualKind === "document";
  });
  const definition = topLevel.find((count) => !count.isRecord) ?? null;
  const defIds = definition === null ? new Set<SequenceId>() : descendantIds(graph, definition.id);
  const byId = new Map(counts.map((count) => [count.id, count]));
  // Definition edges in DOCUMENT order (by the rag occurrence's own byte), not in
  // iteration order: a nested rag written before an outer one is read first.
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
    .filter((c) => !c.isRecord)
    .flatMap((count) => count.ragNames.filter((rag) => !META_VOCABULARY.has(rag)).map((rag) => ({ rag, carrier: count })));
  const references = referenceEdges.map((edge) => edge.rag);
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
    references: [...new Set(references)],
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

/** Every rag name reachable from `root` by definition edges, root included. */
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

/**
 * DD002 unresolved, DD003 cycle, DD004 title, DD005 untested, DD006 no definition,
 * DD007 unparsable, DD008 unreachable (a note: a file in the directory no chain from the root reaches —
 * a build's working files, for instance — which is therefore not held to DD005/DD006).
 */
export function checkCorpus(corpus: Corpus, root?: string): readonly ChainDiagnostic[] {
  const out: ChainDiagnostic[] = [];
  const inCorpus = root === undefined ? null : reachableFrom(corpus, root);
  for (const bad of corpus.unparsable) {
    out.push({ code: "DD007", file: bad.path, line: null, message: bad.messages.join("; ") });
  }
  for (const dup of corpus.duplicates) {
    out.push({ code: "DD004", file: dup.path, line: 1, message: dup.messages.join("; ") });
  }
  for (const file of corpus.files.values()) {
    if (file.title === null || !isRagNameForVersion(file.title, "renown/1.1")) {
      out.push({ code: "DD004", file: file.path, line: 1, message: `H1 is ${JSON.stringify(file.title)}; a rag file's title IS its rag name and must be a legal renown 1.1 rag name` });
    }
    const reachable = inCorpus === null || inCorpus.has(file.name);
    if (!reachable) {
      out.push({ code: "DD008", file: file.path, line: null, message: `not reachable from root ${root}; not held to DD005/DD006 (a working file, or an orphan)` });
    }
    if (reachable && file.definition === null) {
      out.push({ code: "DD006", file: file.path, line: null, message: "no prose sequence — a rag file's first top-level non-record sequence is its definition" });
    }
    for (const rag of file.references) {
      if (!corpus.files.has(rag)) {
        const line = file.counts.find((c) => c.ragNames.includes(rag))?.startLine ?? null;
        out.push({ code: "DD002", file: file.path, line, message: `^${rag} has no sibling file ${rag}.rn and is not in the meta vocabulary` });
      }
    }
    if (reachable && file.items.length === 0) {
      out.push({ code: "DD005", file: file.path, line: null, message: "no comprehension-item record; an untested rag file is a defect" });
    }
  }
  // DD003: cycles on definition edges.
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
    for (const edge of corpus.files.get(name)?.definitionEdges ?? []) {
      if (corpus.files.has(edge)) walk(edge, [...path, name]);
    }
    state.set(name, "done");
  };
  for (const name of corpus.files.keys()) walk(name, []);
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

/**
 * The reading chain for `sequence` (a UnitCount of `file`), entered by `root`.
 * Null when the target file is unreachable from the root by definition edges.
 */
export function chainFor(corpus: Corpus, root: string, file: RagFile, sequence: UnitCount): readonly ChainHop[] | null {
  const path = pathBetween(corpus, root, file.name);
  if (path === null) return null;
  const hops: ChainHop[] = [];
  const topLevelOf = (f: RagFile, count: UnitCount): UnitCount => {
    let cursor: UnitCount = count;
    for (;;) {
      const parent = parentOf(f.graph, cursor.id);
      if (parent === undefined || parent.virtualKind !== null) return cursor;
      const up = f.counts.find((c) => c.id === parent.id);
      if (up === undefined) return cursor;
      cursor = up;
    }
  };
  const topLevelProse = (f: RagFile): UnitCount[] => f.counts.filter((c) => !c.isRecord && c.depth === 0).sort((a, b) => a.startLine - b.startLine);
  // Every file on the path but the last: the reader reads it from the top through the sequence that carries the next rag.
  for (let index = 0; index < path.length - 1; index += 1) {
    const current = corpus.files.get(path[index]!)!;
    const next = path[index + 1]!;
    const edge = current.referenceEdges.find((e) => e.rag === next);
    if (edge === undefined) continue;
    const carrierTop = topLevelOf(current, edge.carrier);
    for (const seq of topLevelProse(current)) {
      const isDefinition = seq.id === current.definition?.id;
      const kind: ChainHop["kind"] = isDefinition ? "definition" : seq.id === carrierTop.id ? "carrier" : "context";
      hops.push({ file: current.path, rag: current.name, kind, line: seq.startLine, prose: seq.value });
      if (seq.id === carrierTop.id) break;
    }
    if (edge.carrier.id !== carrierTop.id) {
      hops.push({ file: current.path, rag: next, kind: "carrier", line: edge.carrier.startLine, prose: edge.carrier.value });
    }
  }
  // The target file: from the top through the target's top-level ancestor, then the nested target if any.
  const targetTop = topLevelOf(file, sequence);
  for (const seq of topLevelProse(file)) {
    const isDefinition = seq.id === file.definition?.id;
    const kind: ChainHop["kind"] = isDefinition ? "definition" : seq.id === targetTop.id ? "target" : "context";
    hops.push({ file: file.path, rag: file.name, kind, line: seq.startLine, prose: seq.value });
    if (seq.id === targetTop.id) break;
  }
  if (sequence.id !== targetTop.id) {
    hops.push({ file: file.path, rag: file.name, kind: "target", line: sequence.startLine, prose: sequence.value });
  }
  return hops;
}

/** The packet a zero-context judge reads: hops rendered as plain prose, in order. */
export function renderPacket(hops: readonly ChainHop[]): string {
  return hops.map((hop) => hop.prose).join("\n\n");
}
