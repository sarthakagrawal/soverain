# Analysis: `arrow-guardd` / `arrow-view` — Kernel-Mediated Zero-Copy Arrow Data Isolation

**Status:** experiment — survey suite 0 pass / 0 fail / 0 skip; 0 gates; 0 consumers; README present in survey, measured 2026-09-14T08:11:12.580Z at fd29d2450a96abc68a6fc98b1effeb649a35f818.

**Analyst:** Fable 5 · **Date:** 2026-07-17 · **Subject:** The single-host, root-daemon + unprivileged-client system described in the provided spec (Sections 1–6) and its Rust source.

---

## Bottom line up front

The system is a **local, single-host data-access broker**: a root daemon holds an Apache Arrow table in memory, authenticates each connecting local process by its **UNIX UID** (via `SO_PEERCRED`, which unprivileged processes genuinely cannot spoof), applies a hard-coded row/column policy, serializes the per-user slice into an anonymous in-memory file (`memfd`), and hands that file descriptor to the client over a Unix socket (`SCM_RIGHTS`). The client `mmap`s the descriptor and reads the data with no payload copy crossing the socket.

**The core idea is sound and the security primitive it rests on (kernel UID attestation) is real and strong.** But the implementation and the surrounding claims diverge in important ways:

- It is **genuinely zero-copy only at the handoff step.** The client immediately SHA-256-hashes the whole mapping and re-serializes it to JSON — both full linear reads/copies — so end-to-end it is not zero-copy.
- It **does not verify integrity**, despite the spec saying it does. The client computes a hash and prints it to stderr; nothing is ever compared, signed, or sealed.
- It is **not anonymization.** The row filter + column drop still emits `employee_id`, a direct identifier. Re-identification is trivial.
- The daemon contains a **serious file-descriptor double-close bug** (two owning handles to the same `memfd`), which is undefined behavior and, on Tokio's multi-threaded runtime, can close an unrelated live descriptor.
- The comparison call (`arrow::compute::eq_scalar(region_column, allowed_region)`) **does not match the pinned `arrow` 53 API** and, as written, almost certainly does not compile.
- The advertised **DoS protection is weak** — the semaphore caps concurrent *work* but does not gate `accept()`, so a connection flood still grows tasks, sockets, and `memfd`s without bound.

**One-line verdict:** a clean demonstration of a legitimately clever local-IPC pattern, wrapped in security/robustness claims the code does not deliver. Excellent as a reference/teaching artifact or the seed of an internal tool on a trusted host; **not** something to deploy as-is for anything privacy-, multi-tenant-, or compliance-sensitive.

---

## Where the spec's claims meet the code

| Spec claim | Reality in the code | Verdict |
|---|---|---|
| "Kernel attests identity via `SO_PEERCRED`… spoofing impossible for local unprivileged processes" | `stream.peer_cred()` returns the real UID; unprivileged processes cannot forge it | ✅ **True** (with caveats: root can impersonate; UIDs are ambiguous across user namespaces) |
| "True Zero-Copy IPC" | The `memfd` is shared via `SCM_RIGHTS` and `mmap`ped — no payload copy over the socket | ✅ **True at the handoff**, ❌ misleading end-to-end (client hashes + JSON-encodes the whole view) |
| Client "verifies its integrity" | Client SHA-256-hashes the mapping and prints it to stderr; no comparison, no reference value, no seal | ❌ **False** — the hash is decorative |
| Writes "the minimized view" (implying privacy/minimization) | Row filter + column projection; `employee_id` (direct identifier) is retained | ⚠️ **Row/column restriction, not anonymization** |
| "Defensive Rate Limiting… prevent local DoS attacks" | Semaphore(100) acquired *inside* each spawned task; `accept()` is never gated | ⚠️ **Partial** — caps concurrency, not connection/fd/memory growth |
| Master data at rest, `0600`, root-only | File perms are a deployment step; daemon runs as root and reads it once | ✅ **True**, but implies a root daemon as a hard requirement |
| `memfd` "anonymous, volatile" transfer | Correct use of `memfd_create` + `SCM_RIGHTS` | ✅ **True** (but not sealed → not immutable) |

---

## Reading order

1. **[01-what-it-does-and-does-not-do.md](01-what-it-does-and-does-not-do.md)** — a precise, verified inventory of capabilities and non-capabilities.
2. **[02-correctness-and-security.md](02-correctness-and-security.md)** — the double-close bug, the arrow-53 API mismatch, dead-code checks, the DoS gap, the security model (what `SO_PEERCRED` does and doesn't buy you), and a production punch-list.
3. **[03-use-cases.md](03-use-cases.md)** — the single best-fit use case, and the categories where deploying this would be a mistake, each with the specific reason.

---

## The shortest possible summary

> A root daemon shares row/column-restricted slices of an in-memory Arrow table with local processes, using the kernel's UID attestation as the auth boundary and a shared `memfd` for a genuinely copy-free handoff. The mechanism is elegant and the auth primitive is real. The privacy, integrity, and DoS-hardening claims are not backed by the code, and it carries a latent descriptor double-close bug. Use it on a trusted single host where the OS user is the security principal; do not use it as an anonymizer, a multi-tenant/app-level gate, or across containers or hosts.
