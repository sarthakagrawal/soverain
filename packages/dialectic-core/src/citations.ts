/**
 * `@soverain/dialectic-core` — `citations.ts`: does a citation rag name a
 * source a reader can open?
 *
 * {<The meta vocabulary carries `^cites`, `^source` and `^quote`; checked uses stay in the root's reachable files, while records
 * resolve across the whole loaded corpus. ^decision ^resolution ^load-bearing>}
 *
 * {<The check is resolution, not truth. Citation and quotation records with identifiers resolve; DD020 names none, DD026 names a duplicate,
 * DD021 names a bare citation rag, and DD022 notes a record cited nowhere in the full directory. ^decision ^scope>}
 *
 * Pure over a loaded corpus; the CLI does the IO.
 */
import type { Corpus, RagFile } from "./chain.js";
import { findTarget } from "./comprehend.js";
import type { UnitCount } from "./units.js";

/** The meta rags whose meta-tree child is a SOURCE identifier, resolvable to a record. */
export const CITATION_RAGS: ReadonlySet<string> = new Set(["cites", "source"]);

/** The meta rags that mark another's words, and so owe an attribution on the same sequence. */
export const QUOTATION_RAGS: ReadonlySet<string> = new Set(["quote", "verbatim"]);

export type CitationCode = "DD020" | "DD021" | "DD022" | "DD023" | "DD024" | "DD026";

export interface CitationDiagnostic {
  readonly code: CitationCode;
  readonly file: string;
  readonly line: number;
  readonly message: string;
}

export interface CitationUse {
  readonly file: string;
  readonly line: number;
  readonly rag: string;
  /** The meta-tree child, or null when the rag was written bare. */
  readonly id: string | null;
}

export interface CitationRecord {
  readonly file: string;
  readonly line: number;
  readonly id: string;
  readonly kind: string;
  readonly fields: Readonly<Record<string, string>>;
}

export interface CitationResolution {
  readonly id: string;
  readonly kind: string;
  readonly file: string;
  readonly line: number;
}

export interface CitationReport {
  readonly checkedFiles: readonly string[];
  readonly resolutionFiles: readonly string[];
  readonly uses: readonly CitationUse[];
  readonly records: readonly CitationRecord[];
  readonly resolutions: readonly CitationResolution[];
  /** Sequences marking another's words with no source rag beside them. */
  readonly unattributed: readonly CitationUse[];
  readonly diagnostics: readonly CitationDiagnostic[];
}

/** The lines a sequence occupies, joined — enough to read its own rag tokens. */
function sequenceSource(file: RagFile, count: UnitCount): string {
  return file.source.split(/\r?\n/u).slice(count.startLine - 1, count.endLine).join("\n");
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

const USE = /\^(cites|source)(\(([^)]*)\))?/gu;

export function citationsOf(file: RagFile): { uses: CitationUse[]; records: CitationRecord[]; unattributed: CitationUse[] } {
  const uses: CitationUse[] = [];
  const records: CitationRecord[] = [];
  const unattributed: CitationUse[] = [];
  for (const count of file.counts) {
    if (count.isRecord) {
      const fields = recordFields(count.value);
      const kind = fields["record"] ?? ""; const id = fields["id"] ?? ""; if (kind === "citation" || (kind === "quotation" && id !== "")) {
        records.push({ file: file.path, line: count.startLine, id, kind, fields });
      }
      continue;
    }
    const quotes = count.ragNames.some((rag) => QUOTATION_RAGS.has(rag));
    const sources = count.ragNames.some((rag) => CITATION_RAGS.has(rag));
    if (quotes && !sources) unattributed.push({ file: file.path, line: count.startLine, rag: count.ragNames.find((rag) => QUOTATION_RAGS.has(rag))!, id: null });
    if (!sources) continue;
    const text = sequenceSource(file, count);
    for (const match of text.matchAll(USE)) {
      const child = match[3]?.trim() ?? "";
      uses.push({ file: file.path, line: count.startLine, rag: match[1]!, id: child === "" ? null : child });
    }
  }
  return { uses, records, unattributed };
}

/**
 * {<DD020 names an identifier absent from the resolution universe; DD021 names
 * a bare citation rag; DD022 notes a record cited nowhere in the full directory;
 * DD026 names a duplicate identifier. The optional root limits only checked-use
 * diagnostics. ^contract>}
 */
export function checkCitations(corpus: Corpus, reachable?: ReadonlySet<string>): CitationReport {
  const uses: CitationUse[] = [];
  const records: CitationRecord[] = [];
  const unattributed: CitationUse[] = [];
  const checked = [...corpus.files.values()].filter((file) => reachable === undefined || reachable.has(file.name));
  const resolution = [...corpus.files.values()];
  for (const file of checked) {
    const found = citationsOf(file);
    uses.push(...found.uses);
    unattributed.push(...found.unattributed);
  }
  const directoryCited = new Set<string>();
  for (const file of resolution) {
    const found = citationsOf(file);
    records.push(...found.records);
    for (const use of found.uses) if (use.id !== null) directoryCited.add(use.id);
  }
  const declared = new Map<string, CitationRecord[]>();
  for (const record of records) {
    const entries = declared.get(record.id);
    if (entries === undefined) declared.set(record.id, [record]);
    else entries.push(record);
  }
  const checkedCited = new Set<string>();
  const resolutions: CitationResolution[] = [];
  const diagnostics: CitationDiagnostic[] = [];
  for (const use of uses) {
    if (use.id === null) {
      diagnostics.push({ code: "DD021", file: use.file, line: use.line, message: `^${use.rag} names nothing; a citation rag must carry an identifier` });
      continue;
    }
    checkedCited.add(use.id);
    if (!declared.has(use.id)) {
      diagnostics.push({ code: "DD020", file: use.file, line: use.line, message: `^${use.rag}(${use.id}) resolves to no record declaring id ${use.id}` });
    }
  }
  for (const id of checkedCited) {
    for (const record of declared.get(id) ?? []) resolutions.push({ id, kind: record.kind, file: record.file, line: record.line });
  }
  for (const [id, entries] of declared) {
    if (id !== "" && entries.length > 1) {
      diagnostics.push({ code: "DD026", file: entries[1]!.file, line: entries[1]!.line, message: `identifier ${JSON.stringify(id)} is declared by ${entries.length} records: ${entries.map((record) => `${record.kind} ${record.file}:${record.line}`).join(", ")}` });
    }
  }
  for (const record of records) {
    if (record.id === "" || !directoryCited.has(record.id)) {
      diagnostics.push({ code: "DD022", file: record.file, line: record.line, message: `${record.kind} record ${JSON.stringify(record.id)} is cited by no sequence in this directory` });
    }
  }
  for (const file of checked) {
    for (const item of file.items) {
      if (findTarget(file, item.target) === undefined) {
        diagnostics.push({ code: "DD024", file: file.path, line: item.line, message: `comprehension item target ${JSON.stringify(item.target)} matches no sequence in this file` });
      }
    }
  }
  for (const bare of unattributed) {
    diagnostics.push({ code: "DD023", file: bare.file, line: bare.line, message: `^${bare.rag} marks another's words with no ^cites or ^source on the same sequence` });
  }
  return { checkedFiles: checked.map((file) => file.name), resolutionFiles: resolution.map((file) => file.name), uses, records, resolutions, unattributed, diagnostics };
}
