#!/usr/bin/env bash
# fable-review.sh — reviewer-side: detect an unreviewed checkpoint on origin/main,
# invoke headless Fable to review it, mechanically enforce the edit allowlist,
# and push back the review (plan edits + append-only log + marker).
# Protocol: plans/hetzner-sol-autonomous-loop.rn §2, §6. Run from cron/systemd
# timer (e.g. every 10 min) — fully idempotent; no-ops when there is nothing to do.
#
# Usage: deploy/hetzner/fable-review.sh
# Env:
#   REVIEW_CLONE   path to the reviewer's DEDICATED clone (never Sol's working tree);
#                  default ~/soverain2-review. Created by bootstrap.sh.
#   CLAUDE_BIN     claude CLI (external dependency: installed + authenticated by the
#                  human, SETUP_GUIDE §4). Default: claude
#   FABLE_MODEL    default claude-fable-5 (the design/review model per DECISIONS.rn)
#   MAX_TURNS      cap on the headless session; default 100
#
# Exit codes: 0 = review pushed OR nothing to do; 5 = kill switch; 6 = divergence;
#             8 = model produced an incomplete review (nothing pushed); 2 = infra.
set -euo pipefail

REVIEW_CLONE="${REVIEW_CLONE:-$HOME/soverain2-review}"
CLAUDE_BIN="${CLAUDE_BIN:-claude}"
FABLE_MODEL="${FABLE_MODEL:-claude-fable-5}"
MAX_TURNS="${MAX_TURNS:-100}"

cd "$REVIEW_CLONE"
# shellcheck source=loop-lib.sh
source deploy/hetzner/loop-lib.sh

# ── 1. Derive state; crash-resume; idempotent no-op ──────────────────────────
loop_fetch
loop_kill_switch && { echo "KILL switch present — not reviewing" >&2; exit 5; }
C="$(loop_latest_checkpoint)"; R="$(loop_latest_review)"

# Crash between commit and push last run? If our unpushed commit carries the marker
# for the outstanding checkpoint, push it; otherwise discard local state entirely.
if [[ -n "$(git log "$LOOP_REF"..HEAD --oneline 2>/dev/null)" ]]; then
  ID="$(loop_pad $((R + 1)))"
  if git diff --name-only "$LOOP_REF"..HEAD | grep -q "^telemetry/reviews/${ID}\.json$"; then
    echo "resuming: pushing previously committed review $ID" >&2
    git push "$LOOP_REMOTE" "$LOOP_BRANCH" || exit 6
    exit 0
  fi
  git reset --hard "$LOOP_REF"
fi

if (( C == R )); then echo "nothing to review (C=$C R=$R)" >&2; exit 0; fi
if (( C != R + 1 )); then echo "protocol corrupt (C=$C R=$R)" >&2; exit 6; fi

git checkout -q "$LOOP_BRANCH" 2>/dev/null || true
git pull --ff-only "$LOOP_REMOTE" "$LOOP_BRANCH" || exit 6
ID="$(loop_pad "$C")"
BUNDLE="telemetry/checkpoints/$ID"
[[ -f "$BUNDLE/CHECKPOINT.json" ]] || { echo "bundle missing: $BUNDLE" >&2; exit 6; }

# ── 2. Pre-compute context the model cannot fetch itself (it gets NO Bash) ───
SCRATCH="$(mktemp -d)"
trap 'rm -rf "$SCRATCH"' EXIT
PREV_SHA="$(B="telemetry/reviews/$(loop_pad "$R").json" bun -e '
  try { console.log(JSON.parse(await Bun.file(process.env.B).text()).reviewedSha ?? ""); }
  catch { console.log(""); }')"
if [[ -n "$PREV_SHA" ]]; then RANGE="$PREV_SHA..HEAD"; else RANGE="HEAD~50..HEAD"; fi
git log --stat --no-color "$RANGE" > "$SCRATCH/gitlog.txt" 2>/dev/null || git log --stat --no-color -n 50 > "$SCRATCH/gitlog.txt"

# ── 3. Invoke headless Fable ─────────────────────────────────────────────────
# Guardrails: Read/Glob/Grep/Edit/Write only — no Bash, no network. Everything the
# reviewer needs is in the repo, the bundle, and $SCRATCH/gitlog.txt.
# NOTE: flag spellings (--allowed-tools vs --allowedTools, --permission-mode) track
# the installed claude CLI version — verify with `claude --help` at deploy time.
PROMPT="$(cat deploy/hetzner/fable-review-prompt.rn)

---
CHECKPOINT UNDER REVIEW: $ID
BUNDLE DIRECTORY: $BUNDLE/
COMMITS SINCE LAST REVIEW: $SCRATCH/gitlog.txt
REVIEW LOG YOU MUST CREATE: reviews/$ID-<slug-you-choose>.md
"
"$CLAUDE_BIN" -p "$PROMPT" \
  --model "$FABLE_MODEL" \
  --max-turns "$MAX_TURNS" \
  --permission-mode acceptEdits \
  --allowed-tools "Read,Glob,Grep,Edit,Write" \
  --add-dir "$SCRATCH" \
  || { echo "claude -p failed" >&2; git checkout -- . ; git clean -fd reviews telemetry 2>/dev/null || true; exit 8; }

# ── 4. Mechanical allowlist enforcement (the safety envelope's teeth) ────────
# Fable may edit ONLY: plan files + its own new review log. Everything else —
# specs/normative, conformance, subagent, deploy, packages, products, dogfood —
# is reverted here no matter what the model wrote. This is what makes "the loop
# cannot rewrite its own contract" mechanical rather than aspirational.
ALLOWED='^(DEVELOPMENT_PLAN\.md|architecture\.md|dev_plan\.md|reviews/'"$ID"'-[A-Za-z0-9._-]+\.md)$'
REFUSED=()
while IFS= read -r line; do
  [[ -z "$line" ]] && continue
  path="${line:3}"; path="${path#\"}"; path="${path%\"}"
  if [[ ! "$path" =~ $ALLOWED ]]; then
    REFUSED+=("$path")
    git checkout -- "$path" 2>/dev/null || rm -rf "$path"   # tracked → restore; new → delete
  fi
done < <(git status --porcelain)

REVIEW_LOG="$(ls reviews/"$ID"-*.md 2>/dev/null | head -1 || true)"
if [[ -z "$REVIEW_LOG" ]]; then
  echo "model wrote no reviews/$ID-*.md — incomplete review, nothing pushed" >&2
  git checkout -- . 2>/dev/null || true; exit 8
fi
VERDICT="$(grep -m1 -E '^Verdict:' "$REVIEW_LOG" | sed -E 's/^Verdict:[[:space:]]*//' || true)"
case "$VERDICT" in
  proceed|proceed-with-changes|halt) ;;
  *) echo "review log lacks a valid 'Verdict:' line — nothing pushed" >&2
     git checkout -- . 2>/dev/null; rm -f "$REVIEW_LOG"; exit 8 ;;
esac
if [[ ${#REFUSED[@]} -gt 0 ]]; then
  { echo ""; echo "## Refused edits (mechanically reverted by fable-review.sh)"
    printf -- '- %s\n' "${REFUSED[@]}"; } >> "$REVIEW_LOG"
fi

# ── 5. Marker (script-owned, deterministic), commit, push ────────────────────
EDITED="$(git status --porcelain | awk '{print $2}' | grep -Ev "^reviews/" || true)"
mkdir -p telemetry/reviews
ID="$ID" V="$VERDICT" L="$REVIEW_LOG" S="$(git rev-parse HEAD)" E="$EDITED" RF="${REFUSED[*]:-}" bun -e '
  console.log(JSON.stringify({
    schema: "soverain/review@1", checkpointId: process.env.ID,
    verdict: process.env.V, reviewLog: process.env.L,
    reviewedSha: process.env.S,
    editedFiles: (process.env.E ?? "").split("\n").filter(Boolean),
    refusedEdits: (process.env.RF ?? "").split(" ").filter(Boolean),
    createdAt: new Date().toISOString(),
  }, null, 2));' > "telemetry/reviews/$ID.json"

git add DEVELOPMENT_PLAN.rn architecture.rn dev_plan.rn "$REVIEW_LOG" "telemetry/reviews/$ID.json" 2>/dev/null || true
git -c user.name="Fable Reviewer" -c user.email="fable@soverain.loop" commit \
  -m "docs(review): $ID $VERDICT" \
  -m "Soverain-Review: $ID"

# Verdict `halt` also raises the kill switch so Sol stops even if it misreads the
# marker. This is the ONE deploy/ write in the loop, done by the script (not the
# model), and it only ever ADDS the halt file.
if [[ "$VERDICT" == "halt" ]]; then
  echo "halted by review $ID — see $REVIEW_LOG" > deploy/hetzner/KILL
  git add deploy/hetzner/KILL
  git -c user.name="Fable Reviewer" -c user.email="fable@soverain.loop" commit \
    -m "chore(loop): raise KILL switch per review $ID" -m "Soverain-Review: $ID"
fi

git push "$LOOP_REMOTE" "$LOOP_BRANCH" || { echo "push rejected — divergence" >&2; exit 6; }
echo "review $ID pushed: $VERDICT ($REVIEW_LOG)"
