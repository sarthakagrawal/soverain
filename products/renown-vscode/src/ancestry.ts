/**
 * `src/ancestry.ts` — the ancestor stack a definition-edit commit carries
 * (design_questions/20260818_rn-authoring-sugar-and-resolution-panel.md,
 * "The ancestor stack").
 *
 * "The enclosing sequences from the edited rag outward, then the document,
 * then each containing directory, up to the folder holding
 * renown-registry.json." Obtained entirely from what `parseDocument`
 * already exposes -- the parent chain in `graph.sequences`, walked from the
 * rag's occurrence outward until a virtual (document) node, plus the
 * ORIGINAL SOURCE TEXT sliced at each ancestor's own span. Slicing the
 * source rather than re-serializing a sequence's structured fields means
 * every ancestor's text in the commit message is byte-identical to what
 * the author actually wrote -- no re-derivation, no risk of getting the
 * grammar wrong a second time.
 */
import { dirname, relative, sep } from "node:path";
import type { RagId, RenownGraph, SequenceId } from "../../../packages/renown-core/src/index.ts";

export interface AncestorStack {
  /** The sequence the rag is directly written in -- the sentence, canonical text as written. */
  readonly sequenceText: string;
  /** Ancestor sequences outward from `sequenceText`, nearest first; empty when the rag's sequence is top-level. */
  readonly enclosing: readonly string[];
  /** Corpus-relative document path, forward-slash separated. */
  readonly document: string;
  /** From the document's containing directory up to the corpus root, deepest first; last entry is always `"<corpus root>"`. */
  readonly directoryPath: readonly string[];
}

function textOfSpan(source: string, span: { readonly startByte: number; readonly endByte: number } | null): string {
  return span === null ? "" : source.slice(span.startByte, span.endByte);
}

function directoryChain(corpusRoot: string, documentAbsPath: string): readonly string[] {
  const relDir = relative(corpusRoot, dirname(documentAbsPath))
    .split(sep)
    .filter((part) => part.length > 0);
  const chain: string[] = [];
  for (let depth = relDir.length; depth > 0; depth--) chain.push(relDir.slice(0, depth).join("/"));
  chain.push("<corpus root>");
  return chain;
}

/**
 * Builds the ancestor stack for `occurrenceId` (a rag occurrence, which is
 * itself a `SequenceId`) as found in `graph`, parsed from `source`.
 * `documentRelPath` is the corpus-relative path of the document the author
 * was looking at when the edit happened -- which, per the design, may be a
 * different document than the one the rag was coined in.
 */
export function buildAncestorStack(
  corpusRoot: string,
  documentAbsPath: string,
  documentRelPath: string,
  graph: RenownGraph,
  occurrenceId: RagId,
  source: string,
): AncestorStack {
  const occurrenceRecord = graph.sequences.get(occurrenceId as unknown as SequenceId);
  const immediateId = occurrenceRecord?.sequence[0] ?? null;
  const immediateRecord = immediateId === null ? undefined : graph.sequences.get(immediateId);

  const sequenceText = immediateRecord === undefined ? "" : textOfSpan(source, immediateRecord.span);

  const enclosing: string[] = [];
  let parentId = immediateRecord?.sequence[0] ?? null;
  while (parentId !== null) {
    const parentRecord = graph.sequences.get(parentId);
    if (parentRecord === undefined || parentRecord.virtualKind !== null) break;
    enclosing.push(textOfSpan(source, parentRecord.span));
    parentId = parentRecord.sequence[0];
  }

  return {
    sequenceText,
    enclosing,
    document: documentRelPath,
    directoryPath: directoryChain(corpusRoot, documentAbsPath),
  };
}

/**
 * `renown: define ^handle` / `renown: redefine ^handle`, the version
 * transition, then the ancestor stack -- verbatim in the shape the design
 * doc's worked example shows.
 */
export function formatCommitMessage(
  handle: string,
  fromLabel: string,
  toVersion: number,
  stack: AncestorStack,
): string {
  const lines = [
    `renown: ${fromLabel === "undefined" ? "define" : "redefine"} ^${handle}`,
    "",
    `${fromLabel} → def-v${toVersion}`,
    "",
    `  sequence:  ${stack.sequenceText}`,
    `  enclosing: ${stack.enclosing.length === 0 ? "(none)" : stack.enclosing.join(" ← ")}`,
    `  document:  ${stack.document}`,
    `  path:      ${stack.directoryPath.join(" → ")}`,
  ];
  return lines.join("\n");
}
