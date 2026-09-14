import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";

type Worktree = {
  path: string;
  head: string;
  branch: string | null;
};

type ProcessRow = {
  pid: number;
  ppid: number | null;
  started: string | null;
  commandClass: string;
  matchedWorktree: string;
  matchedBy: string[];
};

const repository = resolve(import.meta.dir, "../../../..");
const output = resolve(process.argv[2] ?? resolve(import.meta.dir, "process-snapshot.json"));

function run(command: string, args: string[]) {
  const result = spawnSync(command, args, {
    cwd: repository,
    encoding: "utf8",
    maxBuffer: 128 * 1024 * 1024,
  });
  return {
    status: result.status ?? 128,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
  };
}

function parseWorktrees(raw: string): Worktree[] {
  return raw
    .trim()
    .split("\n\n")
    .filter(Boolean)
    .map((block) => {
      const fields = new Map<string, string>();
      for (const line of block.split("\n")) {
        const split = line.indexOf(" ");
        fields.set(split < 0 ? line : line.slice(0, split), split < 0 ? "" : line.slice(split + 1));
      }
      return {
        path: fields.get("worktree") ?? "",
        head: fields.get("HEAD") ?? "",
        branch: fields.has("branch") ? (fields.get("branch") ?? "").replace(/^refs\/heads\//, "") : null,
      };
    })
    .filter((row) => row.path && row.head)
    .sort((left, right) => right.path.length - left.path.length);
}

function commandClass(value: string): string {
  const first = value.trim().split(/\s+/, 1)[0] ?? "";
  const name = basename(first).toLowerCase();
  if (name.includes("codex")) return "codex";
  if (name === "bun" || name === "node" || name.startsWith("node")) return "javascript-runtime";
  if (name === "git") return "git";
  if (name === "cargo" || name.startsWith("rust")) return "rust-toolchain";
  if (name.startsWith("python")) return "python-runtime";
  if (["bash", "zsh", "sh", "fish"].includes(name)) return "shell";
  if (["code", "electron", "codex app", "chatgpt"].includes(name)) return "desktop-app";
  return "other";
}

function matchWorktree(value: string, worktrees: Worktree[]): string | null {
  for (const row of worktrees) {
    if (value === row.path || value.startsWith(`${row.path}/`) || value.includes(row.path)) return row.path;
  }
  return null;
}

function parseLsof(raw: string, worktrees: Worktree[]) {
  const result = new Map<number, { command: string; cwd: string; worktree: string }>();
  let pid: number | null = null;
  let command = "";
  for (const line of raw.split("\n")) {
    const tag = line.slice(0, 1);
    const value = line.slice(1);
    if (tag === "p") {
      pid = Number(value);
      command = "";
    } else if (tag === "c") {
      command = value;
    } else if (tag === "n" && pid !== null) {
      const worktree = matchWorktree(value, worktrees);
      if (worktree) result.set(pid, { command, cwd: value, worktree });
    }
  }
  return result;
}

const worktreeResult = run("git", ["worktree", "list", "--porcelain"]);
if (worktreeResult.status !== 0) throw new Error("git-worktree-list-failed");
const worktrees = parseWorktrees(worktreeResult.stdout);
const userResult = run("id", ["-un"]);
if (userResult.status !== 0) throw new Error("user-lookup-failed");
const lsofResult = run("lsof", ["-nP", "-a", "-d", "cwd", "-u", userResult.stdout.trim(), "-Fpcn"]);
const cwdByPid = parseLsof(lsofResult.stdout, worktrees);
const psResult = run("ps", ["-axo", "pid=,ppid=,lstart=,command="]);
const rows = new Map<number, ProcessRow>();

if (psResult.status === 0) {
  for (const line of psResult.stdout.split("\n")) {
    const match = line.match(/^\s*(\d+)\s+(\d+)\s+(\w{3}\s+\w{3}\s+\d+\s+\d\d:\d\d:\d\d\s+\d{4})\s+(.*)$/);
    if (!match) continue;
    const pid = Number(match[1]);
    const command = match[4] ?? "";
    const cwd = cwdByPid.get(pid);
    const argvWorktree = matchWorktree(command, worktrees);
    const matchedWorktree = cwd?.worktree ?? argvWorktree;
    if (!matchedWorktree) continue;
    const matchedBy = [cwd ? "cwd" : "", argvWorktree ? "argv" : ""].filter(Boolean);
    rows.set(pid, {
      pid,
      ppid: Number(match[2]),
      started: match[3] ?? null,
      commandClass: commandClass(command),
      matchedWorktree,
      matchedBy,
    });
  }
}

for (const [pid, cwd] of cwdByPid) {
  if (rows.has(pid)) continue;
  rows.set(pid, {
    pid,
    ppid: null,
    started: null,
    commandClass: commandClass(cwd.command),
    matchedWorktree: cwd.worktree,
    matchedBy: ["cwd"],
  });
}

const snapshot = {
  schema: "soverain/process-worktree-inventory@1",
  capturedAt: new Date().toISOString(),
  repository,
  collectors: {
    ps: { status: psResult.status, available: psResult.status === 0 },
    lsofCwd: { status: lsofResult.status, available: lsofResult.status === 0 },
  },
  worktreeCount: worktrees.length,
  processCount: rows.size,
  rows: [...rows.values()].sort((left, right) => left.pid - right.pid),
};

mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, `${JSON.stringify(snapshot, null, 2)}\n`, { mode: 0o600 });
process.stdout.write(`${JSON.stringify({ output, processCount: rows.size, collectors: snapshot.collectors })}\n`);
