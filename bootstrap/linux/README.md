# Account-authenticated Linux Fleet builder

This directory turns the canonical `/srv/soverain2` checkout into a complete Linux Fleet build host. It creates no second authority, publishes no package, and activates no candidate. Build candidates are disposable snapshots with a local baseline commit and no remote.

## Authentication and execution boundary

The bootstrap uses an existing Codex ChatGPT login, not an API key. `--account-auth-source` must name a regular, non-symlink, root-owned `0600` file. Before copying anything, the bootstrap runs `codex login status` with that cache and requires `Logged in using ChatGPT`. It installs the cache as `/var/lib/soverain-build/codex-home/auth.json`, owned only by the non-login `soverain-agent`, without printing or logging its contents. This follows the official [Codex headless authentication-cache guidance](https://learn.chatgpt.com/docs/auth); the cache must be treated like a password.

Codex CLI 0.145.0 is checksum/integrity pinned and launched with `gpt-5.6-sol`, `xhigh` reasoning, `approval_policy="never"`, and `--dangerously-bypass-approvals-and-sandbox`. Full command access is intentional, but it begins only after systemd has selected the unprivileged `soverain-agent`, removed capabilities and supplementary groups, enabled `NoNewPrivileges`, and constructed a strict filesystem namespace. The agent can modify its candidate, job output, private temporary directory, Codex state, and its own account cache. It cannot access `/srv/soverain2`, `/root`, old Soverain storage, Fleet promotion state, systemd control paths, host credential stores, or container sockets.

Because Codex's command sandbox is disabled, commands inside this service boundary can potentially inspect the service account cache and use the service's network connection. That is an explicitly accepted temporary risk until native Landlock enforcement replaces this boundary.

## Automatic host audit and quarantine

`soverain-host-audit` runs before and after Fleet installation and before every build submission. It directly queries `origin/main` with `git ls-remote`; cached remote-tracking refs never establish freshness. Its secret-free JSON report inventories:

- authority commit/tree, cleanliness, sanitized remote metadata, and the directly queried remote commit;
- Codex binaries and hashes, ChatGPT auth file metadata/hash/status, and root Codex configuration state;
- matching processes, listeners, tmux/mosh counts, cron metadata, systemd/failed units, legacy identities, and legacy storage metadata;
- blockers, warnings, exact remediations, and hashes needed to reproduce the decision.

With `--remediate`, it masks inactive Sol/Fable/steward units, resets failed transient verifier state, and replaces an unrestricted root Codex configuration with a read-only/on-request configuration after preserving the original in `/var/lib/soverain-host-audit/quarantine`. It never removes the root ChatGPT cache, stops tmux/mosh, or moves/deletes legacy data. Any active legacy agent, active conflicting unit, dirty/stale authority, failed remote query, or invalid auth cache is a blocker.

## Minimal server invocation

The protected governance commit must already be human-signed and pushed. On a server whose root Codex CLI is logged in through ChatGPT:

```bash
git clone <CANONICAL-SOVERAIN2-REMOTE> /srv/soverain2
sudo /srv/soverain2/bootstrap-linux.sh \
  --account-auth-source /root/.codex/auth.json
```

That single bootstrap invocation audits and quarantines legacy state, verifies the clone directly against GitHub, installs the pinned toolchain and Fleet identities, copies the account cache, builds the rootless verifier image, runs the outer-boundary write canary, performs the post-install audit and doctor, and launches one complete account-authenticated Codex build.

Use `--skip-initial-build` only to provision without the first model call. On an idempotent rerun, the already-installed account cache may be used without repeating `--account-auth-source`. `--job ID` selects the initial job identifier.

## Evidence and later jobs

Run later jobs with:

```bash
sudo soverain-build-submit --wait
sudo soverain-build-submit --wait --job renown-index-fix --prompt /root/renown-index-fix.md
```

Each request receipt records the authority commit/tree, candidate baseline, exact model/effort and CLI/package digest, prompt digest, `authMode: "chatgpt-account"`, and the SHA-256 digest of the audit report that admitted the job. Output includes the Codex event stream/final message, protected-diff evidence, the full Bun test log, TypeScript composite-build log, Node source/dist smoke checks, and the final systemd result.

The deterministic `soverain-build-boundary-canary.service` uses the same outer restrictions as Codex. It proves candidate and private `/tmp` writes succeed while attempted writes to the authority, root home, old runtime, systemd units, host credentials, and promotion paths fail. The initial build separately proves the pinned Codex process can make a successful model call through the ChatGPT account. `sudo soverain-build-doctor` rechecks those results, direct remote freshness, authentication, installed-file digests, unit policy, identities, rootless Podman, masked legacy units, and repository cleanliness.

Nothing applies a candidate to `/srv/soverain2`. Protected-surface approval, signing, activation, and promotion remain separate human-governed operations.
