import {
  markdownProfile,
  parseDocument,
  writtenTags,
  type DocumentId,
  type RenownDiagnostic,
  type RenownGraph,
  type SequenceId,
  type SequenceRecord,
} from "@soverain/renown-core";

export const FIFTEEN = 15;

export interface UnitCount {
  readonly id: SequenceId;
  readonly startLine: number;
  readonly endLine: number;
  readonly depth: number;
  readonly isRecord: boolean;
  readonly words: number;
  readonly rags: number;
  readonly subsequences: number;
  readonly total: number;
  readonly ownProse: string;
  readonly value: string;
  readonly ragNames: readonly string[];
}

export interface UnitsDiagnostic {
  readonly code: "DD001";
  readonly line: number;
  readonly message: string;
}

export type UnitsOutcome =
  | { readonly ok: true; readonly counts: readonly UnitCount[]; readonly violations: readonly UnitsDiagnostic[]; readonly graph: RenownGraph }
  | { readonly ok: false; readonly diagnostics: readonly RenownDiagnostic[] };

const WORD = /[\p{L}\p{N}]/u;

export function words(prose: string): readonly string[] {
  return prose.split(/\s+/u).filter((token) => token.length > 0 && WORD.test(token));
}

function isRecordText(value: string): boolean {
  return value.trimStart().startsWith("record:");
}

function textChildrenOf(graph: RenownGraph): Map<SequenceId, SequenceRecord[]> {
  const map = new Map<SequenceId, SequenceRecord[]>();
  for (const record of graph.sequences.values()) {
    if (graph.ragIds.has(record.id as never)) continue;
    const parent = record.sequence[0];
    if (parent === null) continue;
    const list = map.get(parent) ?? [];
    list.push(record);
    map.set(parent, list);
  }
  return map;
}

function ragTokenRange(graph: RenownGraph, bytes: Buffer, ragId: SequenceId, limit: number): [number, number] {
  const record = graph.sequences.get(ragId);
  if (record === undefined || record.span === null) return [0, 0];
  let end = record.span.endByte;
  for (const meta of record.sequence[2]) end = Math.max(end, ragTokenRange(graph, bytes, meta, limit)[1]);
  while (end < limit && bytes[end] === 0x29) end += 1;
  if (end + 1 < limit && bytes[end] === 0x2c && /[A-Za-z]/u.test(String.fromCharCode(bytes[end + 1]!))) end += 1;
  return [record.span.startByte, end];
}

function ownProseBytes(bytes: Buffer, start: number, end: number, blanks: readonly [number, number][]): string {
  const out = Buffer.from(bytes.subarray(start, end));
  for (const [s, e] of blanks) {
    let from = Math.max(s, start);
    const to = Math.min(e, end);
    if (from > start && bytes[from - 1] === 0x5e) from -= 1;
    for (let i = from; i < to; i += 1) out[i - start] = 0x20;
  }
  return out.toString("utf8").replace(/\s+/gu, " ").trim();
}

export function countUnits(source: string, documentId: string): UnitsOutcome {
  const parsed = parseDocument(source, { documentId: documentId as DocumentId, profile: markdownProfile });
  if (!parsed.ok) return { ok: false, diagnostics: parsed.diagnostics };
  const graph = parsed.graph;
  const bytes = Buffer.from(source, "utf8");
  const children = textChildrenOf(graph);
  const depthOf = (record: SequenceRecord): number => {
    let depth = 0;
    let cursor: SequenceRecord | undefined = record;
    while (cursor !== undefined && cursor.sequence[0] !== null) {
      const parent: SequenceRecord | undefined = graph.sequences.get(cursor.sequence[0]);
      if (parent === undefined || parent.virtualKind !== null) break;
      depth += 1;
      cursor = parent;
    }
    return depth;
  };
  const counts: UnitCount[] = [];
  for (const record of graph.sequences.values()) {
    if (record.virtualKind !== null || record.span === null) continue;
    if (graph.ragIds.has(record.id as never)) continue;
    const { startByte, endByte, startLine, endLine } = record.span;
    const innerStart = startByte + 2;
    const innerEnd = endByte - 2;
    const kids = (children.get(record.id) ?? []).filter((kid) => kid.span !== null);
    const blanks: [number, number][] = [
      ...kids.map((kid) => [kid.span!.startByte, kid.span!.endByte] as [number, number]),
      ...record.sequence[2].map((ragId) => ragTokenRange(graph, bytes, ragId, innerEnd)),
    ];
    const ownProse = ownProseBytes(bytes, innerStart, innerEnd, blanks);
    const written = writtenTags(graph, record.id);
    const value = record.sequence[1];
    const isRecord = isRecordText(value);
    const wordCount = words(ownProse).length;
    counts.push({
      id: record.id,
      startLine,
      endLine,
      depth: depthOf(record),
      isRecord,
      words: wordCount,
      rags: written.length,
      subsequences: kids.length,
      total: wordCount + written.length + kids.length,
      ownProse,
      value,
      ragNames: written.map((pair) => pair.name as string),
    });
  }
  counts.sort((a, b) => a.startLine - b.startLine || a.depth - b.depth);
  const violations: UnitsDiagnostic[] = counts
    .filter((count) => !count.isRecord && count.total > FIFTEEN)
    .map((count) => ({
      code: "DD001" as const,
      line: count.startLine,
      message: `sequence at line ${count.startLine} has ${count.total} units (${count.words} words + ${count.rags} rags + ${count.subsequences} subsequences); the law allows ${FIFTEEN}`,
    }));
  return { ok: true, counts, violations, graph };
}
