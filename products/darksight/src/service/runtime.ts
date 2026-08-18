import { readFileSync, readdirSync } from "node:fs";
import { basename, extname, join, relative } from "node:path";
import { pathToFileURL } from "node:url";

import { loadDarksightCatalog, type DarksightCapability } from "../catalog.js";
import { creatablePathWithin, existingFileWithin, existingPathWithin, openCorpusRoot } from "./path-policy.js";
import {
  DarksightRequestError,
  optionalString,
  paramsRecord,
  requiredString,
  type JsonRpcRequest,
} from "./protocol.js";

const catalog = loadDarksightCatalog();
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

interface RndEngineLike {
  openRnd(path: string): OutcomeLike<RndSnapshotLike>;
  project(snapshot: RndSnapshotLike): unknown;
  applyUpdates(token: string, selections: readonly string[]): OutcomeLike<unknown>;
  migrateLegacy(path: string): OutcomeLike<unknown>;
}

interface LspModule {
  createServerState(root: string, env: Readonly<Record<string, string | undefined>>): unknown;
  completionsAt(state: unknown, document: FeatureDocument, position: { readonly line: number; readonly character: number }): unknown;
  hoverAt(state: unknown, document: FeatureDocument, position: { readonly line: number; readonly character: number }): unknown;
  definitionAt(state: unknown, document: FeatureDocument, position: { readonly line: number; readonly character: number }): unknown;
  documentDiagnostics(state: unknown, document: FeatureDocument): readonly unknown[];
  inlayHints(state: unknown, document: FeatureDocument): unknown;
  codeActionsAt(state: unknown, document: FeatureDocument, diagnostics: readonly unknown[]): unknown;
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

function loadLsp(): Promise<LspModule> {
  lspModule ??= import(RENOWN_LSP_PACKAGE).then((value) => value as unknown as LspModule);
  return lspModule;
}

function loadRnd(): Promise<RndModule> {
  rndModule ??= import(RENOWN_RND_PACKAGE).then((value) => value as unknown as RndModule);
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

function stringArray(value: unknown, key: string): readonly string[] {
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) throw new DarksightRequestError(-32602, `${key} must be an array of strings`);
  return value as readonly string[];
}

function optionalBoolean(value: unknown, key: string, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  if (typeof value !== "boolean") throw new DarksightRequestError(-32602, `${key} must be a boolean`);
  return value;
}

function filesystemReason(error: unknown): string | undefined {
  return typeof error === "object" && error !== null && "code" in error && typeof error.code === "string"
    ? error.code
    : undefined;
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

function listRnd(root: string): readonly Record<string, unknown>[] {
  const found: Record<string, unknown>[] = [];
  const visit = (directory: string): void => {
    let entries;
    try {
      entries = readdirSync(directory, { withFileTypes: true });
    } catch (error) {
      throw new DarksightRequestError(-32001, "Corpus directory cannot be read", {
        path: directory,
        ...(filesystemReason(error) === undefined ? {} : { reason: filesystemReason(error) }),
      });
    }
    for (const entry of entries) {
      if (entry.isSymbolicLink() || entry.name === ".git" || entry.name === "node_modules") continue;
      const child = join(directory, entry.name);
      if (entry.isDirectory()) visit(child);
      else if (entry.isFile() && extname(entry.name) === ".rnd") {
        found.push({ path: relative(root, child).split("\\").join("/"), title: basename(entry.name, ".rnd") });
      }
    }
  };
  visit(root);
  return found.sort((a, b) => String(a.path).localeCompare(String(b.path)));
}

export class DarksightRuntime {
  #root: string | null = null;
  #state: unknown | null = null;
  #rnd: RndEngineLike | null = null;
  #trusted = true;
  readonly #settings = new Map<string, unknown>();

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

  async #openRnd(path: string): Promise<{ readonly path: string; readonly snapshot: RndSnapshotLike; readonly projection: unknown }> {
    const root = this.#requireRoot();
    const absolute = existingPathWithin(root, path);
    const engine = await this.#rndEngine();
    const opened = engine.openRnd(absolute);
    if (!opened.ok) throw new DarksightRequestError(-32030, opened.message);
    return { path: absolute, snapshot: opened.value, projection: engine.project(opened.value) };
  }

  async execute(request: JsonRpcRequest): Promise<unknown> {
    const params = paramsRecord(request.params ?? {});
    switch (request.method) {
      case "system.hello": {
        const blocked = catalog.capabilities.filter((item) => item.backend !== "shared").length;
        return {
          name: "darksight",
          protocolVersion: 1,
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
        const reknownNotes = listRnd(root);
        this.#root = root;
        this.#trusted = trusted;
        this.#state = null;
        this.#rnd = null;
        return { corpusRoot: root, reknownNotes };
      }
      case "runtime.restart":
        this.#state = null;
        this.#rnd = null;
        return { restarted: true };
      case "document.open": {
        const root = this.#requireRoot();
        const path = existingFileWithin(root, requiredString(params, "path"));
        return { path: relative(root, path).split("\\").join("/"), text: readFileSync(path, "utf8") };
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
        return listRnd(this.#requireRoot());
      case "rnd.open":
      case "rnd.preview":
        return await this.#openRnd(requiredString(params, "path"));
      case "rnd.create": {
        this.#requireTrusted();
        const root = this.#requireRoot();
        const target = creatablePathWithin(root, requiredString(params, "path"));
        const rnd = await loadRnd();
        const outcome = rnd.createRnd(target, requiredString(params, "title"), stringArray(params.sources, "sources"));
        if (!outcome.ok) throw new DarksightRequestError(-32030, outcome.message);
        return outcome.value;
      }
      case "rnd.adopt": {
        this.#requireTrusted();
        const root = this.#requireRoot();
        const target = creatablePathWithin(root, requiredString(params, "path"));
        const files = stringArray(params.files, "files").map((item) => existingFileWithin(root, item));
        const rnd = await loadRnd();
        const outcome = rnd.createRnd(target, requiredString(params, "title"), files.map((item) => readFileSync(item, "utf8")));
        if (!outcome.ok) throw new DarksightRequestError(-32030, outcome.message);
        return outcome.value;
      }
      case "rnd.convert": {
        this.#requireTrusted();
        const root = this.#requireRoot();
        const source = existingFileWithin(root, requiredString(params, "sourcePath"));
        const target = creatablePathWithin(root, requiredString(params, "targetPath"));
        const rnd = await loadRnd();
        const outcome = rnd.convertRnToRnd(source, target, requiredString(params, "title"));
        if (!outcome.ok) throw new DarksightRequestError(-32030, outcome.message);
        return outcome.value;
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
        return outcome.value;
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
        const preview = engine.migrateLegacy(opened.path);
        if (!preview.ok) throw new DarksightRequestError(-32030, preview.message);
        if (params.apply !== true) return { migrated: false, preview: preview.value };
        this.#requireTrusted();
        const rnd = await loadRnd();
        const published = rnd.publishLegacyMigration(preview.value);
        if (!published.ok) throw new DarksightRequestError(-32030, published.message);
        return { migrated: true, snapshot: published.value };
      }
      case "settings.update": {
        const key = requiredString(params, "key");
        if (!catalog.capabilities.some((item) => item.kind === "setting" && item.id === key)) throw new DarksightRequestError(-32602, "Unknown Renown setting", { key });
        this.#settings.set(key, params.value);
        return { key, value: params.value };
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
