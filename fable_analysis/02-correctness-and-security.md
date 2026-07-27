# Correctness and security review

Findings are ordered by severity. Where I cannot compile or run the code, I say so and give my confidence.

---

## Correctness bugs

### 🔴 C1 — File-descriptor double-close in the daemon (serious)

```rust
let owned_memfd = memfd_create(&memfd_name, MemFdCreateFlag::empty())?;   // OwnedFd owns fd N
let mut mem_file = unsafe { File::from_raw_fd(owned_memfd.as_raw_fd()) };  // File ALSO owns fd N
...
sendmsg::<()>(socket_fd, &iov, &cmsgs, MsgFlags::empty(), None)?;
std::mem::drop(owned_memfd);   // close(N)  ← first close
// end of scope: `mem_file` is dropped here → close(N) AGAIN  ← second close
```

`memfd_create` returns an `OwnedFd` that owns descriptor *N*. `File::from_raw_fd(owned_memfd.as_raw_fd())` builds a `File` that *also* takes ownership of the **same** descriptor *N* (`as_raw_fd` does not consume the `OwnedFd`). There are now **two owning handles to one descriptor.**

At function exit both are dropped: the explicit `drop(owned_memfd)` closes *N*, then `mem_file`'s implicit drop closes *N* a second time.

**Why it matters:** double-close is undefined behavior. On Tokio's default **multi-threaded** runtime (`features = ["full"]`), between the two closes another worker thread handling another connection can call `memfd_create`/`accept` and be handed the just-freed descriptor number *N*. The second close then closes **an unrelated live descriptor** — someone else's client socket or `memfd` — causing silent data misrouting, truncated transfers, or dropped connections that are extremely hard to diagnose. Even single-threaded, it is at best a spurious `EBADF`.

The comment ("Explicitly retain ownership of the memfd until this point to ensure safe transmission") describes the opposite of what the code does — the explicit drop is what *creates* the second close.

**Fix:** have exactly one owner. E.g. consume the `OwnedFd` into the `File` (`let mut mem_file = File::from(owned_memfd);`) and delete the `mem::drop` line; or keep the `OwnedFd`, write through a borrowed handle, and never build a second owner; or `into_raw_fd()` the one you hand off. Confidence: **high.**

---

### 🔴 C2 — The `arrow` 53 comparison API is wrong (probably a compile error)

```rust
let filter_mask = arrow::compute::eq_scalar(region_column, allowed_region)?;
```

`region_column` is a `StringArray` and `allowed_region` is a `&str`. In `arrow` 53 there is **no `arrow::compute::eq_scalar` with this signature.** The historical scalar-comparison helpers were `PrimitiveArray`-only (`eq_scalar(&PrimitiveArray<T>, T::Native)`) or the string-specific `eq_utf8_scalar`, both **deprecated in the 46/47 kernel refactor** in favor of the `Datum`-based `cmp` module and removed around that era. The modern form is:

```rust
use arrow::array::StringArray;
use arrow::compute::kernels::cmp::eq;

let scalar = StringArray::new_scalar(allowed_region);        // a Datum
let filter_mask = eq(&region_column, &scalar)?;              // BooleanArray
```

As written the daemon **almost certainly does not compile** against `arrow = "53.0.0"`. Confidence: **high** that it is wrong for the pinned version; I cannot compile here to confirm the exact error text.

---

### 🟠 C3 — Missing `PermissionsExt` import (snippet-level)

```rust
std::fs::set_permissions(socket_path, std::fs::Permissions::from_mode(0o666))?;
```

`Permissions::from_mode` requires `use std::os::unix::fs::PermissionsExt;`, which is not shown. Likely an omission in the excerpt rather than a design flaw, but as printed it will not build. Confidence: **high** (that the trait must be in scope).

---

### 🟠 C4 — The client's "empty dataset" security check is dead code

```rust
if mmap.is_empty() {
    return Err("Access Denied: Server emitted an empty dataset view.".into());
}
```

An Arrow **stream** always begins with a schema message, so even a **zero-row** view produces a non-empty `memfd`. `mmap.is_empty()` is therefore essentially never true for anything this daemon sends. An unauthorized user (region `"None"`) receives a valid, zero-row stream and simply prints no JSON — the "Access Denied" branch never fires. The intended guard ("no rows ⇒ deny") is not implemented; to detect it you would inspect decoded batch row counts, not byte length. Confidence: **high.**

---

### 🟡 C5 — `rewind()` is a no-op for the consumer

```rust
mem_file.rewind()?;
```

The client reads the `memfd` via `mmap`, which ignores the file offset (it maps from offset 0 by size). The rewind changes nothing the client observes. Harmless, but it signals a mental model ("the reader continues from the file position") that does not match how the data is actually consumed. Confidence: **high.**

---

### 🟡 C6 — Silent truncation on decode error in the client

```rust
while let Some(Ok(batch)) = reader.next() {
    let mut json_writer = arrow_json::LineDelimitedWriter::new(&mut stdout);
    json_writer.write(&batch)?;
}
```

`while let Some(Ok(batch))` treats a **decode error identically to end-of-stream** — a corrupt or partial stream stops the loop silently with a success exit. A new `LineDelimitedWriter` is also constructed per batch and never `finish()`ed, which can drop the trailing newline. Both are robustness/observability issues, not crashes. Confidence: **high.**

---

## Security model

### What `SO_PEERCRED` genuinely buys you

The authentication claim is the strongest part of the design and is **substantially correct**: `peer_cred()` returns credentials the kernel recorded for the peer at connect time. An unprivileged local process **cannot** present a UID other than its own, so within a single, flat UID namespace this is a spoof-resistant identity. No user-space token, header, or handshake is involved, so there is no application-layer auth to forge or replay. ✅

### The caveats the spec omits

- **Root is unbounded.** Any process running as root (or with `CAP_SETUID`) can `setuid()` to any UID and thus assume any policy identity. "Spoofing impossible" holds only for *unprivileged* peers.
- **User namespaces / containers break the assumption.** `SO_PEERCRED` reports the UID **as translated into the daemon's user namespace.** Across containers with user-namespace remapping, two different tenants can appear as the same UID, or a UID can mean different principals in different namespaces. Running this daemon where clients live in separate user namespaces can silently grant one tenant another tenant's view. This is a **correctness-of-authorization** hazard, not a theoretical one.
- **UID is the *only* principal.** There is no notion of process integrity, binary identity, or capability — merely "which OS user." If multiple distinct trust levels share a UID (common for service accounts), they are indistinguishable.
- **The data is fully released on handoff.** Once a client holds the `memfd`, it can re-share the descriptor (itself via `SCM_RIGHTS`), copy the bytes anywhere, or persist them. That is inherent to handing out data, but it means the boundary is "who may *receive* a view," not "who may *ever see* these bytes."

### DoS hardening is weaker than advertised

```rust
let connection_gate = Arc::new(Semaphore::new(100));
loop {
    let (stream, _) = listener.accept().await?;   // never gated
    tokio::spawn(async move {
        let _permit = gate_clone.acquire().await.unwrap();  // gate is INSIDE the task
        ...
    });
}
```

The permit is acquired **after** the connection is accepted and a task is spawned. A flood of connections therefore still: accepts every socket (consuming a descriptor each), spawns an unbounded number of tasks, and parks the excess on `acquire()`. The 100-permit cap limits concurrent *view generation*, but not descriptor or task growth — so file-descriptor exhaustion and memory pressure remain reachable. To actually bound load, acquire the permit (or an `OwnedSemaphorePermit`) **before** `accept()`/`spawn`, or bound the accept loop directly. Confidence: **high.**

### Root attack surface (mostly fine, worth stating)

The daemon runs as root and parses `master.arrow` with the Arrow IPC reader. Because that file is root-owned `0600`, the parsed input is trusted, and the daemon parses **no** client-supplied bytes — so the client-facing attack surface is minimal. The residual risks are the DoS vectors above and the need to run a privileged long-lived process at all. Reasonable, but "root daemon" is a real deployment constraint, not a footnote.

---

## No memory ceiling

The full table is resident for the daemon's lifetime, and each request materializes a filtered copy plus an IPC-serialized copy in the `memfd`. Under concurrency this is several multiples of the view size simultaneously, with no cap. For large tables and many clients this is the most likely real-world failure mode after the descriptor bug.

---

## Production punch-list

If this were to be hardened into something deployable, in priority order:

1. **Fix the double-close (C1).** Non-negotiable — it is a latent, data-corrupting bug.
2. **Fix the comparison call (C2)** and confirm a clean `cargo build` against pinned deps.
3. **Gate `accept()` with the semaphore** (or an accept-time permit) so connection floods are actually bounded.
4. **Seal the `memfd`** (`MFD_ALLOW_SEALING` + `F_SEAL_WRITE|SHRINK|GROW`) so the client has a kernel-enforced immutable view — and make the integrity story real (compare against a value the daemon commits to, or drop the hash entirely rather than implying it verifies something).
5. **Externalize policy** (config/roles/groups) instead of hard-coded UIDs; decide explicitly what an unknown UID gets and enforce it as a *deny*, not an empty stream that looks like success.
6. **Bound memory** (per-request and aggregate) and add a data-reload path (file-watch or signal) so views are not frozen at startup.
7. **Add audit logging** of `(uid, view fingerprint, timestamp)` for every served view.
8. **Refuse to run where `SO_PEERCRED` is ambiguous** (detect user-namespace remapping) or document loudly that cross-namespace/container deployment is unsupported.
9. **Return a typed status byte** (allowed / empty / denied) in the protocol so the client can distinguish "no rows for you" from "you are not authorized."
