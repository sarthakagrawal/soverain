# Renown local AI deployment

This directory is the deployment contract for `certified-linux`. It is not an
installer. Replace every `@PLACEHOLDER@`, review the resulting paths and UIDs,
and install the files as root. Leaving any step incomplete is expected to make
the extension report certified mode as unavailable.

## Trust boundary

The certified claim is conditional on the exact Linux kernel and signed native
test attestation, root-owned deployment files, three separate non-root service
UIDs, owner-only systemd sockets, the Mac witness, Git, the Renown parser and
transaction code, the VS Code clean-buffer attestation, LM Studio's local
server, and the Mac/Linux operating systems. It guarantees that broker-mediated
corpus disclosure is limited to the selected committed `.rn` fragments and that
the only machine publication operation is a provenance-tagged byte insertion.
It cannot erase bytes already disclosed to the model or survive a compromised
kernel, administrator, firmware, or all audit witnesses.

`local-preview` does not use this deployment and is not certified.

The native Harkness worker is an exact byte-release relay, not LM Studio and
not a model sandbox. LM Studio stays on the Mac and is part of the trusted base.
The Linux controls prove the relay's filesystem, process, descriptor, network,
resource, and revocation state; they do not erase information from the model or
make claims about a compromised Mac, Linux kernel, administrator, or firmware.

## Required identities and sockets

Create three locked, non-root accounts with distinct numeric UIDs:
`renown-agent`, `renown-apply`, and `renown-audit`. The VS Code Remote SSH user
is a fourth identity. Do not put these accounts in a shared writable group.

Install `tmpfiles.d/renown.conf`, then run `systemd-tmpfiles --create`. Install
the four socket units and three service units. The socket units, not the
daemons, create the IPC endpoints:

| Socket | inode owner | receiving service |
|---|---|---|
| `agentd.sock` | VS Code user | `renown-agent` |
| `applyd.sock` | `renown-agent` | `renown-apply` |
| `audit-agent.sock` | `renown-agent` | `renown-audit` |
| `audit-apply.sock` | `renown-apply` | `renown-audit` |

Each socket is mode `0600` in a canonical root-owned, non-writable directory.
At startup, `@soverain/renown-secure-ipc` requires PID 1 supervision, exact
`LISTEN_PID`/`LISTEN_FDS`/`LISTEN_FDNAMES`, distinct client/service UIDs, a
socket inode match between fd and path, and those ownership/mode properties.
The daemons cannot opt into a raw inherited descriptor.

Enable both audit sockets before either client can activate `renown-auditd`.
The audit process owns one log/key and serves both already-open descriptors,
so there is no multi-process race on the chain.

## Keys and state

Create each secret with a cryptographic random generator, set mode `0600`, and
make only its owning service UID able to traverse its parent directory.

- `renown-agent`: 32-byte checkpoint and commitment keys; Ed25519 Written
  private key; encrypted checkpoints.
- `renown-apply`: 32-byte approval key and approval ledger; only the Written
  public key.
- `renown-audit`: 32-byte audit-chain key, Mac-witness transport key, and only
  the witness public key; append-only audit log; durable content-addressed
  access-receipt root.
- Mac witness: Ed25519 witness private key, matching transport key, and witness
  log. Neither private key nor the audit-chain key belongs in another service.
- Root/operator: native-deployment attestation private key, kept offline after
  signing. Linux receives only its public key and the signed attestation.

Copy the three `*.env.example` files to `/etc/renown`, substitute exact values,
and make each file readable only by the corresponding service. The LM Studio
token exists only in `agentd.env`; never commit or print it. The `identityPaths`
array is a complete inventory of the files that constitute future agent state,
including a `soul.md` if you choose to use one. Symlinks, omitted files, extra
files, and unsafe permissions fail checkpoint creation.

`RENOWN_IDENTITY_ROOT` must be a disjoint directory outside both the repository
and corpus, and it must not be beneath any user's home directory. All three
services set `ProtectHome=yes`. The agent service receives a read-only
repository mount and a writable identity root; only `renown-apply` receives
repository write access. This separation is mandatory even if keeping agent
state inside the Renown repository would be more convenient.

`RENOWN_AUDIT_RECEIPT_ROOT` must be an audit-owned mode-`0700` directory on
durable storage. Each disclosure receipt file is mode `0600`, contains only
committed path/range/digest metadata, and is fsynced with its directory before
the disclosure challenge is returned. `audit.status` verifies every receipt
referenced by the chain and returns certification state plus this access
inventory. A missing, extra, malformed, misowned, or digest-mismatched receipt
is a certification failure; never reconstruct one from memory or plaintext.

## Native certification

Build `packages/harkness-native` in release mode and install the binary
root-owned and non-writable. The production kernel must expose Landlock ABI 10
or newer and delegated cgroup v2 controls at `/sys/fs/cgroup/renown`.

Run `packages/harkness-native/scripts/issue-deployment-attestation.ts` as root
on that exact machine with these environment variables:

```text
RENOWN_NATIVE_BINARY
RENOWN_NATIVE_ATTESTATION_PRIVATE_KEY_FILE
RENOWN_NATIVE_ATTESTATION_OUTPUT
RENOWN_NATIVE_DEPLOYMENT_ID
RENOWN_NATIVE_TEST_UID
RENOWN_NATIVE_TEST_GID
RENOWN_NATIVE_ATTESTATION_DAYS (1-90, default 30)
```

The issuer first runs the root-only escape and revocation suite. It signs the
binary digest, kernel release, worker UID, Landlock ABI, suite digest,
capabilities, and expiry only after that suite passes. `renown-agentd` checks
the root-owned signature, current binary, current kernel, UID, live probe, and
expiry before every certified operation. Re-run and re-sign after a kernel,
native binary, cgroup policy, or containment change.

## Mac services and independent tunnels

LM Studio must listen only on authenticated `127.0.0.1:1234`, with CORS and MCP
disabled, and expose exact aliases `local-math` and `local-writer`. Install the
two SSH hosts from `macos/ssh-config.example` and their separate launch agents.
The LM tunnel logs in as `renown-agent`; the witness tunnel logs in as
`renown-audit`. Restrict each SSH key server-side to its one Unix
`RemoteForward`, no shell, no PTY, no agent/X11 forwarding, and no TCP listen.

The primary VS Code Remote SSH connection is not edited and must not use
`ExitOnForwardFailure`. Tunnel loss disables only AI. Never expose TCP port
1234 on Linux or Tailscale.

Run the Mac witness daemon from its launchd template under an ordinary account
whose private state directory is mode `0700`. Its authenticated health response
is challenged during every certified status check. Every audit record is
fsynced before a separately signed witness acknowledgement is accepted.

## Activation and recovery

Enable all socket units, then start the two tunnels. Set VS Code
`renown.ai.mode` to `certified-linux` only after `Renown AI: Show Session Audit`
reports all seven prerequisites true. No mode falls back.

The audit view is evidence, not a containment switch. Check its prerequisite
booleans, signed native evidence, quarantine state, and access-receipt inventory
before each new scope. Do not interpret an old green status as authority after
HEAD, kernel, binary, deployment, policy, scope, witness, tunnel, or editor
state changes.

If a receipt, chain, witness, cgroup, socket, signature, or restore check fails,
stop all Renown services and preserve the audit/provenance/Git evidence. Rotate
keys and create a new session genesis. If kernel or administrator compromise is
plausible, reimage the Linux host and re-attest it; identity checkpoint restore
does not repair a compromised trusted base.
