/**
 * `@soverain/dialectic-core` — `citations.ts`: does a citation rag name a
 * source a reader can open?
 *
 * {<rags/README.rn puts `^cites`, `^source` and `^quote` in the closed meta
 * vocabulary, so they owe no sibling file, and the core strip removes them
 * from the projection. A citation identifier is therefore written once, read
 * by nobody, and checked by nothing: it is the one thing in a rag file that
 * can be wrong without any spine noticing. The approval of run
 * rag-loyal-opposition was refused for exactly that — a scholar's surname
 * carried inside `^cites(henry-1954)` through two rounds, where the author is
 * McHenry. ^why ^load-bearing>}
 *
 * {<The check is resolution, not truth. A `record: citation` sequence declares
 * an identifier, its author, its title, where it was published, a retrievable
 * identifier and how far this corpus actually reached it. DD010 says an
 * identifier resolves to no such record; DD011 says a citation rag names
 * nothing at all; DD012 is a note, that a declared record is cited nowhere.
 * Writing the record is what forces an author to open the publisher's page,
 * which is where a misattribution dies. ^decision ^scope>}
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

export type CitationCode = "DD010" | "DD011" | "DD012" | "DD013" | "DD015";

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
  readonly fields: Readonly<Record<string, string>>;
}

export interface CitationReport {
  readonly uses: readonly CitationUse[];
  readonly records: readonly CitationRecord[];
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
      if (fields["record"] === "citation") {
        const id = fields["id"] ?? "";
        records.push({ file: file.path, line: count.startLine, id, fields });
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
 * DD010 a citation identifier resolving to no `record: citation` in the corpus;
 * DD011 a citation rag written bare, naming nothing; DD012 a note, a declared
 * record nothing cites. `root` restricts the report to the files that root
 * reaches, so a shared directory does not report another corpus's citations.
 */
export function checkCitations(corpus: Corpus, reachable?: ReadonlySet<string>): CitationReport {
  const uses: CitationUse[] = [];
  const records: CitationRecord[] = [];
  const unattributed: CitationUse[] = [];
  for (const file of corpus.files.values()) {
    if (reachable !== undefined && !reachable.has(file.name)) continue;
    const found = citationsOf(file);
    uses.push(...found.uses);
    records.push(...found.records);
    unattributed.push(...found.unattributed);
  }
  const declared = new Map(records.map((record) => [record.id, record]));
  const cited = new Set<string>();
  const diagnostics: CitationDiagnostic[] = [];
  for (const use of uses) {
    if (use.id === null) {
      diagnostics.push({ code: "DD011", file: use.file, line: use.line, message: `^${use.rag} names nothing; a citation rag must carry an identifier` });
      continue;
    }
    cited.add(use.id);
    if (!declared.has(use.id)) {
      diagnostics.push({ code: "DD010", file: use.file, line: use.line, message: `^${use.rag}(${use.id}) resolves to no \`record: citation\` with id ${use.id}` });
    }
  }
  for (const record of records) {
    if (record.id === "" || !cited.has(record.id)) {
      diagnostics.push({ code: "DD012", file: record.file, line: record.line, message: `citation record ${JSON.stringify(record.id)} is cited by no sequence in this corpus` });
    }
  }
  for (const file of corpus.files.values()) {
    if (reachable !== undefined && !reachable.has(file.name)) continue;
    for (const item of file.items) {
      if (findTarget(file, item.target) === undefined) {
        diagnostics.push({ code: "DD015", file: file.path, line: item.line, message: `comprehension item target ${JSON.stringify(item.target)} matches no sequence in this file` });
      }
    }
  }
  for (const bare of unattributed) {
    diagnostics.push({ code: "DD013", file: bare.file, line: bare.line, message: `^${bare.rag} marks another's words with no ^cites or ^source on the same sequence` });
  }
  return { uses, records, unattributed, diagnostics };
}
