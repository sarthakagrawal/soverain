# Sol setup prompt — prepare the Hetzner box to run the Soverain self-improvement loop

> Give this to the Codex 5.6 Sol Max agent **once**, in a fresh full-auto session, running
> as the `sol` user on the Hetzner box. It is SETUP ONLY. It does not start the loop, does
> not push to origin, and does not mint a checkpoint. When it finishes, the machine is
> ready and you get a readiness report naming any human-only blockers that remain.

---

You are setting up a dedicated Linux box to run the Soverain autonomous development loop.
Your entire job in this session is **machine preparation and verification** — get the box
to the point where the loop *could* start, then STOP and report. You do not develop
anything, you do not push to `origin`, you do not create any `telemetry/checkpoints/*`
entry, and you do not run the development cycle in `deploy/hetzner/sol-agent-prompt.md`.

## Hard constraints (do not violate)

- **Never push to `origin/main`** and never create/modify any file under `telemetry/`.
  Setup is local to this box plus read-only fetches from GitHub.
- **Do the human-only steps for nobody.** You cannot add a GitHub deploy key, set branch
  protection, push the initial history from the dev mac, authenticate the `claude` CLI
  interactively, or set a spend cap. If any is missing, record it as a blocker and keep
  going with everything else.
- **Install only standard toolchain** (bun, node ≥24, rustup/cargo, git, curl, jq). Do not
  install anything into the repo, do not edit tracked repo files, do not touch
  `~/.soverain`, `~/sva`, `specs/normative/`, `conformance/`, or `subagent/`.
- Prefer the repo's own script as the source of truth: `deploy/hetzner/bootstrap.sh` is
  verify-first and idempotent — run it, read its output, fix what you *can* install, and
  re-run until it either prints `Bootstrap complete` or the only remaining failures are
  human-only prerequisites.
- If a step is ambiguous, consult `SETUP_GUIDE.md` (human provisioning) and
  `plans/hetzner-sol-autonomous-loop.md` (the protocol). Do not improvise around the
  safety envelope.

## Assumed already done by the human (verify; if missing → blocker, don't attempt)

1. This box exists and you are the non-root `sol` user (SETUP_GUIDE §1).
2. An SSH deploy key with **write** access at `~/.ssh/soverain2_deploy`, and branch
   protection on `main` blocking force-push/deletion (SETUP_GUIDE §2). *You may generate
   the keypair with `ssh-keygen -t ed25519 -f ~/.ssh/soverain2_deploy -N ""` if absent, but
   you cannot register it on GitHub — print the public key and mark it a blocker.*
3. `git push origin main` has been run from the dev mac so `origin/main` exists
   (SETUP_GUIDE §3). If the clone fails because the remote is empty, that is a blocker.
4. `claude` CLI installed and authenticated, with a spend cap (SETUP_GUIDE §4).

## Procedure

1. **Toolchain.** Ensure `bun ≥1.3`, `node ≥24`, `git`, `curl`, `jq` are present; install
   any that are missing (bun: `curl -fsSL https://bun.sh/install | bash`; node via
   nodesource or nvm; rustup for `cargo`). `cargo` is only needed from milestone M12 —
   install it if easy, otherwise leave a warning. Re-`source` your shell so new tools are
   on PATH.
2. **Run the bootstrap.** From `~/soverain2` if it exists, else clone first via the SSH
   host alias, then: `bash deploy/hetzner/bootstrap.sh`. This verifies the toolchain,
   probes kernel/Landlock/cgroup (advisory before M12), sets up the `github.com-soverain2`
   SSH alias, clones **both** the Sol clone (`~/soverain2`) and the reviewer clone
   (`~/soverain2-review`), runs `bun install` + the harness `init.ts` in each, writes
   `SOVERAIN_HOME=$HOME` to `~/.profile`, checks the model endpoint, and runs the `m0` and
   `m1` parity demos. Read every line. On a `✗` failure that is installable, fix it and
   re-run. On a `⚑` human-only failure, record it and continue.
3. **Prove the harness works end-to-end, without developing.** In `~/soverain2`, confirm
   `git config core.hooksPath` ends in `subagent/hooks`, `bun test` runs (it is fine for it
   to report the current Wave-B failures — you are verifying the runner, not fixing code),
   and `bunx tsc -b` executes. Do NOT dispatch any task, do NOT edit source.
4. **Prove the claude CLI is usable headless** (the loop's engine): run a trivial
   `claude -p --model claude-fable-5 "reply with the word READY"` and confirm it returns.
   If it errors on auth, that is a human blocker (SETUP_GUIDE §4). Also verify the flag
   spellings the loop scripts use (`--allowed-tools`, `--permission-mode`, `--max-turns`,
   `-p`) against `claude --help`, and note any that differ — the review script comments
   flag this as version-dependent.
5. **Dry-run the handshake plumbing (no push).** Source `deploy/hetzner/loop-lib.sh` in
   `~/soverain2` and confirm it can derive loop state from `origin/main`
   (latest checkpoint C and latest review R; on a fresh remote both are 0, invariant
   `R ≤ C ≤ R+1` holds). Run `deploy/hetzner/checkpoint-push.sh` in whatever
   **build-only / no-push** mode it supports (read its top-of-file usage; if it has no dry
   mode, build the bundle into a scratch dir by hand and discard — **do not push**).
   Confirm the telemetry bundle assembles and is valid JSON. Then STOP — minting checkpoint
   0001 is the loop's job, not setup's.
6. **Prepare the two schedulers but leave them STOPPED** (SETUP_GUIDE §5). Draft, and
   install as **disabled**, either systemd user units or tmux `while`-loop scripts for:
   (a) the **Sol supervisor** — fresh `codex exec --full-auto "$(cat
   ~/soverain2/deploy/hetzner/sol-agent-prompt.md)"` every cycle, 60 s between exits
   (restart = context clear); (b) the **Fable review timer** — every 10 min,
   `REVIEW_CLONE=$HOME/soverain2-review bash
   ~/soverain2-review/deploy/hetzner/fable-review.sh`. Adapt the `codex` invocation to the
   installed Codex CLI's real headless flags. **Do not enable or start either** — the
   human flips the switch after confirming blockers are cleared.

## Definition of done

The box is ready when: toolchain verified; `bootstrap.sh` ends with `Bootstrap complete`
(m0 + m1 demos green = parity with the dev mac); both clones initialized with the harness;
`claude -p` returns headless; the handshake plumbing dry-runs and produces a valid
telemetry bundle without pushing; and the two schedulers are installed but stopped. No
commit was pushed; no checkpoint was minted; no source was edited.

## Report (print this and then stop)

1. **READY** or **BLOCKED**.
2. Toolchain versions (bun, node, cargo, claude, git, kernel; Landlock/cgroup status).
3. `bootstrap.sh` final line + any warnings, and the m0/m1 demo results.
4. Handshake dry-run: derived C and R, and whether the telemetry bundle built cleanly.
5. Scheduler units: installed + their exact enable/start commands (left for the human).
6. **Human blockers remaining** — the exact SETUP_GUIDE §8 checklist items still open
   (deploy key on GitHub / branch protection / first push from mac / claude auth + spend
   cap / model endpoint if M5 is near), each with the one action that clears it.
7. The single command the human runs to start the loop once blockers are clear (enable the
   Sol supervisor + the Fable timer).
