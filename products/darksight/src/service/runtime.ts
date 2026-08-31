import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { relative } from "node:path";
import { pathToFileURL } from "node:url";

import { loadDarksightCatalog, type DarksightCapability } from "../catalog.js";
import { inventoryCorpus, type CorpusSnapshot } from "./corpus.js";
import { creatablePathWithin, existingFileWithin, existingPathWithin, openCorpusRoot } from "./path-policy.js";
import {
  DarksightRequestError,
  optionalString,
  paramsRecord,
  requiredString,
  type JsonRpcRequest,
} from "./protocol.js";
import { loadPublicPackage } from "./public-package.js";
import { DARKSIGHT_SETTING_DEFAULTS, DarksightSettingsStore, type DarksightSettingKey } from "./settings.js";

const catalog = loadDarksightCatalog();
const RENOWN_CORE_PACKAGE = "@soverain/renown-core";
const RENOWN_LSP_PACKAGE = "@soverain/renown-lsp";
const RENOWN_RND_PACKAGE = "@soverain/renown-rnd";

interface FeatureDocument {
  readonly uri: string;
  readonly path: string;
  readonly text: string;
}

interface RndMemberLike {
  readonly sequenceId: string;
  readonly pinnedBlob: string;
  readonly pinnedSource: string;
  readonly currentBlob: string;
  readonly currentPath: string | null;
  readonly looseBlob: string | null;
  readonly looseSource: string | null;
  readonly looseState: string;
}

type RndSnapshotLike =
  | { readonly kind: "legacy"; readonly token: string }
  | { readonly kind: "v2"; readonly token: string; readonly members: readonly RndMemberLike[] };

type OutcomeLike<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly message: string };

interface ProjectionLike {
  readonly text: string;
  readonly readonlyReason?: string | null;
  readonly [key: string]: unknown;
}

interface RndEngineLike {
  openRnd(path: string): OutcomeLike<RndSnapshotLike>;
  project(snapshot: RndSnapshotLike): ProjectionLike;
  planPublish(token: string, text: string, options?: {
    readonly identities?: readonly unknown[];
    readonly divergences?: Readonly<Record<string, "projection" | "loose">>;
  }): OutcomeLike<{ readonly kind: "publish" | "reconcile"; readonly [key: string]: unknown }>;
  publish(plan: { readonly kind: "publish"; readonly [key: string]: unknown }): OutcomeLike<{ readonly snapshot: RndSnapshotLike; readonly [key: string]: unknown }>;
  applyUpdates(token: string, selections: readonly string[]): OutcomeLike<unknown>;
  inspectUpdates(snapshot: Extract<RndSnapshotLike, { readonly kind: "v2" }>): readonly unknown[];
  migrateLegacy(path: string): OutcomeLike<unknown>;
}

interface CoreModule {
  readonly markdownProfile: unknown;
  stripDocument(source: string, options: { readonly documentId: string; readonly profile: unknown }):
    | { readonly ok: true; readonly output: string; readonly lints: readonly unknown[] }
    | { readonly ok: false; readonly diagnostics: readonly unknown[] };
}

interface LspModule {
  createServerState(root: string, env: Readonly<Record<string, string | undefined>>): unknown;
  completionsAt(state: unknown, document: FeatureDocument, position: { readonly line: number; readonly character: number }): unknown;
  hoverAt(state: unknown, document: FeatureDocument, position: { readonly line: number; readonly character: number }): unknown;
  definitionAt(state: unknown, document: FeatureDocument, position: { readonly line: number; readonly character: number }): unknown;
  documentDiagnostics(state: unknown, document: FeatureDocument): readonly unknown[];
  inlayHints(state: unknown, document: FeatureDocument): unknown;
  codeActionsAt(state: unknown, document: FeatureDocument, diagnostics: readonly unknown[]): unknown;
  positionToByteOffset(text: string, position: { readonly line: number; readonly character: number }): number;
  appendReceipt(root: string, record: unknown): void;
  runRouter(args: readonly string[], env: Readonly<Record<string, string | undefined>>): Promise<{ readonly exitCode: number; readonly stdout: string; readonly stderr: string }>;
}

interface RndModule {
  readonly RndEngine: new () => RndEngineLike;
  createRnd(path: string, title: string, sources: readonly string[]): OutcomeLike<unknown>;
  convertRnToRnd(source: string, target: string, title: string): OutcomeLike<unknown>;
  publishLegacyMigration(preview: unknown): OutcomeLike<unknown>;
  recordLooseHead(path: string): OutcomeLike<unknown>;
}

let lspModule: Promise<LspModule> | null = null;
let rndModule: Promise<RndModule> | null = null;
let coreModule: Promise<CoreModule> | null = null;

function loadCore(): Promise<CoreModule> {
  coreModule ??= loadPublicPackage<CoreModule>(RENOWN_CORE_PACKAGE);
  return coreModule;
}

function loadLsp(): Promise<LspModule> {
  lspModule ??= loadPublicPackage<LspModule>(RENOWN_LSP_PACKAGE);
  return lspModule;
}

function loadRnd(): Promise<RndModule> {
  rndModule ??= loadPublicPackage<RndModule>(RENOWN_RND_PACKAGE);
  return rndModule;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function position(value: unknown): { readonly line: number; readonly character: number } {
  if (!isRecord(value) || !Number.isInteger(value.line) || !Number.isInteger(value.character) || Number(value.line) < 0 || Number(value.character) < 0) {
    throw new DarksightRequestError(-32602, "position must contain non-negative integer line and character values");
  }
  return { line: Number(value.line), character: Number(value.character) };
}

function lspRange(value: unknown): { readonly start: { readonly line: number; readonly character: number }; readonly end: { readonly line: number; readonly character: number } } {
  if (!isRecord(value)) throw new DarksightRequestError(-32602, "range must contain start and end positions");
  return { start: position(value.start), end: position(value.end) };
}

function sameJson(left: unknown, right: unknown): boolean {
  if (left === null || right === null || typeof left !== "object" || typeof right !== "object") return left === right;
  if (Array.isArray(left) || Array.isArray(right)) {
    return Array.isArray(left) && Array.isArray(right) && left.length === right.length && left.every((item, index) => sameJson(item, right[index]));
  }
  const leftRecord = left as Record<string, unknown>;
  const rightRecord = right as Record<string, unknown>;
  const leftKeys = Object.keys(leftRecord).sort();
  const rightKeys = Object.keys(rightRecord).sort();
  return leftKeys.length === rightKeys.length && leftKeys.every((key, index) => key === rightKeys[index] && sameJson(leftRecord[key], rightRecord[key]));
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  return `{${Object.entries(value as Record<string, unknown>).sort(([left], [right]) => left.localeCompare(right))
    .map(([key, child]) => `${JSON.stringify(key)}:${canonicalJson(child)}`).join(",")}}`;
}

function evidenceDigest(value: unknown): string {
  return createHash("sha256").update(canonicalJson(value)).digest("hex");
}

function stringArray(value: unknown, key: string): readonly string[] {
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) throw new DarksightRequestError(-32602, `${key} must be an array of strings`);
  return value as readonly string[];
}

function optionalBoolean(value: unknown, key: string, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  if (typeof value !== "boolean") throw new DarksightRequestError(-32602, `${key} must be a boolean`);
  return value;
}

function identityResolutions(value: unknown): readonly {
  readonly ambiguityId: string;
  readonly retainedSequenceId?: string;
  readonly retainedNextIndex?: number;
}[] {
  if (!Array.isArray(value)) throw new DarksightRequestError(-32602, "identities must be an array");
  return value.map((item, index) => {
    if (!isRecord(item) || typeof item.ambiguityId !== "string" || item.ambiguityId.length === 0) {
      throw new DarksightRequestError(-32602, `identities[${String(index)}].ambiguityId must be a non-empty string`);
    }
    if (item.retainedSequenceId !== undefined && (typeof item.retainedSequenceId !== "string" || item.retainedSequenceId.length === 0)) {
      throw new DarksightRequestError(-32602, `identities[${String(index)}].retainedSequenceId must be a non-empty string`);
    }
    if (item.retainedNextIndex !== undefined && (!Number.isInteger(item.retainedNextIndex) || Number(item.retainedNextIndex) < 0)) {
      throw new DarksightRequestError(-32602, `identities[${String(index)}].retainedNextIndex must be a non-negative integer`);
    }
    return {
      ambiguityId: item.ambiguityId,
      ...(item.retainedSequenceId === undefined ? {} : { retainedSequenceId: item.retainedSequenceId }),
      ...(item.retainedNextIndex === undefined ? {} : { retainedNextIndex: Number(item.retainedNextIndex) }),
    };
  });
}

function divergencePreferences(value: unknown): Readonly<Record<string, "projection" | "loose">> {
  if (!isRecord(value)) throw new DarksightRequestError(-32602, "divergences must be an object");
  const preferences: Record<string, "projection" | "loose"> = {};
  for (const [sequenceId, preference] of Object.entries(value)) {
    if (sequenceId.length === 0 || (preference !== "projection" && preference !== "loose")) {
      throw new DarksightRequestError(-32602, "Each divergence must map a non-empty sequence ID to 'projection' or 'loose'");
    }
    preferences[sequenceId] = preference;
  }
  return preferences;
}

function jsonFromRouter(stdout: string): unknown {
  const lines = stdout.split("\n").map((line) => line.trim()).filter(Boolean);
  const last = lines.at(-1);
  if (last === undefined) throw new DarksightRequestError(-32020, "Renown audit returned no result");
  try {
    return JSON.parse(last);
  } catch {
    throw new DarksightRequestError(-32020, "Renown audit returned invalid JSON", { stdout });
  }
}

function publicCapability(capability: DarksightCapability): Record<string, unknown> {
  return {
    ...capability,
    availability: capability.backend === "shared" ? "available" : "awaiting-human-workbench-export",
  };
}

function relativeDocument(root: string, path: string, text?: string): FeatureDocument {
  const absolute = existingFileWithin(root, path);
  return {
    uri: pathToFileURL(absolute).href,
    path: relative(root, absolute).split("\\").join("/"),
    text: text ?? readFileSync(absolute, "utf8"),
  };
}

export class DarksightRuntime {
  #root: string | null = null;
  #corpus: CorpusSnapshot | null = null;
  #state: unknown | null = null;
  #rnd: RndEngineLike | null = null;
  #trusted = true;
  readonly #settings = new DarksightSettingsStore();

  get corpusRoot(): string | null { return this.#root; }

  #requireRoot(): string {
    if (this.#root === null) throw new DarksightRequestError(-32000, "Open a corpus before invoking this capability");
    return this.#root;
  }

  #requireTrusted(): void {
    if (!this.#trusted) throw new DarksightRequestError(-32050, "This operation is disabled in an untrusted workspace");
  }

  async #serverState(): Promise<unknown> {
    const root = this.#requireRoot();
    if (this.#state === null) {
      try {
        const lsp = await loadLsp();
        this.#state = lsp.createServerState(root, process.env);
      } catch (error) {
        throw new DarksightRequestError(-32010, "Could not initialize the Renown language state", {
          reason: error instanceof Error ? error.message : String(error),
        });
      }
    }
    return this.#state;
  }

  async #rndEngine(): Promise<RndEngineLike> {
    if (this.#rnd === null) {
      const module = await loadRnd();
      this.#rnd = new module.RndEngine();
    }
    return this.#rnd;
  }

  async #openRnd(path: string): Promise<{ readonly path: string; readonly absolutePath: string; readonly snapshot: RndSnapshotLike; readonly projection: ProjectionLike }> {
    const root = this.#requireRoot();
    const absolute = existingPathWithin(root, path);
    const engine = await this.#rndEngine();
    const opened = engine.openRnd(absolute);
    if (!opened.ok) throw new DarksightRequestError(-32030, opened.message);
    return { path: relative(root, absolute).split("\\").join("/"), absolutePath: absolute, snapshot: opened.value, projection: engine.project(opened.value) };
  }

  async #refreshCorpus(): Promise<CorpusSnapshot> {
    const corpus = await inventoryCorpus(this.#requireRoot(), this.#trusted);
    this.#corpus = corpus;
    return corpus;
  }

  async execute(request: JsonRpcRequest): Promise<unknown> {
    const params = paramsRecord(request.params ?? {});
    switch (request.method) {
      case "system.hello": {
        const blocked = catalog.capabilities.filter((item) => item.backend !== "shared").length;
        return {
          name: "darksight",
          protocolVersion: 2,
          renownBaseline: catalog.baseline,
          compatibility: blocked === 0 ? "candidate" : "uncertified",
          blockedCapabilities: blocked,
          receipt: process.env.DARKSIGHT_PARITY_RECEIPT ?? null,
        };
      }
      case "capabilities.list":
        return { baseline: catalog.baseline, capabilities: catalog.capabilities.map(publicCapability) };
      case "workspace.open": {
        const trusted = optionalBoolean(params.trusted, "trusted", true);
        const allowedRoots = trusted
          ? undefined
          : params.allowedRoots === undefined ? [] : stringArray(params.allowedRoots, "allowedRoots");
        const root = openCorpusRoot(
          requiredString(params, "path"),
          allowedRoots === undefined ? {} : { allowedRoots },
        );
        const corpus = await inventoryCorpus(root, trusted);
        if (params.remember === true && trusted) this.#settings.set("renown.corpusRoot", root);
        this.#root = root;
        this.#trusted = trusted;
        this.#corpus = corpus;
        this.#state = null;
        this.#rnd = null;
        return { corpus };
      }
      case "workspace.refresh":
        return { corpus: await this.#refreshCorpus() };
      case "runtime.restart":
        this.#state = null;
        this.#rnd = null;
        return { restarted: true };
      case "document.open": {
        const root = this.#requireRoot();
        const path = existingFileWithin(root, requiredString(params, "path"));
        const text = readFileSync(path, "utf8");
        const relativePath = relative(root, path).split("\\").join("/");
        // Authoring is gated per document kind, not globally. Only `.rn` waits
        // on the workbench ceremony; markdown carries no Renown semantics.
        const document = this.#corpus?.documents.find((entry) => entry.path === relativePath);
        const authorable = document !== undefined && document.kind !== "rn" && this.#trusted;
        return {
          path: relativePath,
          text,
          versionToken: createHash("sha256").update(text).digest("hex"),
          writable: authorable,
          authoring: authorable ? "native" : "workbench-required",
        };
      }
      case "document.save": {
        this.#requireTrusted();
        const root = this.#requireRoot();
        const requested = requiredString(params, "path");
        const path = existingFileWithin(root, requested);
        const relativePath = relative(root, path).split("\\").join("/");
        const document = this.#corpus?.documents.find((entry) => entry.path === relativePath);
        if (document === undefined || document.kind === "rn") {
          throw new DarksightRequestError(-32040, ".rn authoring requires the human-ratified @soverain/renown-workbench save operation", {
            path: requested,
            operation: "workbench.documentSave",
          });
        }
        const current = readFileSync(path, "utf8");
        const expected = optionalString(params, "versionToken");
        const currentToken = createHash("sha256").update(current).digest("hex");
        if (expected !== undefined && expected !== currentToken) {
          throw new DarksightRequestError(-32041, "the document changed on disk since it was opened", {
            path: relativePath,
            versionToken: currentToken,
          });
        }
        const text = requiredString(params, "text");
        writeFileSync(path, text);
        const corpus = await this.#refreshCorpus();
        return {
          saved: true,
          path: relativePath,
          versionToken: createHash("sha256").update(text).digest("hex"),
          corpus,
        };
      }
      case "lsp.acceptCompletion": {
        const root = this.#requireRoot();
        const doc = relativeDocument(root, requiredString(params, "path"), requiredString(params, "text"));
        const suppliedItem = params.item;
        if (!isRecord(suppliedItem) || typeof suppliedItem.label !== "string" || !isRecord(suppliedItem.textEdit)) {
          throw new DarksightRequestError(-32602, "item must be a completion returned for this document");
        }
        const suppliedRange = lspRange(suppliedItem.textEdit.range);
        if (typeof suppliedItem.textEdit.newText !== "string") throw new DarksightRequestError(-32602, "completion textEdit.newText must be a string");
        const lsp = await loadLsp();
        const state = await this.#serverState();
        const candidates = lsp.completionsAt(state, doc, suppliedRange.start);
        if (!Array.isArray(candidates)) throw new DarksightRequestError(-32010, "Renown returned an invalid completion set");
        const expected = candidates.find((candidate) => isRecord(candidate)
          && candidate.label === suppliedItem.label
          && sameJson(candidate.textEdit, suppliedItem.textEdit));
        if (!isRecord(expected)) throw new DarksightRequestError(-32602, "Completion is stale or was not issued for this document");
        if (!isRecord(expected.command) || expected.command.command !== "renown.recordReceipt") return { recorded: false, reason: "completion-has-no-definition" };
        if (this.#settings.get("renown.receipts.enabled") === false) return { recorded: false, reason: "receipts-disabled" };
        this.#requireTrusted();
        const argument = Array.isArray(expected.command.arguments) ? expected.command.arguments[0] : undefined;
        if (!isRecord(argument)) throw new DarksightRequestError(-32010, "Renown completion omitted its receipt evidence");
        const range = lspRange(argument.range);
        const handle = requiredString(argument, "handle");
        const startByte = lsp.positionToByteOffset(doc.text, range.start);
        lsp.appendReceipt(root, {
          schema: "renown-receipt/1",
          servedAt: new Date().toISOString(),
          channel: "lsp",
          writer: "darksight-service/0.6.0",
          handle,
          defVersion: requiredString(argument, "defVersion"),
          contextSha256: requiredString(argument, "contextSha256"),
          document: doc.path,
          span: { startByte, endByte: startByte + Buffer.byteLength(handle, "utf8") },
        });
        return { recorded: true };
      }
      case "lsp.completions":
      case "lsp.hover":
      case "lsp.definition":
      case "lsp.diagnostics":
      case "lsp.inlayHints":
      case "lsp.codeActions": {
        const root = this.#requireRoot();
        const doc = relativeDocument(root, requiredString(params, "path"), optionalString(params, "text"));
        const lsp = await loadLsp();
        const state = await this.#serverState();
        if (request.method === "lsp.completions") return lsp.completionsAt(state, doc, position(params.position));
        if (request.method === "lsp.hover") return lsp.hoverAt(state, doc, position(params.position));
        if (request.method === "lsp.definition") return lsp.definitionAt(state, doc, position(params.position));
        if (request.method === "lsp.diagnostics") return lsp.documentDiagnostics(state, doc);
        if (request.method === "lsp.inlayHints") return lsp.inlayHints(state, doc);
        const diagnostics = params.diagnostics === undefined ? lsp.documentDiagnostics(state, doc) : params.diagnostics as readonly unknown[];
        return lsp.codeActionsAt(state, doc, diagnostics);
      }
      case "audit.run": {
        const root = this.#requireRoot();
        const lsp = await loadLsp();
        const result = await lsp.runRouter(["entities", "audit", "--root", root, "--json"], { ...process.env, BUN_BE_BUN: "1" });
        if (result.exitCode !== 0 && result.stdout.trim().length === 0) {
          throw new DarksightRequestError(-32020, "Renown audit failed", { exitCode: result.exitCode, stderr: result.stderr });
        }
        return jsonFromRouter(result.stdout);
      }
      case "rnd.list":
        return (this.#corpus ?? await this.#refreshCorpus()).documents.filter((document) => document.kind !== "rn");
      case "rnd.open": {
        const opened = await this.#openRnd(requiredString(params, "path"));
        return { path: opened.path, snapshot: opened.snapshot, projection: opened.projection };
      }
      case "rnd.preview": {
        const opened = await this.#openRnd(requiredString(params, "path"));
        const core = await loadCore();
        const compiled = core.stripDocument(opened.projection.text, { documentId: `${opened.path}.rn`, profile: core.markdownProfile });
        if (!compiled.ok) throw new DarksightRequestError(-32031, "The .rnd projection does not compile to Markdown", { diagnostics: compiled.diagnostics });
        return { path: opened.path, snapshotToken: opened.snapshot.token, markdown: compiled.output, lints: compiled.lints };
      }
      case "rnd.inspectUpdates": {
        const opened = await this.#openRnd(requiredString(params, "path"));
        if (opened.snapshot.kind !== "v2") return { path: opened.path, legacy: true, updates: [] };
        const engine = await this.#rndEngine();
        return { path: opened.path, legacy: false, updates: engine.inspectUpdates(opened.snapshot) };
      }
      case "rnd.save": {
        this.#requireTrusted();
        const engine = await this.#rndEngine();
        const planned = engine.planPublish(
          requiredString(params, "snapshotToken"),
          requiredString(params, "text"),
          {
            ...(params.identities === undefined ? {} : { identities: identityResolutions(params.identities) }),
            ...(params.divergences === undefined ? {} : { divergences: divergencePreferences(params.divergences) }),
          },
        );
        if (!planned.ok) throw new DarksightRequestError(-32030, planned.message);
        if (planned.value.kind === "reconcile") return { saved: false, reconciliation: planned.value };
        const published = engine.publish(planned.value as { readonly kind: "publish"; readonly [key: string]: unknown });
        if (!published.ok) throw new DarksightRequestError(-32030, published.message);
        const corpus = await this.#refreshCorpus();
        return {
          saved: true,
          result: published.value,
          snapshot: published.value.snapshot,
          projection: engine.project(published.value.snapshot),
          corpus,
        };
      }
      case "rnd.create": {
        this.#requireTrusted();
        const root = this.#requireRoot();
        const target = creatablePathWithin(root, requiredString(params, "path"));
        const rnd = await loadRnd();
        const outcome = rnd.createRnd(target, requiredString(params, "title"), stringArray(params.sources, "sources"));
        if (!outcome.ok) throw new DarksightRequestError(-32030, outcome.message);
        return { value: outcome.value, corpus: await this.#refreshCorpus() };
      }
      case "rnd.adopt": {
        this.#requireTrusted();
        const root = this.#requireRoot();
        const target = creatablePathWithin(root, requiredString(params, "path"));
        const files = stringArray(params.files, "files").map((item) => existingFileWithin(root, item));
        const rnd = await loadRnd();
        const outcome = rnd.createRnd(target, requiredString(params, "title"), files.map((item) => readFileSync(item, "utf8")));
        if (!outcome.ok) throw new DarksightRequestError(-32030, outcome.message);
        return { value: outcome.value, corpus: await this.#refreshCorpus() };
      }
      case "rnd.convert": {
        this.#requireTrusted();
        const root = this.#requireRoot();
        const source = existingFileWithin(root, requiredString(params, "sourcePath"));
        const target = creatablePathWithin(root, requiredString(params, "targetPath"));
        const rnd = await loadRnd();
        const outcome = rnd.convertRnToRnd(source, target, requiredString(params, "title"));
        if (!outcome.ok) throw new DarksightRequestError(-32030, outcome.message);
        return { value: outcome.value, corpus: await this.#refreshCorpus() };
      }
      case "rnd.recordRevision": {
        this.#requireTrusted();
        const root = this.#requireRoot();
        const rnd = await loadRnd();
        const outcome = rnd.recordLooseHead(existingFileWithin(root, requiredString(params, "path")));
        if (!outcome.ok) throw new DarksightRequestError(-32030, outcome.message);
        return outcome.value;
      }
      case "rnd.applyUpdates": {
        this.#requireTrusted();
        const opened = await this.#openRnd(requiredString(params, "path"));
        if (opened.snapshot.kind !== "v2") throw new DarksightRequestError(-32030, "Legacy documents must be migrated before updates can be applied");
        const engine = await this.#rndEngine();
        const outcome = engine.applyUpdates(opened.snapshot.token, stringArray(params.sequenceIds, "sequenceIds"));
        if (!outcome.ok) throw new DarksightRequestError(-32030, outcome.message);
        return { value: outcome.value, corpus: await this.#refreshCorpus() };
      }
      case "rnd.compare": {
        const opened = await this.#openRnd(requiredString(params, "path"));
        if (opened.snapshot.kind !== "v2") throw new DarksightRequestError(-32030, "Legacy documents do not have v2 sequence revisions");
        const sequenceId = requiredString(params, "sequenceId");
        const member = opened.snapshot.members.find((item) => item.sequenceId === sequenceId);
        if (member === undefined) throw new DarksightRequestError(-32602, "Unknown sequenceId", { sequenceId });
        return {
          sequenceId,
          pinnedBlob: member.pinnedBlob,
          currentBlob: member.looseBlob,
          currentPath: member.currentPath,
          pinnedSource: member.pinnedSource,
          currentSource: member.looseSource,
          state: member.looseState,
        };
      }
      case "rnd.migrate": {
        const opened = await this.#openRnd(requiredString(params, "path"));
        if (opened.snapshot.kind !== "legacy") return { migrated: false, reason: "already-v2", snapshot: opened.snapshot };
        const engine = await this.#rndEngine();
        const preview = engine.migrateLegacy(opened.absolutePath);
        if (!preview.ok) throw new DarksightRequestError(-32030, preview.message);
        const previewToken = evidenceDigest(preview.value);
        if (params.apply !== true) return { migrated: false, preview: preview.value, previewToken };
        this.#requireTrusted();
        if (requiredString(params, "previewToken") !== previewToken) {
          throw new DarksightRequestError(-32041, "The legacy migration changed after review. Preview it again before applying.");
        }
        const rnd = await loadRnd();
        const published = rnd.publishLegacyMigration(preview.value);
        if (!published.ok) throw new DarksightRequestError(-32030, published.message);
        return { migrated: true, snapshot: published.value, corpus: await this.#refreshCorpus() };
      }
      case "settings.get":
        return { settings: this.#settings.all() };
      case "settings.updateMany": {
        if (!isRecord(params.values)) throw new DarksightRequestError(-32602, "values must be a settings object");
        for (const key of Object.keys(params.values)) {
          if (!(key in DARKSIGHT_SETTING_DEFAULTS)) throw new DarksightRequestError(-32602, "Unknown Renown setting", { key });
        }
        return { settings: this.#settings.update(params.values) };
      }
      case "settings.update": {
        const key = requiredString(params, "key");
        if (!(key in DARKSIGHT_SETTING_DEFAULTS)) {
          const protectedSetting = catalog.capabilities.some((item) => item.kind === "setting" && item.id === key);
          throw new DarksightRequestError(protectedSetting ? -32040 : -32602, protectedSetting
            ? "Setting awaits the human-ratified @soverain/renown-workbench export"
            : "Unknown Renown setting", { key });
        }
        const value = this.#settings.set(key as DarksightSettingKey, params.value);
        return { key, value, settings: this.#settings.all() };
      }
      case "capability.execute": {
        const capabilityId = requiredString(params, "capabilityId");
        const capability = catalog.capabilities.find((item) => item.id === capabilityId);
        if (capability === undefined) throw new DarksightRequestError(-32601, "Unknown capability", { capabilityId });
        if (capability.backend !== "shared") {
          throw new DarksightRequestError(-32040, "Capability awaits the human-ratified @soverain/renown-workbench export", {
            capabilityId,
            operation: capability.operation,
          });
        }
        return await this.execute({ ...request, method: capability.operation, params: params.input ?? {} });
      }
      default:
        throw new DarksightRequestError(-32601, "Method not found", { method: request.method });
    }
  }
}
