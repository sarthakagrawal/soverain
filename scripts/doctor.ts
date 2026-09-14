#!/usr/bin/env bun
/**
 * {<`bun run doctor` proves one checkout through named, independently rerunnable
 * steps. It collects diagnostics without stopping at the first failure and
 * closes with one aggregate verdict. ^contract ^invariant ^why>}
 */
import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync, statSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { inspectWinnowSourceAdapter, WINNOW_SETUP_COMMAND } from "../products/winnow/src/adapter-capability.ts";

export interface CommandRequest {
  readonly command: string;
  readonly args: readonly string[];
  readonly cwd: string;
}

export interface CommandResult {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}

type Runner = (request: CommandRequest) => Promise<CommandResult>;

interface DoctorOptions {
  readonly root?: string;
  readonly runner?: Runner;
  readonly now?: () => number;
  readonly write?: (text: string) => void;
  readonly renownConcurrency?: number;
}

interface StepResult {
  readonly name: string;
  readonly status: "PASS" | "FAIL" | "SKIP";
  readonly seconds: number;
  readonly summary: string;
  readonly rerun: string;
}

interface WorkspaceLinkResult {
  readonly expected: readonly string[];
  readonly linked: readonly string[];
  readonly missing: readonly string[];
  readonly extra: readonly string[];
}

const ROOT = resolve(import.meta.dir, "..");
const RENOWN = "packages/renown-index/src/cli.ts";
const DIALECTIC = "packages/dialectic-core/src/cli.ts";
const FLEET = "fleet/src/cli.ts";
const USAGE = "usage: bun run doctor [--quick] [--help]\n";

async function systemRunner({ command, args, cwd }: CommandRequest): Promise<CommandResult> {
  const child = Bun.spawn([command, ...args], {
    cwd,
    env: process.env,
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  const [exitCode, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  return { exitCode, stdout, stderr };
}

function workspacePatterns(root: string): readonly string[] {
  const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as {
    readonly workspaces?: readonly string[] | { readonly packages?: readonly string[] };
  };
  return Array.isArray(manifest.workspaces) ? manifest.workspaces : manifest.workspaces?.packages ?? [];
}

function workspaceDirectories(root: string): readonly string[] {
  const directories = new Set<string>();
  for (const pattern of workspacePatterns(root)) {
    if (pattern.endsWith("/*")) {
      const base = join(root, pattern.slice(0, -2));
      if (!existsSync(base)) continue;
      for (const entry of readdirSync(base, { withFileTypes: true })) {
        if (entry.isDirectory()) directories.add(join(base, entry.name));
      }
    } else {
      const candidate = join(root, pattern);
      if (existsSync(candidate) && statSync(candidate).isDirectory()) directories.add(candidate);
    }
  }
  return [...directories].sort((left, right) => left.localeCompare(right));
}

export function inspectWorkspaceLinks(root: string): WorkspaceLinkResult {
  const expected = workspaceDirectories(root).flatMap((directory) => {
    const manifestPath = join(directory, "package.json");
    if (!existsSync(manifestPath)) return [];
    const name = (JSON.parse(readFileSync(manifestPath, "utf8")) as { readonly name?: unknown }).name;
    return typeof name === "string" && name.startsWith("@soverain/") ? [name] : [];
  }).sort((left, right) => left.localeCompare(right));

  const scope = join(root, "node_modules/@soverain");
  const linked: string[] = [];
  if (existsSync(scope)) {
    const realRoot = realpathSync(root);
    for (const entry of readdirSync(scope, { withFileTypes: true })) {
      const path = join(scope, entry.name);
      if (!lstatSync(path).isSymbolicLink()) continue;
      const target = realpathSync(path);
      if (target === realRoot || target.startsWith(`${realRoot}${sep}`)) linked.push(`@soverain/${entry.name}`);
    }
  }
  linked.sort((left, right) => left.localeCompare(right));
  const expectedSet = new Set(expected);
  const linkedSet = new Set(linked);
  return {
    expected,
    linked,
    missing: expected.filter((name) => !linkedSet.has(name)),
    extra: linked.filter((name) => !expectedSet.has(name)),
  };
}

function testCount(output: string, label: "pass" | "fail" | "skip"): number | null {
  let value: number | null = null;
  const pattern = new RegExp(`^\\s*(\\d+)\\s+${label}\\b`, "gm");
  for (const match of output.matchAll(pattern)) value = Number(match[1]);
  return value;
}

export function parseTestSummary(output: string): { pass: number | null; fail: number | null; skip: number; failures: readonly string[] } {
  const failures = [...output.matchAll(/^\(fail\)\s+(.+)$/gm)].map((match) => match[1]!.replace(/\s+\[[^\]]+\]\s*$/, "").trim());
  return {
    pass: testCount(output, "pass"),
    fail: testCount(output, "fail"),
    skip: testCount(output, "skip") ?? 0,
    failures: [...new Set(failures)],
  };
}

async function measured(
  name: string,
  rerun: string,
  now: () => number,
  work: () => Promise<{ ok: boolean; summary: string; rerun?: string }>,
): Promise<StepResult> {
  const start = now();
  try {
    const result = await work();
    return {
      name,
      status: result.ok ? "PASS" : "FAIL",
      seconds: Math.max(0, now() - start) / 1000,
      summary: result.summary,
      rerun: result.rerun ?? rerun,
    };
  } catch (error) {
    return {
      name,
      status: "FAIL",
      seconds: Math.max(0, now() - start) / 1000,
      summary: error instanceof Error ? error.message : String(error),
      rerun,
    };
  }
}

async function commandStep(
  name: string,
  command: string,
  args: readonly string[],
  rerun: string,
  root: string,
  runner: Runner,
  now: () => number,
): Promise<StepResult> {
  return measured(name, rerun, now, async () => {
    const result = await runner({ command, args, cwd: root });
    return { ok: result.exitCode === 0, summary: `exit ${result.exitCode}` };
  });
}

async function renownStep(
  root: string,
  runner: Runner,
  now: () => number,
  concurrency: number,
  progress: (text: string) => void,
): Promise<StepResult> {
  return measured("renown", "bun run doctor", now, async () => {
    const listed = await runner({ command: "git", args: ["ls-files", "-z", "--", "*.rn"], cwd: root });
    if (listed.exitCode !== 0) return { ok: false, summary: `git ls-files exited ${listed.exitCode}`, rerun: "git ls-files -- '*.rn'" };
    const files = listed.stdout.split("\0").filter(Boolean);
    const dirty: string[] = [];
    let cursor = 0;
    let completed = 0;
    const pool = Math.max(1, Math.min(16, concurrency, files.length || 1));
    const progressEvery = Math.max(100, Math.ceil(files.length / 10));
    progress(`RUN renown 0/${files.length} files (pool ${pool})\n`);
    await Promise.all(Array.from({ length: pool }, async () => {
      while (cursor < files.length) {
        const file = files[cursor++]!;
        try {
          const checked = await runner({ command: "bun", args: [RENOWN, "check", file, "--profile", "markdown"], cwd: root });
          if (checked.exitCode !== 0) dirty.push(file);
        } catch {
          dirty.push(file);
        }
        completed += 1;
        if (completed === files.length || completed % progressEvery === 0) {
          progress(`RUN renown ${completed}/${files.length} files\n`);
        }
      }
    }));
    dirty.sort((left, right) => left.localeCompare(right));
    const clean = files.length - dirty.length;
    return {
      ok: dirty.length === 0,
      summary: `${clean} clean, ${dirty.length} dirty${dirty.length === 0 ? "" : `; dirty: ${dirty.join(", ")}`}`,
      ...(dirty.length === 0 ? {} : { rerun: `bun run ${RENOWN} check ${dirty[0]} --profile markdown` }),
    };
  });
}

function renderStep(step: StepResult): string {
  const suffix = step.summary === "" ? "" : ` — ${step.summary}`;
  const rerun = step.status === "PASS" ? "" : `; rerun: ${step.rerun}`;
  return `${step.status} ${step.name} ${step.seconds.toFixed(2)}s${suffix}${rerun}\n`;
}

export async function run(argv: readonly string[], options: DoctorOptions = {}): Promise<number> {
  const output = options.write ?? ((text: string) => { process.stdout.write(text); });
  if (argv.includes("--help") || argv.includes("-h")) {
    output(USAGE);
    return 0;
  }
  if (argv.some((arg) => arg !== "--quick")) {
    output(USAGE);
    return 2;
  }

  const quick = argv.includes("--quick");
  const root = options.root ?? ROOT;
  const runner = options.runner ?? systemRunner;
  const now = options.now ?? (() => performance.now());
  const concurrency = options.renownConcurrency ?? 8;
  const steps: StepResult[] = [];
  const record = (step: StepResult): void => {
    steps.push(step);
    output(renderStep(step));
  };

  record(await commandStep("install", "bun", ["install", "--frozen-lockfile"], "bun install --frozen-lockfile", root, runner, now));
  record(await measured("workspace-links", "bun install --frozen-lockfile", now, async () => {
    const links = inspectWorkspaceLinks(root);
    const ok = links.missing.length === 0 && links.extra.length === 0 && links.expected.length > 0;
    const differences = [
      links.missing.length === 0 ? "" : `missing: ${links.missing.join(", ")}`,
      links.extra.length === 0 ? "" : `extra: ${links.extra.join(", ")}`,
    ].filter(Boolean).join("; ");
    return { ok, summary: `${links.linked.length}/${links.expected.length} @soverain workspace links${differences === "" ? "" : `; ${differences}`}` };
  }));
  record(await commandStep("typecheck", "bunx", ["tsc", "-b"], "bunx tsc -b", root, runner, now));
  record(await measured("catscript-compiler", "cd catscript/lean && lake build", now, async () => {
    const compiler = join(root, "catscript/lean/.lake/build/bin/catscript");
    const ok = existsSync(compiler);
    return { ok, summary: ok ? "artifact present" : `missing ${compiler}` };
  }));
  record(await measured("winnow-source-adapter", WINNOW_SETUP_COMMAND, now, async () => {
    const capability = inspectWinnowSourceAdapter(root);
    return { ok: capability.available, summary: capability.detail };
  }));

  if (quick) record({ name: "tests", status: "SKIP", seconds: 0, summary: "--quick", rerun: "bun test" });
  else {
    record(await measured("tests", "bun test", now, async () => {
      const result = await runner({ command: "bun", args: ["test"], cwd: root });
      const parsed = parseTestSummary(`${result.stdout}\n${result.stderr}`);
      const totals = parsed.pass === null || parsed.fail === null
        ? `totals unavailable, exit ${result.exitCode}`
        : `${parsed.pass} pass, ${parsed.fail} fail, ${parsed.skip} skip`;
      const failures = parsed.failures.length === 0 ? "" : `; failing: ${parsed.failures.join(" | ")}`;
      return { ok: result.exitCode === 0 && parsed.pass !== null && parsed.fail === 0, summary: `${totals}${failures}` };
    }));
  }

  // {<Hygiene is one doctor step immediately after the suite, including when
  // the suite is skipped by `--quick`. Its own six named measurements retain
  // their reruns, while doctor counts only the aggregate exit once. ^contract
  // ^doctor ^hygiene ^no-double-counting>}
  if (existsSync(join(root, "fleet/src/hygiene.ts"))) {
    record(await commandStep("hygiene", "bun", [FLEET, "hygiene", "check"], "bun run fleet hygiene check", root, runner, now));
  } else if (existsSync(join(root, "fleet/src/streams.ts"))) {
    record(await commandStep("streams", "bun", [FLEET, "streams", "check"], "bun run fleet streams check", root, runner, now));
  } else {
    record({ name: "hygiene", status: "SKIP", seconds: 0, summary: "fleet hygiene is absent", rerun: "bun run fleet hygiene check" });
  }

  record(await renownStep(root, runner, now, concurrency, output));
  record(await commandStep(
    "fifteen-unit-law",
    "bun",
    [DIALECTIC, "units", "rags", "souls", "dialectic"],
    `bun run ${DIALECTIC} units rags souls dialectic`,
    root,
    runner,
    now,
  ));

  const passed = steps.filter((step) => step.status === "PASS").length;
  const failed = steps.filter((step) => step.status === "FAIL").length;
  const skipped = steps.filter((step) => step.status === "SKIP").length;
  output(`doctor: ${failed === 0 ? "PASS" : "FAIL"} — ${passed} passed, ${failed} failed, ${skipped} skipped\n`);
  return failed === 0 ? 0 : 1;
}

if (import.meta.main) process.exitCode = await run(Bun.argv.slice(2));
