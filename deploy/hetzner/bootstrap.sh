#!/usr/bin/env bash
# bootstrap.sh — idempotent machine prep for the Soverain autonomous loop on a
# Hetzner Linux box. Verify-first: anything the HUMAN must provision (SETUP_GUIDE.rn)
# fails with instructions rather than being silently half-installed.
#
# Usage:  bash bootstrap.sh [--review-only]
#   default      → prepare the Sol executor clone (~/soverain2) AND the reviewer
#                  clone (~/soverain2-review)
#   --review-only→ prepare only the reviewer clone (for a separate review host)
#
# HUMAN PREREQUISITES (each marked ⚑ below; full detail in SETUP_GUIDE.rn):
#   ⚑ the box itself (Ubuntu 24.04+ recommended: kernel ≥6.7 for Landlock ABI4)
#   ⚑ SSH deploy key with WRITE access installed at ~/.ssh/soverain2_deploy
#   ⚑ origin/main pushed from the dev mac (local main is ~196 commits ahead of a
#     never-pushed origin — the box CLONES, it does not receive the history any
#     other way)
#   ⚑ claude CLI authenticated (subscription or API key + budget cap)
#   ⚑ Codex CLI / Sol agent runtime installed (whatever runs sol-agent-prompt.md)
#   ⚑ local model endpoint (LM Studio / llama.cpp server) — needed from M5 (Mesmer/
#     Print/soverain-llm tissue), warn-only before that
set -euo pipefail

REPO_URL="${REPO_URL:-git@github.com:sarthakagrawal/soverain2.git}"   # SSH remote (fact)
SOL_CLONE="${SOL_CLONE:-$HOME/soverain2}"
REVIEW_CLONE="${REVIEW_CLONE:-$HOME/soverain2-review}"
DEPLOY_KEY="${DEPLOY_KEY:-$HOME/.ssh/soverain2_deploy}"
MODEL_ENDPOINT="${SOVERAIN_MODEL_ENDPOINT:-http://127.0.0.1:1234/v1}"
REVIEW_ONLY=0
[[ "${1:-}" == "--review-only" ]] && REVIEW_ONLY=1

ok()   { echo "  ✓ $1"; }
warn() { echo "  ⚠ $1" >&2; }
die()  { echo "  ✗ $1" >&2; echo "    → see SETUP_GUIDE.rn ${2:-}" >&2; exit 1; }

echo "== 1. Toolchain (verify; install hints on failure) =="
# bun 1.3+ — the harness runtime. Install: curl -fsSL https://bun.sh/install | bash
command -v bun >/dev/null || die "bun not found (curl -fsSL https://bun.sh/install | bash)" "§1"
BUN_V="$(bun --version)"
[[ "$(printf '%s\n' "1.3.0" "$BUN_V" | sort -V | head -1)" == "1.3.0" ]] || die "bun $BUN_V < 1.3" "§1"
ok "bun $BUN_V"
# node >= 24 — product runtime (dist smoke tests import under stock node)
command -v node >/dev/null || die "node not found (need >= 24; use nodesource or nvm)" "§1"
NODE_MAJOR="$(node --version | sed -E 's/^v([0-9]+).*/\1/')"
(( NODE_MAJOR >= 24 )) || die "node $(node --version) < 24" "§1"
ok "node $(node --version)"
# cargo — needed from M12 (Rust harkd + Landlock launcher); warn-only before that
command -v cargo >/dev/null && ok "cargo $(cargo --version | cut -d' ' -f2)" \
  || warn "cargo not found — required from M12 (rustup.rs); loop runs without it until then"
command -v git >/dev/null || die "git not found (apt install git)" "§1"
ok "git $(git --version | cut -d' ' -f3)"
# ⚑ claude CLI — human must install AND authenticate (SETUP_GUIDE §4)
command -v claude >/dev/null || die "claude CLI not found — install + authenticate" "§4"
ok "claude $(claude --version 2>/dev/null | head -1 || echo '(version unknown)')"

echo "== 2. Kernel / Landlock (matters at M12; advisory before) =="
KREL="$(uname -r)"
if [[ "$(printf '%s\n' "6.7" "${KREL%%-*}" | sort -V | head -1)" == "6.7" ]]; then
  ok "kernel $KREL (>= 6.7: Landlock ABI4 available)"
else
  warn "kernel $KREL < 6.7 — Landlock ABI4 (full file coverage) unavailable; M12 native enforcement degraded"
fi
grep -q landlock /sys/kernel/security/lsm 2>/dev/null \
  && ok "landlock LSM active" || warn "landlock not in /sys/kernel/security/lsm — enable lsm=…,landlock (M12 blocker)"
[[ -f /sys/fs/cgroup/cgroup.controllers ]] && ok "cgroup v2 unified hierarchy" || warn "cgroup v2 not detected (M12)"

echo "== 3. SSH deploy key + remote =="
# ⚑ key provisioned by the human with write access to the repo (SETUP_GUIDE §2)
[[ -f "$DEPLOY_KEY" ]] || die "deploy key missing at $DEPLOY_KEY" "§2"
chmod 600 "$DEPLOY_KEY"
mkdir -p ~/.ssh && chmod 700 ~/.ssh
if ! grep -q "Host github.com-soverain2" ~/.ssh/config 2>/dev/null; then
  cat >> ~/.ssh/config <<EOF

Host github.com-soverain2
  HostName github.com
  User git
  IdentityFile $DEPLOY_KEY
  IdentitiesOnly yes
EOF
  chmod 600 ~/.ssh/config
fi
ok "ssh config host alias github.com-soverain2"
CLONE_URL="${REPO_URL/github.com/github.com-soverain2}"
ssh -o BatchMode=yes -o StrictHostKeyChecking=accept-new -T git@github.com-soverain2 2>&1 \
  | grep -qi "successfully authenticated" || die "GitHub SSH auth failed with $DEPLOY_KEY" "§2"
ok "GitHub SSH auth"

clone_and_init() {  # $1 = target dir
  local dir="$1"
  if [[ ! -d "$dir/.git" ]]; then
    git clone "$CLONE_URL" "$dir" \
      || die "clone failed — has origin/main been pushed from the dev mac yet? (⚑ SETUP_GUIDE §3)" "§3"
  else
    git -C "$dir" fetch origin main
  fi
  ( cd "$dir"
    bun install --frozen-lockfile 2>/dev/null || bun install
    # Harness bootstrap: hooksPath, hook chmod, task DB, .subagent-config.json — idempotent.
    bun subagent/orchestrator-commands/init.ts >/dev/null
    [[ "$(git config core.hooksPath)" == *subagent/hooks* ]] || die "hooksPath not set after init.ts"
    chmod +x deploy/hetzner/*.sh 2>/dev/null || true )
  ok "$dir cloned + harness initialized"
}

if (( ! REVIEW_ONLY )); then
  echo "== 4. Sol executor clone =="
  clone_and_init "$SOL_CLONE"

  echo "== 5. SOVERAIN_HOME + env (idempotent block in ~/.profile) =="
  # Real per-user home so ~/.renown ~/.harkness ~/.writ ~/.sprint ~/.memore persist.
  if ! grep -q "SOVERAIN LOOP ENV" ~/.profile 2>/dev/null; then
    cat >> ~/.profile <<EOF
# >>> SOVERAIN LOOP ENV >>>
export SOVERAIN_HOME="\$HOME"
export SOVERAIN_MODEL_ENDPOINT="$MODEL_ENDPOINT"
# <<< SOVERAIN LOOP ENV <<<
EOF
  fi
  ok "SOVERAIN_HOME=\$HOME in ~/.profile"

  echo "== 6. Model endpoint (⚑ human-provisioned; needed from M5) =="
  curl -fsS --max-time 5 "$MODEL_ENDPOINT/models" >/dev/null 2>&1 \
    && ok "model endpoint answering at $MODEL_ENDPOINT" \
    || warn "no model endpoint at $MODEL_ENDPOINT — REQUIRED from M5 (SETUP_GUIDE §6)"
  command -v codex >/dev/null && ok "codex CLI present" \
    || warn "codex CLI not found — the Sol agent runtime is human-provisioned (SETUP_GUIDE §5)"

  echo "== 7. Sanity: parity demos (m0 + m1 must be green on this box) =="
  ( cd "$SOL_CLONE"
    bash checkpoints/m0-demo.sh >/tmp/m0-demo.log 2>&1 || die "m0-demo.sh FAILED — see /tmp/m0-demo.log; no parity with the mac host"
    ok "m0-demo green"
    bash checkpoints/m1-demo.sh >/tmp/m1-demo.log 2>&1 || die "m1-demo.sh FAILED — see /tmp/m1-demo.log"
    ok "m1-demo green" )
fi

echo "== 8. Reviewer clone (separate working tree — never Sol's) =="
clone_and_init "$REVIEW_CLONE"

echo
echo "Bootstrap complete. Next (SETUP_GUIDE §5): install the Fable review timer"
echo "(cron/systemd calling REVIEW_CLONE=$REVIEW_CLONE deploy/hetzner/fable-review.sh)"
echo "and start the Sol supervisor with deploy/hetzner/sol-agent-prompt.rn."
