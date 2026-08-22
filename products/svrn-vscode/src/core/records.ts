import type { Diagnostic } from "./config.js";
import { markdownProfile, parseDocument, writtenTags } from "../../../../packages/renown-core/src/index.ts";

export type DecisionKind = "question" | "physical-ask" | "sign-off";
export type DecisionStatus = "open" | "answered" | "done";

export interface DecisionRecord {
  readonly id: string;
  readonly kind: DecisionKind;
  readonly status: DecisionStatus;
  readonly title: string;
  readonly recommendation: string;
  readonly options: string;
  readonly path: string;
  readonly source: string;
  readonly startByte: number;
  readonly endByte: number;
  readonly startLine: number;
  readonly fields: Readonly<Record<string, string>>;
  readonly sourceKind?: "rn" | "rnd";
  readonly projection?: { readonly sequenceId: string; readonly currentPath: string | null };
}

export function recordsFromText(_text: string, _path: string): { records: readonly DecisionRecord[]; diagnostics: readonly Diagnostic[] } {
  const parsed = parseDocument(_text, { documentId: _path as never, profile: markdownProfile });
  if (!parsed.ok) {
    const recovered = manualRecords(_text, _path);
    return { records: recovered, diagnostics: parsed.diagnostics.map((entry) => entry.span === null
      ? { class: "invalid-record", message: entry.message, path: _path }
      : { class: "invalid-record", message: entry.message, path: _path, startByte: entry.span.startByte, endByte: entry.span.endByte }) };
  }
  const records: DecisionRecord[] = [];
  const diagnostics: Diagnostic[] = [];
  for (const [id, node] of parsed.graph.sequences) {
    if (node.virtualKind !== null || parsed.graph.ragIds.has(id as never) || node.span === null) continue;
    const rags = writtenTags(parsed.graph, id).map((pair) => String(pair.name));
    if (!rags.includes("design-question")) continue;
    if (node.sequence[1].split(/\r?\n/).find((line) => line.trim() !== "")?.trim() !== "record: design-question") continue;
    const fields: Record<string, string> = {};
    for (const line of node.sequence[1].split(/\r?\n/)) {
      const colon = line.indexOf(":");
      if (colon > 0) fields[line.slice(0, colon).trim()] = line.slice(colon + 1).trim();
    }
    if (fields["record"] !== "design-question") continue;
    const kind = fields["kind"];
    const status = fields["status"];
    const validKind = kind === "question" || kind === "physical-ask" || kind === "sign-off";
    const validStatus = status === "open" || status === "answered" || status === "done";
    if ((fields["id"] ?? "") === "" || !validKind || !validStatus) {
      diagnostics.push({ class: "invalid-record", message: `invalid design-question record at ${_path}:${String(node.span.startLine)}`, path: _path, startByte: node.span.startByte, endByte: node.span.endByte });
      continue;
    }
    const source = Buffer.from(_text).subarray(node.span.startByte, node.span.endByte).toString("utf8");
    records.push({
      id: fields["id"]!, kind, status, title: fields["title"] ?? fields["id"]!, recommendation: fields["recommendation"] ?? "none",
      options: fields["options"] ?? "none", path: _path, source, startByte: node.span.startByte, endByte: node.span.endByte,
      startLine: node.span.startLine, fields,
    });
  }
  return { records, diagnostics };
}

function manualRecords(text: string, path: string): DecisionRecord[] {
  const records: DecisionRecord[] = [];
  let cursor = 0;
  while (cursor < text.length) {
    const start = text.indexOf("{<record: design-question", cursor); if (start < 0) break;
    const closing = text.indexOf("^design-question>}", start); if (closing < 0) break;
    const end = closing + "^design-question>}".length; const source = text.slice(start, end); const fields: Record<string, string> = {};
    for (const line of source.slice(2, -2).split(/\r?\n/)) { const colon = line.indexOf(":"); if (colon > 0) fields[line.slice(0, colon).trim()] = line.slice(colon + 1).trim(); }
    const kind = fields["kind"]; const status = fields["status"];
    if ((fields["id"] ?? "") !== "" && (kind === "question" || kind === "physical-ask" || kind === "sign-off") && (status === "open" || status === "answered" || status === "done")) {
      const startByte = Buffer.byteLength(text.slice(0, start)); const endByte = startByte + Buffer.byteLength(source);
      records.push({ id: fields["id"]!, kind, status, title: fields["title"] ?? fields["id"]!, recommendation: fields["recommendation"] ?? "none", options: fields["options"] ?? "none", path, source, startByte, endByte, startLine: text.slice(0, start).split(/\r?\n/).length, fields });
    }
    cursor = end;
  }
  return records;
}

export function duplicateRecordDiagnostics(_records: readonly DecisionRecord[]): readonly Diagnostic[] {
  const counts = new Map<string, number>();
  for (const record of _records) counts.set(record.id, (counts.get(record.id) ?? 0) + 1);
  return _records.filter((record) => (counts.get(record.id) ?? 0) > 1).map((record) => ({ class: "duplicate-record", message: `duplicate decision id ${record.id}`, path: record.path, startByte: record.startByte, endByte: record.endByte }));
}
