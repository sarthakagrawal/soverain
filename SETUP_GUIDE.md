# SETUP_GUIDE — human provisioning for the Hetzner autonomous loop

Everything in this file is a **human-only** step: secrets, hardware, accounts, and the
kill switch. The agents cannot and must not do any of it. Design:
`plans/hetzner-sol-autonomous-loop.md`. Machine prep after these steps:
`deploy/hetzner/bootstrap.sh`.

## 1. The Hetzner box

- One dedicated Linux server or VM. Recommended: Hetzner CCX/CPX class, ≥8 vCPU /
  ≥16 GB RAM / ≥160 GB disk (bun test + 3 concurrent Opus executors + a local model
  endpoint are the load), **Ubuntu 24.04 LTS** (kernel 6.8 → Landlock ABI4 ✓,
  cgroup v2 ✓).
- A non-root user (e.g. `sol`) with SSH access for you. The loop runs entirely as this
  user; `SOVERAIN_HOME` is its real home so the five primitive DBs persist.
- If the kernel cmdline lacks landlock: add `lsm=landlock,lockdown,yama,integrity,apparmor`
  and reboot (only matters at M12; bootstrap warns).

## 2. GitHub write access (deploy key)

- Generate on the box (or locally and copy): `ssh-keygen -t ed25519 -f ~/.ssh/soverain2_deploy -N ""`.
- Add the public key to `github.com/sarthakagrawal/soverain2` as a **deploy key with
  write access** (Settings → Deploy keys → Allow write access). One key can serve both
  clones; a second read-write key for the review host is nicer for audit (distinct
  pushers) but optional.
- Branch protection on `main`: **block force pushes and deletions; no other
  restrictions** (both agents must push directly; required-review settings would break
  the bus).

## 3. First push of `main` (from the dev mac)

Local `main` is ~196 commits ahead of a never-pushed `origin/main`. Before anything on
the box works: from `~/dev/soverain2` on the mac, `git push origin main`. Confirm the
GitHub repo shows the current HEAD. The box only ever clones/fetches/pushes after this.
Note: the task DB (`subagent_tasks.sqlite`) and `.worktrees/` are untracked — the box
starts with a fresh task DB, which is correct (attempt history is per-host; telemetry
bundles carry the record).

## 4. Claude access + budget (the loop's spend)

- Install the `claude` CLI on the box and authenticate (interactive login once, as the
  `sol` user). If using an API key: set a **hard monthly spend cap** in the Anthropic
  console — this is the loop's outer budget; the in-loop caps (40 dispatches / 12 h per
  cycle) are governors, not billing controls.
- The review host (if separate) needs the same: `claude` CLI authenticated, able to run
  `claude -p --model claude-fable-5`.

## 5. The Sol agent runtime + the two schedulers

- Install the **Codex CLI** (5.6 Sol Max) on the box as the `sol` user.
- **Sol supervisor** — restart-per-cycle is the context-clear mechanism. A minimal
  systemd unit (or tmux + `while` loop) that runs, forever:
  `codex exec --full-auto "$(cat ~/soverain2/deploy/hetzner/sol-agent-prompt.md)"`,
  sleeping 60 s between exits. (Adapt the invocation to the Codex CLI's actual
  headless flags; the contract is only: fresh session, that prompt, repo cwd.)
- **Fable timer** — on the review host (may be the same box, may be your mac, may be a
  second small VM): cron/systemd every 10 minutes:
  `REVIEW_CLONE=$HOME/soverain2-review bash $HOME/soverain2-review/deploy/hetzner/fable-review.sh`.
  It no-ops unless a checkpoint is waiting.

## 6. Local model endpoint (needed from M5, not day one)

LM Studio headless or `llama.cpp` server on the box, OpenAI-compatible API at
`http://127.0.0.1:1234/v1` (or set `SOVERAIN_MODEL_ENDPOINT`). Feeds Mesmer/Print/
soverain-llm tissue from M5/M10/M11. Pick and pin a model; note it in DECISIONS.md when
first used.

## 7. Kill switch and interventions

- **Stop everything**: from any clone,
  `echo halted > deploy/hetzner/KILL && git add deploy/hetzner/KILL && git commit -m "chore(loop): kill switch" && git push origin main`.
  Both sides stop at their next fetch (≤5 min for a polling Sol; before the next
  dispatch mid-cycle). Resume: `git rm deploy/hetzner/KILL`, commit, push.
- **Fable never reviewed** (Sol stalled >48 h): check the review host timer; run
  `fable-review.sh` by hand; it is idempotent.
- **Protocol corrupt (exit 6 anywhere)**: someone pushed out of turn or force-pushed.
  Inspect `git log origin/main`, restore the R ≤ C ≤ R+1 invariant by adding the
  missing marker file (never by rewriting history), push.
- **Handoff checkpoints** (`phase: handoff-needed`): read
  `telemetry/checkpoints/NNNN/HANDOFF.md`, do the items, then let Fable's review
  release the loop.

## 8. What I need back from you (checklist)

- [ ] Box provisioned (§1) — hostname/IP + the `sol` user credentials
- [ ] Deploy key(s) added with write access (§2); branch protection set
- [ ] `git push origin main` done from the mac (§3)
- [ ] `claude` CLI authenticated on box (+ review host); spend cap set (§4) — tell me the cap
- [ ] Codex CLI installed; supervisor unit + Fable timer installed (§5)
- [ ] Model endpoint running or explicitly deferred to M5 entry (§6)
- [ ] You have run `bash deploy/hetzner/bootstrap.sh` and it ended with
      "Bootstrap complete" (m0/m1 demos green = parity with the mac)

When all boxes are ticked, the first Sol session will execute `plans/wave-b-finish.md`
(close Wave B, enter D1) and mint checkpoint 0001.
