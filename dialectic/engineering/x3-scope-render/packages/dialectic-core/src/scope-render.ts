import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

const TOKEN = /^[A-Za-z][A-Za-z0-9-]*$/u;
const DEFAULT_CORE_IMPORT = "../../../packages/harkness-core/src/index.js";
const SHARED_SCOPE_IMPORT = "../../../scopes/dialectic/_shared.js";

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
  const checkedRole = checkedToken("role", role);
  const checkedRun = checkedToken("run", run);
  const prefix = `dialectic/${checkedRole}/${checkedRun}`;
  return `import { role as defineRole } from ${JSON.stringify(SHARED_SCOPE_IMPORT)};
import type { ScopeTemplate } from ${JSON.stringify(coreImport)};

const generatedScope: ScopeTemplate = defineRole(
  ${JSON.stringify(`dialectic-${checkedRole}-run`)},
  ${JSON.stringify(`Generated per-run scope for ${prefix}; compose the shared standing grants.`)},
  [${JSON.stringify(prefix)}],
);

export default generatedScope;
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

function isErrno(error: unknown, code: string): boolean {
  return typeof error === "object" && error !== null && "code" in error && (error as { code?: unknown }).code === code;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function canonicalWritePath(target: string): string {
  const missing: string[] = [];
  let candidate = target;
  while (true) {
    try {
      return join(realpathSync(candidate), ...missing);
    } catch (error) {
      if (!isErrno(error, "ENOENT")) throw new ScopeRenderError(`module path cannot be resolved: ${errorMessage(error)}`);
      try {
        if (lstatSync(candidate).isSymbolicLink()) {
          throw new ScopeRenderError(`module path contains a dangling symlink: '${candidate}'`);
        }
      } catch (lstatError) {
        if (lstatError instanceof ScopeRenderError) throw lstatError;
        if (!isErrno(lstatError, "ENOENT")) {
          throw new ScopeRenderError(`module path cannot be inspected: ${errorMessage(lstatError)}`);
        }
      }
      const parent = dirname(candidate);
      if (parent === candidate) throw new ScopeRenderError(`module path has no existing ancestor: '${target}'`);
      missing.unshift(basename(candidate));
      candidate = parent;
    }
  }
}

function isWithin(root: string, target: string): boolean {
  const distance = relative(root, target);
  return distance === "" || (distance !== ".." && !distance.startsWith(`..${sep}`) && !isAbsolute(distance));
}

export function runScopeRender(options: ScopeRenderOptions): ScopeRenderResult {
  const checkedRole = checkedToken("role", options.role);
  const checkedRun = checkedToken("run", options.run);
  const requestedWorkspace = resolve(options.workspace);
  let workspace: string;
  try {
    workspace = realpathSync(requestedWorkspace);
  } catch (error) {
    throw new ScopeRenderError(`workspace is not accessible: ${errorMessage(error)}`);
  }
  let workspaceIsDirectory = false;
  try {
    workspaceIsDirectory = statSync(workspace).isDirectory();
  } catch (error) {
    throw new ScopeRenderError(`workspace is not accessible: ${errorMessage(error)}`);
  }
  if (!workspaceIsDirectory) throw new ScopeRenderError(`workspace is not a directory: '${workspace}'`);

  const relativeModule = moduleRelativePath(checkedRole, checkedRun);
  const requestedModulePath = join(workspace, relativeModule);
  const modulePath = canonicalWritePath(requestedModulePath);
  if (!isWithin(workspace, modulePath)) {
    throw new ScopeRenderError(`generated scope module escapes workspace: '${modulePath}'`);
  }
  const coreEntry = join(workspace, "packages/harkness-core/src/index.js");
  const source = renderScopeModule(checkedRole, checkedRun, importSpecifier(dirname(modulePath), coreEntry));
  const harkCli = join(workspace, "packages/harkness-run/src/cli.ts");
  if (!existsSync(harkCli)) throw new ScopeRenderError(`hark CLI is missing from workspace: '${harkCli}'`);
  mkdirSync(dirname(modulePath), { recursive: true });
  writeFileSync(modulePath, source, "utf8");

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
