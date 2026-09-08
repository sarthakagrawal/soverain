import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";

const TOKEN = /^[A-Za-z][A-Za-z0-9-]*$/u;
const DEFAULT_CORE_IMPORT = "../../../packages/harkness-core/src/index.js";

export interface GroundCommandResult {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

export interface GroundCommandOptions {
  readonly cwd: string;
  readonly env: Readonly<Record<string, string | undefined>>;
}

export type GroundRunner = (
  command: string,
  args: readonly string[],
  options: GroundCommandOptions,
) => GroundCommandResult;

export type GroundingReceipt = Readonly<Record<string, unknown>>;

export interface ScopeRenderOptions {
  readonly role: string;
  readonly run: string;
  readonly workspace: string;
  readonly principal?: string;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly runner?: GroundRunner;
}

export interface ScopeRenderResult {
  readonly ok: boolean;
  readonly exitCode: 0 | 1;
  readonly modulePath: string;
  readonly moduleRelativePath: string;
  readonly writeSubtree: string;
  readonly source: string;
  readonly record: string;
  readonly grounding: GroundingReceipt;
  readonly command: readonly string[];
  readonly stderr: string;
}

export class ScopeRenderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ScopeRenderError";
  }
}

function checkedToken(name: string, value: string): string {
  if (!TOKEN.test(value)) throw new ScopeRenderError(`${name} must match ${TOKEN.source}: '${value}'`);
  return value;
}

function slash(path: string): string {
  return path.split(sep).join("/");
}

function importSpecifier(fromDirectory: string, target: string): string {
  const value = slash(relative(fromDirectory, target));
  return value.startsWith(".") ? value : `./${value}`;
}

export function writeSubtree(role: string, run: string): string {
  return `dialectic/${checkedToken("role", role)}/${checkedToken("run", run)}/**`;
}

export function moduleRelativePath(role: string, run: string): string {
  return `dialectic/${checkedToken("role", role)}/${checkedToken("run", run)}/scope.ts`;
}

export function renderScopeModule(role: string, run: string, coreImport = DEFAULT_CORE_IMPORT): string {
  const subtree = writeSubtree(role, run);
  return `import { orScope, scope } from ${JSON.stringify(coreImport)};
import type { Rule, ScopeTemplate } from ${JSON.stringify(coreImport)};

const READ_RESOURCES: Rule = { op: "always" };
const WRITE_RESOURCES: Rule = { op: "glob", field: "resource", pattern: ${JSON.stringify(subtree)} };

const readWorkspace: ScopeTemplate = scope({
  noun: "dialectic-read",
  guidance: "Read and list every file in the workspace before the run.",
  operations: ["fs.read", "fs.list"],
  resources: READ_RESOURCES,
});

const writeRun: ScopeTemplate = scope({
  noun: "dialectic-write",
  guidance: ${JSON.stringify(`Create, write and delete under ${subtree}.`)},
  operations: ["fs.write", "fs.create", "fs.delete"],
  resources: WRITE_RESOURCES,
});

export default orScope(readWorkspace, writeRun);
`;
}

function field(receipt: GroundingReceipt, name: string): string {
  const value = receipt[name];
  return typeof value === "string" ? value : "";
}

export function renderBuildRecord(
  role: string,
  run: string,
  workspace: string,
  modulePath: string,
  receipt: GroundingReceipt,
): string {
  const checkedRole = checkedToken("role", role);
  const checkedRun = checkedToken("run", run);
  const subtree = writeSubtree(checkedRole, checkedRun);
  const moduleFile = slash(relative(workspace, modulePath));
  const ok = receipt["ok"] === true;
  return `{<record: build
schema: soverain/dialectic-build@1
role: ${checkedRole}
run: ${checkedRun}
read-set: workspace/**
write-set: ${subtree}
run-set: dialectic scope render ${checkedRole} ${checkedRun} --workspace ${workspace}
scope-module: ${moduleFile}
grounding: ${ok ? "ok" : "denied"}
grounding-digest: ${field(receipt, "policyDigest")}
plan-digest: ${field(receipt, "planDigest")}
workspace-id: ${field(receipt, "workspaceId")}
grounding-revision: ${field(receipt, "groundingRevision")}
enforcement: ${field(receipt, "enforcement")}
^build>}`;
}

function defaultRunner(command: string, args: readonly string[], options: GroundCommandOptions): GroundCommandResult {
  const child = spawnSync(command, [...args], {
    cwd: options.cwd,
    env: { ...options.env },
    encoding: "utf8",
  });
  return {
    status: child.status,
    stdout: String(child.stdout ?? ""),
    stderr: String(child.stderr ?? ""),
  };
}

function receiptFrom(stdout: string): GroundingReceipt {
  const line = stdout
    .split("\n")
    .map((value) => value.trim())
    .filter((value) => value.length > 0)
    .at(-1);
  if (line === undefined) throw new ScopeRenderError("hark ground emitted no JSON receipt");
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch (error) {
    throw new ScopeRenderError(`hark ground emitted invalid JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new ScopeRenderError("hark ground emitted a non-object receipt");
  }
  return value as GroundingReceipt;
}

export function runScopeRender(options: ScopeRenderOptions): ScopeRenderResult {
  const checkedRole = checkedToken("role", options.role);
  const checkedRun = checkedToken("run", options.run);
  const workspace = resolve(options.workspace);
  let workspaceIsDirectory = false;
  try {
    workspaceIsDirectory = statSync(workspace).isDirectory();
  } catch (error) {
    throw new ScopeRenderError(`workspace is not accessible: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!workspaceIsDirectory) throw new ScopeRenderError(`workspace is not a directory: '${workspace}'`);

  const relativeModule = moduleRelativePath(checkedRole, checkedRun);
  const modulePath = join(workspace, relativeModule);
  const coreEntry = join(workspace, "packages/harkness-core/src/index.js");
  const source = renderScopeModule(checkedRole, checkedRun, importSpecifier(dirname(modulePath), coreEntry));
  mkdirSync(dirname(modulePath), { recursive: true });
  writeFileSync(modulePath, source, "utf8");

  const harkCli = join(workspace, "packages/harkness-run/src/cli.ts");
  if (!existsSync(harkCli)) throw new ScopeRenderError(`hark CLI is missing from workspace: '${harkCli}'`);
  const args = [harkCli, "ground", modulePath, "--workspace", workspace];
  if (options.principal !== undefined) args.push("--principal", options.principal);
  args.push("--json");
  const commandOptions: GroundCommandOptions = {
    cwd: workspace,
    env: { ...process.env, ...options.env },
  };
  const runner = options.runner ?? defaultRunner;
  const child = runner(process.execPath, args, commandOptions);
  const grounding = receiptFrom(child.stdout);
  const status = child.status;
  if (status !== 0 && status !== 1) {
    throw new ScopeRenderError(`hark ground exited ${String(status)}: ${child.stderr.trim()}`);
  }
  const ok = grounding["ok"] === true;
  if ((status === 0 && !ok) || (status === 1 && ok)) {
    throw new ScopeRenderError(`hark ground status ${String(status)} disagrees with receipt ok=${String(ok)}`);
  }
  return {
    ok,
    exitCode: ok ? 0 : 1,
    modulePath,
    moduleRelativePath: slash(relativeModule),
    writeSubtree: writeSubtree(checkedRole, checkedRun),
    source,
    record: renderBuildRecord(checkedRole, checkedRun, workspace, modulePath, grounding),
    grounding,
    command: Object.freeze([process.execPath, ...args]),
    stderr: child.stderr,
  };
}
