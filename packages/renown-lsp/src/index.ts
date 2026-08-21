/**
 * `@soverain/renown-lsp` — the public entry point `[ADR-0010]`.
 *
 * Contract: specs/contracts/r3-interfaces.rn §1.3.6: re-exports `runCli`,
 * `startLspServer`, `createServerState`, `resolveActiveDefinition`,
 * `appendReceipt`, `parseReceiptLine`, the conversion helpers, and the
 * public types. `runCli(argv, env)` — `argv[0] === "lsp"`, no further args →
 * `startLspServer(env)`, resolving with its exit code (r1 §2.1.2's launcher
 * law); extra args → one usage line on stderr, exit `2` (§0.2's stdout law:
 * stdio carries protocol lines only).
 */
import {
  RenownLspError,
  byteOffsetToPosition,
  createServerState,
  positionToByteOffset,
  renownDiagnosticToRange,
  routerEntry,
  runRouter,
  resolveDocumentCorpus,
  startLspServer,
  type CardSummaryResult,
  type NearAtomPair,
  type NearAtomsEnvelope,
  type RlCode,
  type RouterResult,
  type ServerState,
  type ProjectionSpanMap,
  type RenownInitializationOptionsV2,
  type VirtualProjectionInitialization,
} from "./server.js";
import {
  codeActionsAt,
  completionsAt,
  definitionAt,
  documentDiagnostics,
  hoverAt,
  inlayHints,
  type CodeAction,
  type Command,
  type CompletionItem,
  type Diagnostic,
  type FeatureDocument,
  type Hover,
  type InlayHint,
  type Location,
  type MarkupContent,
  type RecordReceiptArgs,
  type TextEdit,
  type WorkspaceEdit,
  type DefinitionLens,
} from "./features.js";
import {
  appendReceipt,
  parseReceiptLine,
  resolveActiveDefinition,
  type ReceiptParseOutcome,
  type ReceiptRecord,
  type ReceiptSpan,
  type ResolvedDefinition,
} from "./receipts.js";

export {
  RenownLspError,
  appendReceipt,
  byteOffsetToPosition,
  codeActionsAt,
  completionsAt,
  createServerState,
  definitionAt,
  documentDiagnostics,
  hoverAt,
  inlayHints,
  parseReceiptLine,
  positionToByteOffset,
  renownDiagnosticToRange,
  resolveActiveDefinition,
  routerEntry,
  runRouter,
  resolveDocumentCorpus,
  startLspServer,
  type CardSummaryResult,
  type CodeAction,
  type Command,
  type CompletionItem,
  type Diagnostic,
  type DefinitionLens,
  type FeatureDocument,
  type Hover,
  type InlayHint,
  type Location,
  type MarkupContent,
  type NearAtomPair,
  type NearAtomsEnvelope,
  type ReceiptParseOutcome,
  type ReceiptRecord,
  type ReceiptSpan,
  type RecordReceiptArgs,
  type ResolvedDefinition,
  type RlCode,
  type RouterResult,
  type ServerState,
  type ProjectionSpanMap,
  type RenownInitializationOptionsV2,
  type VirtualProjectionInitialization,
  type TextEdit,
  type WorkspaceEdit,
};

/** §1.3.6: `argv[0] === "lsp"`, no further args → `startLspServer(env)`; extra args → usage, exit 2. */
export async function runCli(argv: readonly string[], env: Readonly<Record<string, string | undefined>>): Promise<number> {
  if (argv.length !== 1 || argv[0] !== "lsp") {
    process.stderr.write("usage: renown-lsp lsp\n");
    return 2;
  }
  return await startLspServer(env);
}

if (import.meta.main) {
  process.exit(await runCli(process.argv.slice(2), process.env));
}
