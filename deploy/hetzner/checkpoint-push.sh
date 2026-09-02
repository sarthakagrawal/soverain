#!/usr/bin/env bash
# checkpoint-push.sh — Sol-side: build the telemetry bundle for the next checkpoint
# id and push it (plus all pending commits) to origin/main with the checkpoint marker.
# Protocol: plans/hetzner-sol-autonomous-loop.md §2–3. Bundle schema: §3.
#
# Usage:
#   deploy/hetzner/checkpoint-push.sh --milestone M3 --phase milestone-complete \
#     [--demo checkpoints/m3-demo.sh]... [--note "free text"] [--skip-tests]
#
# Phases: milestone-complete | milestone-blocked | halted-circuit-breaker |
#         budget-checkpoint | handoff-needed
#
# Exit codes:
#   0 = checkpoint pushed          4 = a checkpoint is already awaiting review (no-op)
#   5 = kill switch present        6 = push rejected / protocol state corrupt
#   2 = infrastructure error
#
# External dependencies (all provisioned by bootstrap.sh / SETUP_GUIDE):
#   git + SSH deploy key with write access to origin; bun 1.3+ (JSON assembly,
#   sqlite dump, test run); the repo's own hooks (commit runs pre-commit/commit-msg).
set -euo pipefail

cd "$(git rev-parse --show-toplevel)"
# shellcheck source=loop-lib.sh
source deploy/hetzner/loop-lib.sh

MILESTONE="" PHASE="" NOTE=""
SKIP_TESTS=0
DEMOS=()
while [[ $# -gt 0 ]]; do
  case "$1" in
    --milestone) MILESTONE="$2"; shift 2 ;;
    --phase)     PHASE="$2"; shift 2 ;;
    --note)      NOTE="$2"; shift 2 ;;
    --demo)      DEMOS+=("$2"); shift 2 ;;
    --skip-tests) SKIP_TESTS=1; shift ;;
    *) echo "unknown arg: $1" >&2; exit 2 ;;
  esac
done
[[ -n "$MILESTONE" && -n "$PHASE" ]] || { echo "--milestone and --phase are required" >&2; exit 2; }
case "$PHASE" in
  milestone-complete|milestone-blocked|halted-circuit-breaker|budget-checkpoint|handoff-needed) ;;
  *) echo "invalid --phase: $PHASE" >&2; exit 2 ;;
esac

# ── 1. Protocol preconditions ────────────────────────────────────────────────
loop_fetch
loop_kill_switch && { echo "KILL switch present on $LOOP_REF — refusing to act" >&2; exit 5; }
C="$(loop_latest_checkpoint)"; R="$(loop_latest_review)"
if (( C == R + 1 )); then
  echo "checkpoint $(loop_pad "$C") already awaiting review — idempotent no-op" >&2; exit 4
fi
if (( C != R )); then
  echo "protocol state corrupt (C=$C R=$R) — human inspection required" >&2; exit 6
fi
ID="$(loop_pad $((C + 1)))"
DIR="telemetry/checkpoints/$ID"

# All milestone work must already be committed; only a stale bundle dir may be dirty
# (a crashed prior run of this script — we rebuild it from scratch).
DIRTY="$(git status --porcelain | grep -v " telemetry/checkpoints/$ID" || true)"
if [[ -n "$DIRTY" ]]; then
  echo "working tree has uncommitted non-bundle changes — commit them first:" >&2
  echo "$DIRTY" >&2; exit 2
fi
rm -rf "$DIR"; mkdir -p "$DIR" telemetry/reviews

# ── 2. Probes (all read-only over the repo; failures are recorded, not fatal) ─
# env.json
KERNEL="$(uname -sr)"
LANDLOCK="absent"
grep -q landlock /sys/kernel/security/lsm 2>/dev/null && LANDLOCK="present"
ENFORCEMENT="advisory"   # flips to "native" once M12 lands and hark run enforces
K="$KERNEL" L="$LANDLOCK" E="$ENFORCEMENT" bun -e '
  const v = (cmd, args) => { try { return new TextDecoder().decode(Bun.spawnSync([cmd, ...args]).stdout).trim(); } catch { return null; } };
  console.log(JSON.stringify({
    schema: "soverain/env@1", createdAt: new Date().toISOString(),
    kernel: process.env.K, landlockLsm: process.env.L, enforcement: process.env.E,
    bun: Bun.version, node: v("node", ["--version"]), cargo: v("cargo", ["--version"]),
    claude: v("claude", ["--version"]),
    HARK_SHADOW: process.env.HARK_SHADOW ?? null,
    SOVERAIN_HOME: process.env.SOVERAIN_HOME ?? null,
  }, null, 2));' > "$DIR/env.json"

# tests.json — full bun test (the behavioral floor)
TESTS_EXIT=0
if [[ "$SKIP_TESTS" -eq 1 ]]; then
  echo "tests skipped by flag" > "$DIR/tests.log"; TESTS_EXIT=-1
else
  bun test > "$DIR/tests.log" 2>&1 || TESTS_EXIT=$?
fi
TE="$TESTS_EXIT" LOG="$DIR/tests.log" bun -e '
  const log = await Bun.file(process.env.LOG).text();
  const n = (re) => { const m = log.match(re); return m ? parseInt(m[1], 10) : null; };
  const failures = [...log.matchAll(/^\(fail\)\s+(.+)$/gm)].map(m => m[1]).slice(0, 100);
  console.log(JSON.stringify({
    schema: "soverain/tests@1", exitCode: parseInt(process.env.TE, 10),
    pass: n(/(\d+)\s+pass/), fail: n(/(\d+)\s+fail/),
    failures, logTail: log.split("\n").slice(-40).join("\n"),
  }, null, 2));' > "$DIR/tests.json"
tail -n 400 "$DIR/tests.log" > "$DIR/tests.log.tmp" && mv "$DIR/tests.log.tmp" "$DIR/tests.log"

# tsc.json
TSC_EXIT=0
bunx tsc -b > "$DIR/tsc.log" 2>&1 || TSC_EXIT=$?
TE="$TSC_EXIT" LOG="$DIR/tsc.log" bun -e '
  const log = await Bun.file(process.env.LOG).text();
  console.log(JSON.stringify({ schema: "soverain/tsc@1",
    exitCode: parseInt(process.env.TE, 10),
    logTail: log.split("\n").slice(-60).join("\n") }, null, 2));' > "$DIR/tsc.json"

# demos.json — the check-in artifacts for the milestone(s) closed this cycle
: > "$DIR/demos.list"
for demo in "${DEMOS[@]+"${DEMOS[@]}"}"; do
  name="$(basename "$demo" .sh)"
  D_EXIT=0
  bash "$demo" > "$DIR/demo-$name.log" 2>&1 || D_EXIT=$?
  tail -n 200 "$DIR/demo-$name.log" > "$DIR/demo-$name.log.tmp" && mv "$DIR/demo-$name.log.tmp" "$DIR/demo-$name.log"
  echo "$demo|$D_EXIT|demo-$name.log" >> "$DIR/demos.list"
done
LIST="$DIR/demos.list" bun -e '
  const raw = await Bun.file(process.env.LIST).text();
  const runs = raw.split("\n").filter(Boolean).map(l => {
    const [script, exitCode, log] = l.split("|");
    return { script, exitCode: parseInt(exitCode, 10), log };
  });
  console.log(JSON.stringify({ schema: "soverain/demos@1", runs }, null, 2));' > "$DIR/demos.json"
rm -f "$DIR/demos.list"

# tasks.json — dump the harness DB (dispatch/attempt/lock ground truth).
# Long fields (test_content) truncated; schema drift degrades per-table, never blocks.
bun -e '
  const out = { schema: "soverain/tasks@1", tables: {} };
  try {
    const { Database } = require("bun:sqlite");
    const db = new Database("subagent_tasks.sqlite", { readonly: true });
    const tables = db.query("SELECT name FROM sqlite_master WHERE type='"'"'table'"'"'").all();
    const trunc = (v) => typeof v === "string" && v.length > 500 ? v.slice(0, 200) + `…[truncated ${v.length} chars]` : v;
    for (const { name } of tables) {
      try {
        out.tables[name] = db.query(`SELECT * FROM "${name}"`).all()
          .map(r => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, trunc(v)])));
      } catch (e) { out.tables[name] = { error: String(e) }; }
    }
  } catch (e) { out.available = false; out.error = String(e); }
  console.log(JSON.stringify(out, null, 2));' > "$DIR/tasks.json"

# locks.json — locked tasks + circuit-breaker computation from the dump
T="$DIR/tasks.json" bun -e '
  const d = JSON.parse(await Bun.file(process.env.T).text());
  const tasks = Array.isArray(d.tables?.tasks) ? d.tables.tasks : [];
  const byStatus = {};
  for (const t of tasks) byStatus[t.status ?? "unknown"] = (byStatus[t.status ?? "unknown"] ?? 0) + 1;
  const locked = tasks.filter(t => t.status === "failed");
  const ratio = tasks.length ? locked.length / tasks.length : 0;
  console.log(JSON.stringify({ schema: "soverain/locks@1",
    totalTasks: tasks.length, byStatus,
    lockedTasks: locked.map(t => ({ id: t.id, file: t.file ?? null })),
    lockedRatio: Number(ratio.toFixed(3)), threshold: 0.2, tripped: ratio > 0.2,
    note: "ratio is program-wide; per-milestone attribution is done by the reviewer from tasks.json timestamps",
  }, null, 2));' > "$DIR/locks.json"

# stack-gaps.json — the stack-first queue
bun -e '
  const { readdirSync, readFileSync, existsSync } = require("node:fs");
  const entries = existsSync("stack-gaps")
    ? readdirSync("stack-gaps").filter(f => f.endsWith(".md")).sort().map(f => ({
        file: `stack-gaps/${f}`,
        head: readFileSync(`stack-gaps/${f}`, "utf-8").split("\n").slice(0, 5).join("\n"),
      }))
    : [];
  console.log(JSON.stringify({ schema: "soverain/stack-gaps@1", count: entries.length, entries }, null, 2));' \
  > "$DIR/stack-gaps.json"

# audit.json — Harkness audit export (real after D2; honest placeholder before)
if [[ -d "${SOVERAIN_HOME:-$HOME}/.harkness" ]] && bun run --silent hark audit export > "$DIR/audit.json" 2>/dev/null; then
  : # exported by the hark CLI (available M7+)
else
  echo '{ "schema": "soverain/audit@1", "available": false, "reason": "pre-D2: hark audit not available or no audit DB" }' > "$DIR/audit.json"
fi

# print-runs.json — Print run DB (real after D5)
echo '{ "schema": "soverain/print-runs@1", "available": false, "reason": "pre-D5: orchestrator not yet registered as Print sprints" }' > "$DIR/print-runs.json"

# CHECKPOINT.json — written LAST locally… but committed atomically with the rest.
HEAD_SHA="$(git rev-parse HEAD)"
PREV_SHA=""
if (( C > 0 )); then
  PREV_SHA="$(git log --diff-filter=A --format=%H -n 1 -- "telemetry/checkpoints/$(loop_pad "$C")/CHECKPOINT.json" || true)"
fi
ID="$ID" M="$MILESTONE" P="$PHASE" N="$NOTE" H="$HEAD_SHA" PS="$PREV_SHA" bun -e '
  console.log(JSON.stringify({
    schema: "soverain/checkpoint@1", id: process.env.ID,
    createdAt: new Date().toISOString(),
    milestone: process.env.M, phase: process.env.P, note: process.env.N || null,
    headSha: process.env.H, prevCheckpointSha: process.env.PS || null,
    pointers: ["dev_status.md", "DEVELOPMENT_PLAN.md", "DECISIONS.md", "stack-gaps/", "dogfood/gates/"],
  }, null, 2));' > "$DIR/CHECKPOINT.json"

# MANIFEST.json — sha256 of every bundle file (integrity for the reviewer)
D="$DIR" bun -e '
  const { readdirSync } = require("node:fs");
  const dir = process.env.D;
  const files = {};
  for (const f of readdirSync(dir).sort()) {
    if (f === "MANIFEST.json") continue;
    const buf = await Bun.file(`${dir}/${f}`).arrayBuffer();
    const h = new Bun.CryptoHasher("sha256"); h.update(buf);
    files[f] = h.digest("hex");
  }
  console.log(JSON.stringify({ schema: "soverain/manifest@1", files }, null, 2));' > "$DIR/MANIFEST.json"

# ── 3. Commit + push (the atomic signal) ─────────────────────────────────────
git add "$DIR"
git -c user.name="Sol Agent" -c user.email="sol@soverain.loop" commit \
  -m "chore(checkpoint): $ID $MILESTONE $PHASE" \
  -m "Soverain-Checkpoint: $ID"

# Plain push, never force. Rejection = turn invariant violated → human inspects.
if ! git push "$LOOP_REMOTE" "$LOOP_BRANCH"; then
  echo "push rejected — origin moved outside protocol; NOT forcing. Human inspection required." >&2
  exit 6
fi
echo "checkpoint $ID pushed ($MILESTONE, $PHASE). Now run: deploy/hetzner/poll-for-review.sh"
