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
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, isAbsolute, join, parse, relative, resolve as resolvePath, sep } from "node:path";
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
  BASE_FAMILY_ALGORITHM,
  RENOWN_SUPPORTED_GRAMMAR_VERSIONS,
  baseAsciiV1,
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
  type DefinitionLens,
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
  readonly exactForm?: RagName;
  readonly baseFamily?: string;
  readonly familyPath?: string | null;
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

function resolveCardAt(state: ServerState, documents: TextDocuments<TextDocument>, uri: string, position: Position, documentPath?: string): CardSummaryResult | null {
  const document = documents.get(uri);
  if (document === undefined) return null;
  const relativePath = documentPath ?? corpusRelativePath(state.corpusRoot, uri);
  if (relativePath === null) return null;

  const text = document.getText();
  const byteOffset = positionToByteOffset(text, position);
  const occurrence = findOccurrenceAt(text, relativePath, byteOffset);
  if (occurrence === null) return null;

  const baseFamily = baseAsciiV1(occurrence.name);
  const familyPath = `lexemes/${baseFamily}.rn`;
  const hasPhysicalFamily = existsSync(join(state.corpusRoot, familyPath));

  const cardOutcome = state.cards.get(occurrence.name);
  if (cardOutcome === undefined || !cardOutcome.ok) {
    if (!hasPhysicalFamily && baseFamily === (occurrence.name as string)) return null;
    return {
      handle: occurrence.name,
      path: hasPhysicalFamily ? familyPath : "",
      activeVersion: null,
      definitionText: null,
      frozen: false,
      driftKinds: [],
      exactForm: occurrence.name,
      baseFamily,
      familyPath: hasPhysicalFamily ? familyPath : null,
    };
  }
  const card = cardOutcome.card;
  const active = card.frozen ? null : (card.versions.find((version) => version.active) ?? null);
  const driftKinds = [...new Set(card.versions.flatMap((version) => version.drift.map((d) => d.kind)))].sort();

  const summary: CardSummaryResult = {
    handle: occurrence.name,
    path: card.path,
    activeVersion: active?.atom ?? null,
    definitionText: active?.text ?? null,
    frozen: card.frozen,
    driftKinds,
  };
  return hasPhysicalFamily || baseFamily !== (occurrence.name as string)
    ? {
        ...summary,
        exactForm: occurrence.name,
        baseFamily,
        familyPath: hasPhysicalFamily ? familyPath : null,
      }
    : summary;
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

export interface ProjectionSpanMap {
  readonly projectionStartByte: number;
  readonly projectionEndByte: number;
  readonly memberId: string;
  /** Stable v2 identity; `memberId` is the protocol-v2 compatibility alias. */
  readonly sequenceId?: string;
  /** Immutable Git blob rendered in the projection. */
  readonly pinnedBlob?: string;
  /** Corpus-relative visible loose-head path, or null for a detached sequence. */
  readonly currentPath?: string | null;
  readonly memberPath: string;
  readonly memberStartByte: number;
  readonly memberEndByte: number;
}

export interface VirtualProjectionInitialization {
  readonly uri: string;
  readonly corpusRoot: string;
  readonly logicalPath: string;
  /** Exact virtual document bytes at registration time. */
  readonly text?: string;
  readonly spans: readonly ProjectionSpanMap[];
}

export interface RenownInitializationOptionsV2 {
  readonly protocolVersion: 2;
  readonly workspaceRoots?: readonly string[];
  readonly configuredRoot?: string | null;
  readonly projections?: readonly VirtualProjectionInitialization[];
}

interface DocumentContext {
  readonly corpusRoot: string;
  readonly path: string;
  readonly projection: VirtualProjectionInitialization | null;
}

function filePathOfUri(uri: string): string | null {
  try {
    return fileURLToPath(uri);
  } catch {
    return null;
  }
}

function canonicalPath(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return resolvePath(path);
  }
}

/** Public for protocol tests: nearest-registry lookup with optional override. */
export function resolveDocumentCorpus(documentPath: string, configuredRoot: string | null = null): string | null {
  if (configuredRoot !== null) return existsSync(join(configuredRoot, "renown-registry.json")) ? canonicalPath(configuredRoot) : null;
  let cursor: string;
  try {
    cursor = statSync(documentPath).isDirectory() ? canonicalPath(documentPath) : canonicalPath(dirname(documentPath));
  } catch {
    cursor = canonicalPath(dirname(documentPath));
  }
  const root = parse(cursor).root;
  for (;;) {
    if (existsSync(join(cursor, "renown-registry.json"))) return cursor;
    if (cursor === root) return null;
    cursor = dirname(cursor);
  }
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

    let corpusRoot = process.cwd();
    let configuredRoot: string | null = null;
    let initializationV2 = false;
    const states = new Map<string, ServerState | null>();
    const projections = new Map<string, VirtualProjectionInitialization>();
    const lenses = new Map<string, DefinitionLens>();
    let dynamicWatchRegistration = false;
    let clientInfo: { readonly name?: string; readonly version?: string } | null = null;

    const reloadRoot = (root: string): void => {
      try {
        states.set(root, createServerState(root, env));
      } catch {
        states.set(root, null);
      }
    };

    const stateForRoot = (root: string): ServerState | null => {
      if (!states.has(root)) reloadRoot(root);
      return states.get(root) ?? null;
    };

    const documentContextFor = (uri: string): DocumentContext | null => {
      const projection = projections.get(uri);
      if (projection !== undefined) {
        return { corpusRoot: projection.corpusRoot, path: projection.logicalPath, projection };
      }
      const filePath = filePathOfUri(uri);
      if (filePath === null) return null;
      const root = initializationV2 ? resolveDocumentCorpus(filePath, configuredRoot) : corpusRoot;
      if (root === null) return null;
      const path = corpusRelativePath(root, uri);
      return path === null ? null : { corpusRoot: root, path, projection: null };
    };

    const featureDocumentFor = (uri: string): { readonly doc: FeatureDocument; readonly state: ServerState; readonly context: DocumentContext } | null => {
      const document = documents.get(uri);
      if (document === undefined) return null;
      const context = documentContextFor(uri);
      if (context === null) return null;
      const state = stateForRoot(context.corpusRoot);
      if (state === null) return null;
      return { doc: { uri, path: context.path, text: document.getText() }, state, context };
    };

    const publishDiagnosticsFor = (uri: string): void => {
      const resolved = featureDocumentFor(uri);
      if (resolved === null) return;
      void connection.sendDiagnostics({ uri, diagnostics: documentDiagnostics(resolved.state, resolved.doc) as never });
    };

    connection.onInitialize((params: InitializeParams): InitializeResult => {
      corpusRoot = resolveCorpusRoot(params);
      const rawOptions = params.initializationOptions as Partial<RenownInitializationOptionsV2> | undefined;
      initializationV2 = rawOptions?.protocolVersion === 2;
      if (initializationV2) {
        const configuredUri = rawOptions?.configuredRoot;
        configuredRoot = typeof configuredUri === "string" ? filePathOfUri(configuredUri) : null;
        for (const projection of rawOptions?.projections ?? []) {
          if (
            typeof projection.uri === "string" &&
            typeof projection.corpusRoot === "string" &&
            typeof projection.logicalPath === "string" &&
            Array.isArray(projection.spans)
          ) projections.set(projection.uri, projection);
        }
      }
      dynamicWatchRegistration = params.capabilities.workspace?.didChangeWatchedFiles?.dynamicRegistration === true;
      clientInfo = params.clientInfo ?? null;
      reloadRoot(configuredRoot ?? corpusRoot);
      return {
        capabilities: {
          textDocumentSync: TextDocumentSyncKind.Incremental,
          completionProvider: {},
          hoverProvider: true,
          definitionProvider: true,
          inlayHintProvider: true,
          codeActionProvider: true,
          executeCommandProvider: { commands: ["renown.recordReceipt"] },
          experimental: {
            renown: {
              schema: "renown-capabilities/1",
              grammarVersions: RENOWN_SUPPORTED_GRAMMAR_VERSIONS,
              familyAlgorithm: BASE_FAMILY_ALGORITHM,
              familyQuery: true,
            },
          },
        },
        serverInfo: { name: "renown-lsp", version: "1.1.0" },
      };
    });

    connection.onInitialized(() => {
      if (!dynamicWatchRegistration) return;
      void connection.client.register(DidChangeWatchedFilesNotification.type, {
        watchers: WATCHED_GLOBS.map((globPattern) => ({ globPattern })),
      });
    });

    connection.onDidChangeWatchedFiles(() => {
      for (const root of states.keys()) reloadRoot(root);
    });
    documents.onDidSave((event) => {
      const context = documentContextFor(event.document.uri);
      if (context !== null) reloadRoot(context.corpusRoot);
    });
    documents.onDidChangeContent((change) => publishDiagnosticsFor(change.document.uri));

    connection.onRequest("renown/audit", async (params: { readonly uri?: string } | undefined): Promise<unknown> => {
      const requestedRoot = params?.uri === undefined ? corpusRoot : (documentContextFor(params.uri)?.corpusRoot ?? corpusRoot);
      try {
        const result = await runRouter(["entities", "audit", "--root", requestedRoot, "--json"], env);
        try {
          return JSON.parse(result.stdout);
        } catch {
          return auditFailure(result.stderr.length > 0 ? result.stderr : `router exited ${String(result.exitCode)} with non-JSON stdout`);
        }
      } catch (cause) {
        return auditFailure(cause instanceof Error ? cause.message : String(cause));
      }
    });

    connection.onNotification("renown/reload", (params: { readonly corpusRoot?: string }) => {
      const root = typeof params?.corpusRoot === "string" ? params.corpusRoot : corpusRoot;
      reloadRoot(root);
      for (const document of documents.all()) {
        if (documentContextFor(document.uri)?.corpusRoot === root) publishDiagnosticsFor(document.uri);
      }
    });

    connection.onNotification("renown/setLens", (params: { readonly uri?: string; readonly lens?: DefinitionLens }) => {
      if (typeof params?.uri !== "string" || params.lens === undefined) return;
      lenses.set(params.uri, params.lens);
    });

    connection.onNotification("renown/registerProjection", (projection: VirtualProjectionInitialization) => {
      if (typeof projection?.uri !== "string" || typeof projection.corpusRoot !== "string") return;
      projections.set(projection.uri, projection);
      reloadRoot(projection.corpusRoot);
    });

    connection.onRequest("renown/card", (params: { readonly uri: string; readonly position: Position }): CardSummaryResult | null => {
      const resolved = featureDocumentFor(params.uri);
      if (resolved === null) return null;
      return resolveCardAt(resolved.state, documents, params.uri, params.position, resolved.context.path);
    });

    connection.onCompletion((params) => {
      const resolved = featureDocumentFor(params.textDocument.uri);
      if (resolved === null) return [];
      return completionsAt(resolved.state, resolved.doc, params.position) as never;
    });

    connection.onHover((params) => {
      const resolved = featureDocumentFor(params.textDocument.uri);
      if (resolved === null) return null;
      return hoverAt(resolved.state, resolved.doc, params.position, lenses.get(params.textDocument.uri)) as never;
    });

    connection.onDefinition((params) => {
      const resolved = featureDocumentFor(params.textDocument.uri);
      if (resolved === null) return null;
      return definitionAt(resolved.state, resolved.doc, params.position, lenses.get(params.textDocument.uri)) as never;
    });

    connection.languages.inlayHint.on((params) => {
      const resolved = featureDocumentFor(params.textDocument.uri);
      if (resolved === null) return [];
      return inlayHints(resolved.state, resolved.doc) as never;
    });

    connection.onCodeAction((params) => {
      const resolved = featureDocumentFor(params.textDocument.uri);
      if (resolved === null) return [];
      return codeActionsAt(resolved.state, resolved.doc, params.context.diagnostics as never) as never;
    });

    connection.onExecuteCommand(async (params) => {
      if (params.command !== "renown.recordReceipt") return null;
      const args = params.arguments?.[0] as RecordReceiptArgs | undefined;
      if (args === undefined) return null;

      const receiptContext = documentContextFor(args.uri);
      const receiptRoot = receiptContext?.corpusRoot ?? corpusRoot;

      let document = receiptContext?.path ?? null;
      const span =
        receiptContext === null
          ? null
          :
        (() => {
          const text = documents.get(args.uri)?.getText() ?? "";
          const startByte = positionToByteOffset(text, args.range.start);
          const projection = receiptContext.projection;
          if (projection === null) return { startByte, endByte: startByte + Buffer.byteLength(args.handle, "utf8") };
          const mapped = projection.spans.find((entry) => startByte >= entry.projectionStartByte && startByte < entry.projectionEndByte);
          if (mapped === undefined) return null;
          document = mapped.memberPath;
          const memberStart = mapped.memberStartByte + (startByte - mapped.projectionStartByte);
          return { startByte: memberStart, endByte: memberStart + Buffer.byteLength(args.handle, "utf8") };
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
      appendReceipt(receiptRoot, record);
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
