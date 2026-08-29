/**
 * The fleet status digest — deterministic, model-free, cheap.
 *
 * {<This exists because "what has happened since?" was costing a conversation
 * turn and a model's reasoning to answer, when every fact in the answer is
 * already sitting in git refs, systemd unit states, and a SQLite file. The
 * digest reads that state and prints it. No model is involved, so the same
 * state produces byte-identical output and the cost is a few process spawns.
 * ^decision ^determinism ^why>}
 *
 * {<Append-on-CHANGE, never on tick: `--append` writes a line to the log only
 * when the digest differs from the last one recorded. A status file rewritten
 * every minute teaches a reader to ignore it; a file that gains a line only
 * when something moved is worth opening. The dedupe key is the digest of the
 * fact block itself, with the timestamp deliberately outside it — otherwise
 * every tick would look like a change. ^decision ^append-on-change>}
 *
 * {<Scope, so it is not mistaken for a dashboard: this reports WHERE THINGS
 * ARE, never what they mean. Verbose agent transcripts are summarized by a
 * separate model-backed pass (scripts/fleet-digest-agent.md) that runs once
 * when a job ends, not on a timer. ^constraint ^scope>}
 */
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname } from "node:path";

const REPO = new URL("..", import.meta.url).pathname.replace(/\/$/, "");
const LOG = process.env["FLEET_STATUS_LOG"] ?? `${REPO}/fleet/.local/fleet-status.log`;
const BOX = process.env["FLEET_BOX"] ?? "soverain-hetzner";

function sh(cmd: string, args: readonly string[], timeoutMs = 20_000): string {
  const run = spawnSync(cmd, args, { encoding: "utf8", timeout: timeoutMs });
  return (run.stdout ?? "").trim();
}
function git(...args: string[]): string {
  return sh("git", ["-C", REPO, ...args]);
}

/** Branches this program tracks as in-flight work, and whether main contains them. */
function branchLines(): string[] {
  const branches = git("branch", "--list", "track-*", "--format=%(refname:short)")
    .split("\n").map((b) => b.trim()).filter(Boolean);
  return branches.map((branch) => {
    const head = git("rev-parse", "--short", branch);
    const merged = git("branch", "--contains", branch, "--list", "main").trim() !== "";
    const ahead = git("rev-list", "--count", `main..${branch}`);
    return `branch ${branch} ${head} ${merged ? "merged" : `unmerged ahead=${ahead}`}`;
  });
}

/** Box job units, one line each: the state that decides whether work is waiting. */
function boxLines(): string[] {
  const raw = sh("ssh", [BOX,
    "systemctl list-units 'soverain-build-job@*' --all --no-legend --plain 2>/dev/null | awk '{print $1, $3, $4}'; " +
    "echo ---; for c in /var/lib/soverain-build/candidates/*/; do n=$(basename $c); " +
    "d=$(cd $c 2>/dev/null && git status --porcelain 2>/dev/null | wc -l); echo \"cand $n $d\"; done",
  ], 45_000);
  if (raw === "") return ["box unreachable"];
  const [units = "", cands = ""] = raw.split("---");
  // {<Only work that is RUNNING or WAITING earns a line. A digest that lists
  // two dozen units failed weeks ago teaches its reader to stop opening it, so
  // the settled ones collapse to a single count. ^decision ^minimalism>}
  const lines: string[] = [];
  let settled = 0;
  for (const line of units.split("\n").map((l) => l.trim()).filter(Boolean)) {
    const [unit, active, sub] = line.split(/\s+/);
    const job = (unit ?? "").replace("soverain-build-job@", "").replace(".service", "");
    if (active === "active" || active === "activating") lines.push(`job ${job} RUNNING ${sub}`);
    else settled += 1;
  }
  if (settled > 0) lines.push(`jobs-settled ${settled}`);
  for (const line of cands.split("\n").map((l) => l.trim()).filter((l) => l.startsWith("cand "))) {
    const [, name, dirty] = line.split(/\s+/);
    if (dirty !== "0") lines.push(`candidate ${name} AWAITING-REVIEW ${dirty} files`);
  }
  return lines;
}

/** The ledger's own numbers, if it exists yet. Absence is a fact, not an error. */
function ledgerLines(): string[] {
  const db = process.env["FLEET_LEDGER_DB"] ?? `${REPO}/fleet/.local/agent-ledger.sqlite`;
  if (!existsSync(db)) return ["ledger absent"];
  const q = (sql: string) => sh("sqlite3", [db, sql]) || "0";
  return [
    `ledger runs=${q("SELECT COUNT(*) FROM runs")} judged=${q("SELECT COUNT(*) FROM outcomes")} merged=${q("SELECT COALESCE(SUM(merged),0) FROM outcomes")}`,
  ];
}

export function digest(): { facts: string[]; key: string } {
  const facts = [
    `main ${git("rev-parse", "--short", "main")} origin/main ${git("rev-parse", "--short", "origin/main")}`,
    `checkout-branch ${git("rev-parse", "--abbrev-ref", "HEAD")}`,
    `worktree-dirty ${git("status", "--porcelain").split("\n").filter(Boolean).length}`,
    ...branchLines(),
    ...boxLines(),
    ...ledgerLines(),
  ];
  return { facts, key: createHash("sha256").update(facts.join("\n")).digest("hex").slice(0, 12) };
}

if (import.meta.main) {
  const { facts, key } = digest();
  const append = process.argv.includes("--append");
  if (!append) {
    process.stdout.write(`${facts.join("\n")}\n`);
  } else {
    // {<The dedupe compares against the last HEADER line, not the last line of
    // the file: fact lines are indented continuations, and reading one of those
    // as the previous state made every tick look like a change — the exact
    // noise this log exists to avoid. ^hazard ^why>}
    const headers = existsSync(LOG)
      ? readFileSync(LOG, "utf8").split("\n").filter((line) => line !== "" && !line.startsWith(" "))
      : [];
    const previous = headers.length > 0 ? headers[headers.length - 1]! : "";
    if (previous.split(" ")[1] === key) process.stdout.write(`unchanged ${key}\n`);
    else {
      mkdirSync(dirname(LOG), { recursive: true, mode: 0o700 });
      appendFileSync(LOG, `${new Date().toISOString()} ${key} ${facts.length} facts\n${facts.map((f) => `  ${f}`).join("\n")}\n`);
      process.stdout.write(`appended ${key}\n`);
    }
  }
}
