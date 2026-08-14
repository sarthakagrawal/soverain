/**
 * `@soverain/renown-lsp` — stdio lifecycle, corpus state, conversions, and the
 * router subprocess seam (specs/contracts/r3-interfaces.md §1.1, §0.6).
 *
 * The server is the program's resident process: it holds the environment,
 * cards, lock, and near-atoms state, loaded lazily and shared by the sibling
 * feature/receipts modules that land in later tasks. `createServerState` is
 * pure-IO (reads files, no connection) so it is testable without stdio.
 */
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, isAbsolute, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

import {
  DidChangeWatchedFilesNotification,
  StreamMessageReader,
  StreamMessageWriter,
  TextDocumentSyncKind,
  TextDocuments,
  createConnection,
  type Connection,
  type InitializeParams,
  type InitializeResult,
  type Position,
  type Range,
} from "vscode-languageserver/node";
import { TextDocument } from "vscode-languageserver-textdocument";

import {
  markdownProfile,
  occurrenceLexeme,
  parseDocument,
  profileForPath,
  type DocumentId,
  type RagId,
  type RagName,
  type RenownDiagnostic,
  type SourceSpan,
} from "@soverain/renown-core";
import { loadRegistryEnvironment, type RegistryEnvironment } from "@soverain/renown-index";
import { readCard, readLockFile, type CardOutcome, type LockOutcome } from "@soverain/renown-identity";

import {
  codeActionsAt,
  completionsAt,
  definitionAt,
  documentDiagnostics,
  hoverAt,
  inlayHints,
  type FeatureDocument,
  type RecordReceiptArgs,
} from "./features.js";
import { appendReceipt, type ReceiptRecord } from "./receipts.js";

// ─── §4 errors (RL001–RL005) ──────────────────────────────────────────────────

export type RlCode = "RL001" | "RL002" | "RL003" | "RL004" | "RL005";

/** Programmer misuse and unexpected environment failures throw; hostile input returns outcomes (m1 §0 style). */
export class RenownLspError extends Error {
  readonly code: RlCode;

  constructor(code: RlCode, message: string, options?: { readonly cause?: unknown }) {
    super(message, options === undefined ? undefined : { cause: options.cause });
    this.name = "RenownLspError";
    this.code = code;
  }
}

// ─── §1.1.4 identity state ────────────────────────────────────────────────────

export interface NearAtomPair {
  readonly a: string;
  readonly b: string;
  readonly cosineDistance: number;
}

export interface NearAtomsEnvelope {
  readonly schema: "renown-near-atoms/1";
  readonly pairs: readonly NearAtomPair[];
}

export interface ServerState {
  readonly corpusRoot: string;
  readonly environment: RegistryEnvironment;
  readonly cards: ReadonlyMap<RagName, CardOutcome>;
  readonly lock: LockOutcome | null;
  readonly nearAtoms: NearAtomsEnvelope | null;
}

function declaredHandles(environment: RegistryEnvironment): readonly RagName[] {
  return [...new Set<RagName>([...environment.entities.keys(), ...environment.propositions.keys()])].sort();
}

function cardPathFor(handle: RagName, environment: RegistryEnvironment, lock: LockOutcome | null): string {
  const lockCard = lock !== null && lock.ok ? (lock.lock.handles[handle]?.card ?? null) : null;
  if (lockCard !== null) return lockCard;
  const declared = environment.entities.get(handle)?.card ?? environment.propositions.get(handle)?.card ?? null;
  return declared ?? `entities/${handle}.rn`;
}

function readCardForHandle(
  corpusRoot: string,
  handle: RagName,
  environment: RegistryEnvironment,
  lock: LockOutcome | null,
): CardOutcome {
  const cardPath = cardPathFor(handle, environment, lock);
  let source: string;
  try {
    source = readFileSync(join(corpusRoot, cardPath), "utf8");
  } catch {
    return { ok: false, findings: [] };
  }
  return readCard(source, cardPath, handle, environment);
}

function readNearAtoms(corpusRoot: string): NearAtomsEnvelope | null {
  let text: string;
  try {
    text = readFileSync(join(corpusRoot, ".renown", "near-atoms.json"), "utf8");
  } catch {
    return null;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) return null;
  const envelope = parsed as Record<string, unknown>;
  if (envelope["schema"] !== "renown-near-atoms/1") return null;
  const rawPairs = envelope["pairs"];
  if (!Array.isArray(rawPairs)) return null;

  const pairs: NearAtomPair[] = [];
  for (const rawPair of rawPairs) {
    if (typeof rawPair !== "object" || rawPair === null) return null;
    const pair = rawPair as Record<string, unknown>;
    if (typeof pair["a"] !== "string" || typeof pair["b"] !== "string" || typeof pair["cosineDistance"] !== "number") {
      return null;
    }
    pairs.push({ a: pair["a"], b: pair["b"], cosineDistance: pair["cosineDistance"] });
  }
  return { schema: "renown-near-atoms/1", pairs };
}

/** §1.1.8: pure-IO, no connection — the seam the unit suites drive directly. */
export function createServerState(corpusRoot: string, env: Readonly<Record<string, string | undefined>>): ServerState {
  const environmentOutcome = loadRegistryEnvironment(corpusRoot, env);
  if (!environmentOutcome.ok) {
    throw new RenownLspError("RL001", `corpus root unresolvable or unreadable at '${corpusRoot}'`);
  }
  const environment = environmentOutcome.environment;
  const lock = readLockFile(corpusRoot);

  const cards = new Map<RagName, CardOutcome>();
  for (const handle of declaredHandles(environment)) {
    cards.set(handle, readCardForHandle(corpusRoot, handle, environment, lock));
  }

  return { corpusRoot, environment, cards, lock, nearAtoms: readNearAtoms(corpusRoot) };
}

// ─── §1.1.5 position↔byte conversions ─────────────────────────────────────────

/** LSP positions are UTF-16 code units; renown spans are UTF-8 byte offsets. */
export function positionToByteOffset(text: string, position: Position): number {
  const lines = text.split("\n");
  let charIndex = 0;
  for (let line = 0; line < position.line && line < lines.length; line++) {
    charIndex += lines[line]!.length + 1;
  }
  charIndex += position.character;
  return Buffer.byteLength(text.slice(0, charIndex), "utf8");
}

export function byteOffsetToPosition(text: string, byte: number): Position {
  let line = 0;
  let character = 0;
  let consumedBytes = 0;
  for (const codePoint of text) {
    if (consumedBytes >= byte) break;
    consumedBytes += Buffer.byteLength(codePoint, "utf8");
    if (codePoint === "\n") {
      line++;
      character = 0;
    } else {
      character += codePoint.length;
    }
  }
  return { line, character };
}

/** RenownDiagnostic line/col (1-based, m1 envelope) map to 0-based LSP ranges through the byte helpers. */
export function renownDiagnosticToRange(text: string, diag: RenownDiagnostic): Range {
  if (diag.span === null) {
    return { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } };
  }
  return {
    start: byteOffsetToPosition(text, diag.span.startByte),
    end: byteOffsetToPosition(text, diag.span.endByte),
  };
}

// ─── §0.6 the router subprocess seam (this package's only spawn site) ────────

export interface RouterResult {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}

/**
 * The ROOT export resolves to `src/index.ts` under bun, `dist/index.js` under
 * node — both exactly one level below the package dir (§0.6 pin).
 */
export function routerEntry(): string {
  const require = createRequire(import.meta.url);
  const packageDir = dirname(dirname(require.resolve("@soverain/renown-index")));
  return typeof process.versions.bun === "string" ? join(packageDir, "src", "cli.ts") : join(packageDir, "dist", "cli.js");
}

export function runRouter(
  args: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
): Promise<RouterResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [routerEntry(), ...args], {
      stdio: ["ignore", "pipe", "pipe"],
      env,
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString("utf8");
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
    });
    child.once("error", (error) => reject(error));
    child.once("close", (code) => resolve({ exitCode: code ?? 0, stdout, stderr }));
  });
}

// ─── §1.1.7 occurrence detection (shared with the features task) ─────────────

export interface CardSummaryResult {
  readonly handle: RagName;
  readonly path: string;
  readonly activeVersion: string | null;
  readonly definitionText: string | null;
  readonly frozen: boolean;
  readonly driftKinds: readonly string[];
}

function findOccurrenceAt(source: string, path: string, byteOffset: number): { readonly name: RagName; readonly span: SourceSpan } | null {
  const documentId = path as DocumentId;
  const profile = profileForPath(path) ?? markdownProfile;
  const parsed = parseDocument(source, { documentId, profile });
  if (!parsed.ok) return null;

  for (const [id, record] of parsed.graph.sequences) {
    if (!parsed.graph.ragIds.has(id as RagId)) continue;
    const span = record.span;
    if (span === null) continue;
    if (byteOffset < span.startByte || byteOffset >= span.endByte) continue;
    const { name } = occurrenceLexeme(parsed.graph, id as RagId);
    return { name, span };
  }
  return null;
}

function corpusRelativePath(corpusRoot: string, uri: string): string | null {
  let filePath: string;
  try {
    filePath = fileURLToPath(uri);
  } catch {
    return null;
  }
  const rel = relative(corpusRoot, filePath);
  if (rel === "" || rel.startsWith("..") || isAbsolute(rel)) return null;
  return rel.split(sep).join("/");
}

function resolveCardAt(state: ServerState, documents: TextDocuments<TextDocument>, uri: string, position: Position): CardSummaryResult | null {
  const document = documents.get(uri);
  if (document === undefined) return null;
  const relativePath = corpusRelativePath(state.corpusRoot, uri);
  if (relativePath === null) return null;

  const text = document.getText();
  const byteOffset = positionToByteOffset(text, position);
  const occurrence = findOccurrenceAt(text, relativePath, byteOffset);
  if (occurrence === null) return null;

  const cardOutcome = state.cards.get(occurrence.name);
  if (cardOutcome === undefined || !cardOutcome.ok) return null;
  const card = cardOutcome.card;
  const active = card.frozen ? null : (card.versions.find((version) => version.active) ?? null);
  const driftKinds = [...new Set(card.versions.flatMap((version) => version.drift.map((d) => d.kind)))].sort();

  return {
    handle: occurrence.name,
    path: card.path,
    activeVersion: active?.atom ?? null,
    definitionText: active?.text ?? null,
    frozen: card.frozen,
    driftKinds,
  };
}

// ─── §1.1.1–1.1.3 lifecycle ────────────────────────────────────────────────────

const WATCHED_GLOBS: readonly string[] = ["entities/**", "**/renown-registry.json", ".renown/lock.json", ".renown/near-atoms.json"];

function resolveCorpusRoot(params: InitializeParams): string {
  const firstFolder = params.workspaceFolders?.[0];
  if (firstFolder !== undefined && firstFolder !== null) {
    try {
      return fileURLToPath(firstFolder.uri);
    } catch {
      // fall through to rootUri / cwd
    }
  }
  if (params.rootUri !== null && params.rootUri !== undefined) {
    try {
      return fileURLToPath(params.rootUri);
    } catch {
      // fall through to cwd
    }
  }
  return process.cwd();
}

function auditFailure(message: string): unknown {
  return { ok: false, schema: "renown-entities-audit/1", errors: [{ code: "RL002", message }] };
}

/**
 * Creates a `vscode-languageserver` connection over stdio, wires incremental
 * `TextDocuments`, and resolves with the process exit code when the
 * connection closes. EOF on stdin — before or after `initialize` — resolves
 * `0` promptly (§0.2's EOF-exit law): the reader/writer pair is constructed
 * explicitly (rather than letting the library parse `--stdio` off argv) so
 * this module owns the stdin-close outcome outright.
 */
export async function startLspServer(env: Readonly<Record<string, string | undefined>>): Promise<number> {
  return await new Promise<number>((resolve) => {
    let settled = false;
    const finish = (code: number): void => {
      if (settled) return;
      settled = true;
      resolve(code);
    };

    process.stdin.once("end", () => finish(0));
    process.stdin.once("close", () => finish(0));

    const reader = new StreamMessageReader(process.stdin);
    const writer = new StreamMessageWriter(process.stdout);
    const connection: Connection = createConnection(reader, writer);
    const documents = new TextDocuments(TextDocument);

    let state: ServerState | null = null;
    let corpusRoot = process.cwd();
    let dynamicWatchRegistration = false;
    let clientInfo: { readonly name?: string; readonly version?: string } | null = null;

    const reloadState = (): void => {
      try {
        state = createServerState(corpusRoot, env);
      } catch {
        state = null;
      }
    };

    const featureDocumentFor = (uri: string): FeatureDocument | null => {
      const document = documents.get(uri);
      if (document === undefined) return null;
      const path = corpusRelativePath(corpusRoot, uri) ?? uri;
      return { uri, path, text: document.getText() };
    };

    const publishDiagnosticsFor = (uri: string): void => {
      if (state === null) return;
      const doc = featureDocumentFor(uri);
      if (doc === null) return;
      void connection.sendDiagnostics({ uri, diagnostics: documentDiagnostics(state, doc) as never });
    };

    connection.onInitialize((params: InitializeParams): InitializeResult => {
      corpusRoot = resolveCorpusRoot(params);
      dynamicWatchRegistration = params.capabilities.workspace?.didChangeWatchedFiles?.dynamicRegistration === true;
      clientInfo = params.clientInfo ?? null;
      reloadState();
      return {
        capabilities: {
          textDocumentSync: TextDocumentSyncKind.Incremental,
          completionProvider: {},
          hoverProvider: true,
          definitionProvider: true,
          inlayHintProvider: true,
          codeActionProvider: true,
          executeCommandProvider: { commands: ["renown.recordReceipt"] },
        },
      };
    });

    connection.onInitialized(() => {
      if (!dynamicWatchRegistration) return;
      void connection.client.register(DidChangeWatchedFilesNotification.type, {
        watchers: WATCHED_GLOBS.map((globPattern) => ({ globPattern })),
      });
    });

    connection.onDidChangeWatchedFiles(() => reloadState());
    documents.onDidSave(() => reloadState());
    documents.onDidChangeContent((change) => publishDiagnosticsFor(change.document.uri));

    connection.onRequest("renown/audit", async (): Promise<unknown> => {
      try {
        const result = await runRouter(["entities", "audit", "--root", corpusRoot, "--json"], env);
        try {
          return JSON.parse(result.stdout);
        } catch {
          return auditFailure(result.stderr.length > 0 ? result.stderr : `router exited ${String(result.exitCode)} with non-JSON stdout`);
        }
      } catch (cause) {
        return auditFailure(cause instanceof Error ? cause.message : String(cause));
      }
    });

    connection.onRequest("renown/card", (params: { readonly uri: string; readonly position: Position }): CardSummaryResult | null => {
      if (state === null) return null;
      return resolveCardAt(state, documents, params.uri, params.position);
    });

    connection.onCompletion((params) => {
      if (state === null) return [];
      const doc = featureDocumentFor(params.textDocument.uri);
      if (doc === null) return [];
      return completionsAt(state, doc, params.position) as never;
    });

    connection.onHover((params) => {
      if (state === null) return null;
      const doc = featureDocumentFor(params.textDocument.uri);
      if (doc === null) return null;
      return hoverAt(state, doc, params.position) as never;
    });

    connection.onDefinition((params) => {
      if (state === null) return null;
      const doc = featureDocumentFor(params.textDocument.uri);
      if (doc === null) return null;
      return definitionAt(state, doc, params.position) as never;
    });

    connection.languages.inlayHint.on((params) => {
      if (state === null) return [];
      const doc = featureDocumentFor(params.textDocument.uri);
      if (doc === null) return [];
      return inlayHints(state, doc) as never;
    });

    connection.onCodeAction((params) => {
      if (state === null) return [];
      const doc = featureDocumentFor(params.textDocument.uri);
      if (doc === null) return [];
      return codeActionsAt(state, doc, params.context.diagnostics as never) as never;
    });

    connection.onExecuteCommand(async (params) => {
      if (params.command !== "renown.recordReceipt" || state === null) return null;
      const args = params.arguments?.[0] as RecordReceiptArgs | undefined;
      if (args === undefined) return null;

      const document = corpusRelativePath(corpusRoot, args.uri);
      const span =
        document === null
          ? null
          : (() => {
              const text = documents.get(args.uri)?.getText() ?? "";
              const startByte = positionToByteOffset(text, args.range.start);
              return { startByte, endByte: startByte + Buffer.byteLength(args.handle, "utf8") };
            })();

      const record: ReceiptRecord = {
        schema: "renown-receipt/1",
        servedAt: new Date().toISOString(),
        channel: "lsp",
        writer: `lsp:${clientInfo?.name ?? "unknown"}`,
        handle: args.handle,
        defVersion: args.defVersion,
        contextSha256: args.contextSha256,
        document,
        span,
      };
      appendReceipt(corpusRoot, record);
      await connection.sendNotification("renown/receipt", { handle: args.handle, defVersion: args.defVersion, channel: "lsp" });
      return null;
    });

    documents.listen(connection);
    connection.listen();
  });
}

if (import.meta.main) {
  void startLspServer(process.env).then((code) => process.exit(code));
}
