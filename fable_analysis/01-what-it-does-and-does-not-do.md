# What it does, and what it does not do

This is a precise inventory, separating **what the code actually does** (traced from the source) from **what the spec claims or implies but the code does not deliver.**

---

## 1. What it actually does (verified from the source)

### Daemon startup (`arrow-guardd`)

- **Loads the master dataset once, fully, into RAM.** It `mmap`s `/opt/secure_data/master.arrow`, reads it with the Arrow **File**-format reader (`FileReader`), and `concat_batches` collapses everything into a **single in-memory `RecordBatch`** held behind an `Arc<PolicyEngine>`. There is no streaming and no lazy loading — the whole table lives in the daemon's address space for its lifetime.
- **Binds a fixed Unix domain socket** at `/var/run/arrow-guard.sock`, removing any stale socket first, and `chmod`s it to `0666` (world read/write). Access control is therefore **not** enforced by socket permissions — anyone local can connect — it is enforced entirely by the per-connection UID policy.
- **Caps concurrency at 100** via a `tokio::sync::Semaphore`.
- Runs an `accept()` loop, spawning one Tokio task per accepted connection.

### Per-connection handling

For each client the daemon:

1. **Reads the peer's real UID** with `stream.peer_cred()` (Tokio's `SO_PEERCRED` wrapper). This is the sole authorization principal.
2. **Computes a per-UID view** (`generate_view`):
   - **Row-Level Security (RLS):** a hard-coded map `1001 → "North"`, `1002 → "South"`, everything else `→ "None"`. It builds a boolean mask where `region == allowed_region` and filters the batch.
   - **Column-Level Security (CLS):** a hard-coded projection. UID `1001` gets columns `[employee_id, department, region]` (salary and performance_score dropped). UID `1002` and all others get `[employee_id, department, region, performance_score]` (only salary dropped).
3. **Creates an anonymous `memfd`** (`memfd_create`, no flags) and writes the view into it in Arrow **Stream** format via `StreamWriter`.
4. **Passes the `memfd` to the client** with `sendmsg` + `SCM_RIGHTS`, alongside a single required protocol byte (`[1u8]`). The kernel duplicates the descriptor into the client's descriptor table.
5. Returns; the connection closes.

### Client (`arrow-view`)

1. Connects to the socket and blocks on `recvmsg`, extracting the passed descriptor from the `SCM_RIGHTS` control message (and wrapping it in an `OwnedFd` so it is closed on drop).
2. **`mmap`s the descriptor read-only** into its own address space — this is the zero-copy step; the client and daemon share the same physical pages.
3. **SHA-256-hashes the entire mapping** and prints the digest to **stderr** (labeled "Cryptographic State Hash").
4. **Decodes the Arrow stream** (`StreamReader`) and writes each batch to **stdout** as newline-delimited JSON.

### Properties that are genuinely delivered

- **Kernel UID attestation.** An unprivileged local process cannot present a UID other than its own. This is a real, strong, spoof-resistant local-authentication primitive. ✅
- **Zero-copy *handoff*.** No bytes of the payload are copied through the socket; the client maps the daemon's pages directly. ✅
- **In-memory-only transfer medium.** The `memfd` is anonymous and volatile; it never touches disk and disappears once all descriptors to it are closed. ✅
- **Correct format pairing.** Daemon writes Arrow *stream* format; client reads Arrow *stream* format. Master file is read as Arrow *file* format. Consistent. ✅
- **Minimal client-controlled attack surface.** The daemon never parses any client-supplied bytes — a client only connects and receives. The only client-influenced input is its own (unspoofable) UID and the act of connecting. ✅

---

## 2. What it does NOT do (despite the spec, or by omission)

### It does not verify integrity or authenticity

The spec says the client "verifies its integrity." The code computes a SHA-256 over the mapping and **prints it to stderr** — it is never compared to an expected value, there is no MAC or signature, and the `memfd` is not sealed. The hash proves only that *some* bytes were read; it is decorative. The narrative in Section 6 ("proving that genuine zero-copy binary layout processing occurred") is rhetorical, not a security property.

### It does not seal the shared memory

`memfd_create` is called with **no flags** (`MemFdCreateFlag::empty()`), so `MFD_ALLOW_SEALING` is absent and no `F_SEAL_WRITE`/`F_SEAL_SHRINK`/`F_SEAL_GROW` are applied. There is therefore **no kernel-enforced immutability** on the shared segment. (In this trust model the server is trusted and closes its handles, so this is less dangerous than in a hostile-sender scenario — but it means the client has no cryptographic or kernel guarantee that the view is stable or authentic.)

### It does not anonymize or minimize in any privacy sense

The output retains **`employee_id` — a direct identifier.** Row filtering + column dropping is *access restriction*, not de-identification. There is no masking, tokenization, generalization, k-anonymity, or differential privacy. Anyone receiving a view can re-identify every row. Treating this as "data minimization" for privacy/compliance purposes would be incorrect.

### It does not refresh the data

The master is read **once at startup**. There is no reload, no file-watch, no cache invalidation. Any change to `master.arrow` requires a daemon restart. Views are always as fresh as the last restart and no fresher.

### It does not scale identity or policy

Policy is **hard-coded to two UIDs.** Everyone else resolves to region `"None"` (an empty row set) with all-but-salary columns. There are no groups, roles, config files, or external policy source. Adding a user means editing and recompiling Rust.

### It does not bound memory

The full dataset lives in RAM, and each request additionally allocates a filtered copy (`filter_record_batch` materializes selected rows) plus an IPC-serialized copy in the `memfd`. With large views and up to 100 concurrent clients, memory can multiply well beyond one copy of the data. There is no memory ceiling.

### It does not robustly prevent DoS

The semaphore is acquired **inside** each spawned task, so `accept()` is never throttled. Under a connection flood the daemon still accepts every connection, spawns a task and holds a socket descriptor for each, and only gates the *work*. This can exhaust file descriptors and memory regardless of the 100-permit cap. (Details in [02-correctness-and-security.md](02-correctness-and-security.md).)

### Its "empty dataset" guard does not detect empty results

The client rejects only a **zero-byte** mapping (`mmap.is_empty()`). But an Arrow stream always contains a schema header even when the view has **zero rows**, so the mapping is never empty in practice. An unauthorized/`"None"` user therefore does **not** trip the "Access Denied" path — they simply receive a valid, zero-row stream and see no JSON lines. The guard is effectively dead code for the daemon's actual behavior.

### It is not portable and not distributed

`memfd_create` and `SO_PEERCRED` are **Linux-only**. There is no networking, no multi-host support, no remote clients — it is strictly one-host, one-kernel, local processes.

### It provides no audit, no encryption, no write path

There is no audit log (only `eprintln!` on error), no encryption at rest or of the socket, no key management, and the data path is read-only — clients cannot write back.

### It (as written) likely does not build

The comparison call and at least one probable missing import mean the source as printed almost certainly does not compile against the pinned dependencies. See [02-correctness-and-security.md](02-correctness-and-security.md).

---

## 3. The "zero-copy" claim, precisely

It is worth being exact, because "True Zero-Copy" is the headline:

- **Copy-free:** the transfer of the *view* from daemon to client. The pages are shared; nothing is serialized across the socket. ✅
- **Not copy-free:** (a) building the view in the daemon — `filter_record_batch` allocates new arrays, and `StreamWriter` serializes another copy into the `memfd`; (b) in the client, the SHA-256 pass reads every byte, and the JSON encoder produces a full second representation on stdout.

So the accurate phrasing is **"zero-copy inter-process handoff of a materialized view,"** not "zero-copy end-to-end." For the JSON-streaming workload actually shown, the copy avoided (one socket write of the view) is small next to the copies performed (filter + IPC-serialize + hash + JSON). The zero-copy design pays off only when clients **map and compute over the Arrow buffers in place** — which the sample client does not do.
