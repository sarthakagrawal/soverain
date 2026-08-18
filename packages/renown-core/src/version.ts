/** Renown document-version negotiation and the Renown 1.1 compatibility bridge. [ADR-0021] */
import type { DocumentId, RenownDiagnostic, SourceSpan } from "./types.js";

export type RenownGrammarVersion = "renown/1.0" | "renown/1.1";

export const RENOWN_1_1_DIRECTIVE = "#!renown/1.1" as const;

/** The bridge recognizes 1.1 but intentionally advertises only 1.0 support. */
export const RENOWN_SUPPORTED_GRAMMAR_VERSIONS: readonly RenownGrammarVersion[] = Object.freeze([
  "renown/1.0",
]);

export interface RenownVersionInspection {
  readonly grammarVersion: RenownGrammarVersion;
  readonly declared: boolean;
  /** UTF-16 character end of the directive text, excluding its line ending. */
  readonly directiveEnd: number;
}

/**
 * Only the exact first line `#!renown/1.1` declares 1.1. A BOM, whitespace,
 * prefix text, suffix text, or occurrence after byte zero is ordinary 1.0
 * host content. Headerless documents remain 1.0.
 */
export function inspectRenownGrammarVersion(source: string): RenownVersionInspection {
  const newline = source.indexOf("\n");
  const rawFirstLine = newline === -1 ? source : source.slice(0, newline);
  const firstLine = rawFirstLine.endsWith("\r") ? rawFirstLine.slice(0, -1) : rawFirstLine;
  if (firstLine === RENOWN_1_1_DIRECTIVE) {
    return { grammarVersion: "renown/1.1", declared: true, directiveEnd: RENOWN_1_1_DIRECTIVE.length };
  }
  return { grammarVersion: "renown/1.0", declared: false, directiveEnd: 0 };
}

function directiveSpan(documentId: DocumentId): SourceSpan {
  return {
    documentId,
    startByte: 0,
    endByte: RENOWN_1_1_DIRECTIVE.length,
    startLine: 1,
    endLine: 1,
  };
}

/** RN103 is returned before host partitioning, AST construction, or output. */
export function unsupportedRenownGrammarDiagnostic(
  source: string,
  documentId: DocumentId,
  supported: readonly RenownGrammarVersion[] = RENOWN_SUPPORTED_GRAMMAR_VERSIONS,
): RenownDiagnostic | null {
  const inspected = inspectRenownGrammarVersion(source);
  if (supported.includes(inspected.grammarVersion)) return null;
  return {
    code: "RN103",
    severity: "error",
    message: `Renown grammar '${inspected.grammarVersion}' is recognized but unsupported; supported versions: ${supported.join(", ")}`,
    span: directiveSpan(documentId),
  };
}
