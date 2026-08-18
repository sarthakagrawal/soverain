# One-clone Linux Soverain builder

This directory turns the canonical `soverain2` repository into a complete Linux build host. It does not create a second Soverain repository, publish a package, select a dependency version, or activate an authority. The only remote clone is `/srv/soverain2`; agent candidates are temporary snapshots with a new local baseline commit, no remote, and no authority role.

## What the bootstrap installs

- Ubuntu/Debian build packages, rootless Podman, Git, and the native compiler toolchain.
- Checksum-pinned Node 24.16.0 plus integrity-pinned Bun 1.3.10 and Codex CLI 0.145.0 on Linux x86-64 or ARM64.
- The Fleet Fabric's distinct human, agent, builder, and runtime identities and its Linux verification image.
- A machine-wide Codex requirements policy that disables multi-agent mode, plugins, apps, MCP servers, browser/computer use, web search, hooks, remote control, and command network access.
- A root-owned native launcher that accepts only a job identifier and supplies the exact `gpt-5.6-sol` model, `xhigh` reasoning effort, OpenAI provider, workspace sandbox, ephemeral state, and noninteractive approval policy. Callers cannot pass a model or provider argument.
- A host-encrypted `systemd-creds` secret; an anonymous-pipe broker that decrypts, drops permanently to the non-login agent identity, and closes the pipe before Codex starts; separate hardened units for Codex, credential-free/private-network verification, and root orchestration; job receipts; and a build-host doctor. Candidate code never receives a credential path or credential environment variable.

“Only Codex 5.6 agents” means every AI process launched by this system is the pinned Codex 5.6 Sol process. Git, the package manager, compiler, test runner, systemd, and Podman remain deterministic non-AI processes. Multi-agent execution is disabled rather than silently selecting cheaper models for subagents.

OpenAI documents API-key authentication as the recommended path for programmatic Codex CLI workflows. It also documents that managed model settings are defaults an explicit CLI choice can override. Consequently, model exclusivity is enforced at the root-owned launch boundary, while `requirements.toml` enforces the security settings it supports. See the official [Codex CLI](https://developers.openai.com/codex/cli), [authentication](https://developers.openai.com/codex/auth), [managed configuration](https://learn.chatgpt.com/docs/enterprise/managed-configuration), and [GPT-5.6 model guidance](https://developers.openai.com/api/docs/guides/model-guidance?model=gpt-5.6).

## Fresh-server command

The two unavoidable inputs are Git access for the initial clone and an OpenAI API key authorized to use `gpt-5.6-sol`. On a fresh Ubuntu or Debian system with systemd:

```bash
sudo install -d -o "$(id -u)" -g "$(id -g)" -m 0750 /srv/soverain2
git clone <CANONICAL-SOVERAIN2-REMOTE> /srv/soverain2
printf '%s' "$OPENAI_API_KEY" | sudo /srv/soverain2/bootstrap-linux.sh --credential-stdin
```

The bootstrap fails closed unless the clone resolves exactly to `/srv/soverain2`, is clean, and contains this policy. It reads the credential before package installation, encrypts it to the host with `systemd-creds`, removes the plaintext temporary file, installs the host, builds the verifier image, runs the build doctor, and launches one complete Codex 5.6 build job. The command exits nonzero if provisioning, the agent, protected-diff enforcement, `bun test`, the TypeScript composite build, or any Node source–`dist` smoke check fails.

Use `--skip-initial-build` only when provisioning must finish before the first billable model call. If an encrypted credential already exists, an idempotent rerun does not require `--credential-stdin`. `--job ID` selects the initial job identifier.

## Later build jobs

The default build prompt is root-owned. A human operator may submit it again or copy in a task-specific prompt:

```bash
sudo soverain-build-submit --wait
sudo soverain-build-submit --wait --job renown-index-fix --prompt /root/renown-index-fix.md
```

Each job produces:

- `/var/lib/soverain-build/jobs/<job>/request.json`: authority commit/tree, isolated candidate baseline, exact model/effort, CLI version and package-tree digest, and prompt digest;
- `output/events.jsonl` and `output/final.md`: Codex event stream and final report;
- `output/agent-diff.json`: changed paths plus the protected/control-surface decision;
- `output/bun-test.log`, `output/typescript-build.log`, and `output/node-smoke.log`: independent acceptance evidence;
- `result.json`: systemd result and exit status.

The candidate lives at `/var/lib/soverain-build/candidates/<job>` beneath a root-owned parent the agent cannot rename. It has no Git remote and is never exposed through `SOVERAIN2_ROOT`. Nothing automatically applies its changes to `/srv/soverain2`; later review and the existing Fleet promotion broker remain mandatory. `/srv/soverain-candidates` remains reserved for separately reviewed Fleet promotion candidates.

Run `sudo soverain-build-doctor` to recheck tool versions, unit policy, identities, rootless Podman, installed-file digests, repository cleanliness, and the agent-control surface.

## Deliberate human gates

Bootstrap never edits or ratifies the protected-surface manifest, signer policy, canonical types, package exports, or authority pointer. It never installs a FIDO public key and never promotes a candidate. Those are separate human-only actions by design. Until they are completed, this host can build and produce evidence but cannot activate a Soverain fleet epoch.

To upgrade Node, Bun, or Codex, a human must update `versions.env` and every architecture-specific integrity value, review the launcher and policy compatibility, rerun the tests, and deploy the resulting clean repository epoch. Floating `latest` installs and in-place Codex self-updates are disabled.
