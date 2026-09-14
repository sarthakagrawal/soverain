# `arrow-guardd` / `arrow-view` architecture and code review

**Status:** experiment — survey suite 0 pass / 0 fail / 0 skip; 0 gates; 0 consumers; README present in survey, measured 2026-09-14T08:11:12.580Z at fd29d2450a96abc68a6fc98b1effeb649a35f818.

## Executive verdict

The underlying pattern is legitimate: a trusted local broker can authenticate a Unix-domain-socket peer with kernel-supplied credentials, derive a least-privilege Arrow view, place that view in a `memfd`, and pass the descriptor with `SCM_RIGHTS`. This can be an efficient way to distribute **already-materialized, immutable, local-only views** without named temporary files or copying the entire payload through a socket.

The submitted implementation is not deployable as written:

- It does not build against the declared dependencies. There are at least five independent compile errors.
- After the compile errors are repaired, the daemon violates file-descriptor ownership rules and can double-close/reuse a descriptor in a multithreaded root process.
- Unknown UIDs are not denied. They receive a valid Arrow view for rows whose region is the literal string `"None"`, including `performance_score`, or at minimum receive the projected schema.
- The transferred `memfd` is writable and unsealed. The client, or anyone to whom it passes the descriptor, can mutate or truncate it.
- The SHA-256 value is a fingerprint, not an integrity verification. There is no trusted value, MAC, signature, or authenticated manifest to compare it with.
- The system is not “entirely within kernel space,” is not end-to-end zero-copy, and is not actually streaming. Most of the important work and several full-payload copies occur in user space.
- The semaphore does not provide the claimed denial-of-service defense. The daemon can accept and spawn an unbounded number of waiting tasks, while CPU-heavy synchronous work blocks Tokio workers.

The right label is therefore: **promising single-host data-broker prototype, not a production security boundary in its current form**.

## Scope and confidence

The workspace contains no Rust project or implementation files; the reviewed implementation is the code embedded in the supplied specification. The parent repository README was already modified by the user and was not changed.

The local environment has no `cargo` or `rustc`, so this is a source/API audit rather than a local `cargo check`. The compile findings were checked against the published source for Arrow 53.0.0, Nix 0.29.0, Tokio 1.38.0, the Rust descriptor-ownership contract, and Linux manual pages. The relevant primary sources are linked at the end.

## What the code actually does

### Daemon startup

Assuming the compile errors are corrected, `arrow-guardd` does the following:

1. Runs with whatever authority launched it; the deployment instructions launch it as root.
2. Unconditionally tries to remove `/var/run/arrow-guard.sock`, ignoring the result.
3. Binds a pathname Unix stream socket at that path and changes its mode to `0666`, allowing every local process that can traverse the parent directory to connect.
4. Opens `/opt/secure_data/master.arrow` and memory-maps the file.
5. Uses Arrow's IPC **file** reader to parse all record batches.
6. Concatenates all batches into one `RecordBatch` and retains it behind an `Arc<PolicyEngine>`.
7. Listens forever. Every accepted socket is put in a spawned Tokio task. That task waits for a semaphore permit and then performs the complete request synchronously.

“Map the master once” is only partly descriptive. The file is mapped once, but Arrow's reader reads record-batch bodies into newly allocated buffers, and `concat_batches` constructs another combined batch. The daemon retains the mapping as well as the combined in-memory representation for the lifetime of the accept loop. Peak startup memory can therefore be materially larger than the source file.

The daemon never reloads the master. A replacement or modification of `master.arrow` is invisible until daemon restart.

### Per-connection daemon behavior

For each connection, the daemon:

1. Calls Tokio's `peer_cred()`, which uses Linux `SO_PEERCRED`, and reads only the numeric UID.
2. Maps the UID to a region string:
   - UID `1001` -> `North`
   - UID `1002` -> `South`
   - every other UID, including UID `0` -> `None`
3. Looks up a column named `region` and requires it to be Arrow `Utf8`.
4. Builds a Boolean mask for exact, case-sensitive equality to the selected string. Null regions do not pass the filter.
5. Filters all columns to the matching rows.
6. Projects columns by numeric position.
7. Creates one new anonymous memory-backed file.
8. Serializes the complete projected batch into Arrow IPC **stream** format in that file.
9. Rewinds its file offset. Rewinding is harmless but unnecessary for `mmap`, which maps from an explicit offset rather than the open file description's current seek position.
10. Sends one ordinary byte plus a duplicate of the open file description to the client using `SCM_RIGHTS`.
11. Returns and closes its references—incorrectly, because the code has created two Rust owners for one raw descriptor.

There is no client request, query, requested projection, protocol negotiation, policy version, result metadata, status code, or explicit denial response. Merely connecting triggers view generation.

### Exact policy truth table

| Connecting UID | Row predicate | Output fields | Important consequence |
|---|---|---|---|
| `1001` | `region == "North"` | `employee_id`, `department`, `region` | `salary` and `performance_score` are removed. |
| `1002` | `region == "South"` | `employee_id`, `department`, `region`, `performance_score` | `salary` is removed; performance score is disclosed. |
| Any other UID, including root | `region == "None"` | `employee_id`, `department`, `region`, `performance_score` | This is **not deny-by-default**. Literal `None` rows are disclosed. If there are no such rows, the client still receives Arrow stream/schema metadata. |

`salary` is never returned to any UID. There is no administrator branch. The CLS rule is not derived from the classification table; it is just the `uid == 1001` conditional. The RLS rule is also not generic: it is an exact match against two hard-coded strings plus a dangerous sentinel string.

Projection by indices `[0, 1, 3]` and `[0, 1, 3, 4]` makes security depend on column order. The only validated field is `region` by name and type. If a valid Arrow file reorders fields, the projection can expose a different column—potentially `salary`—while still producing a valid result with that field's actual schema. A security projection should use an exact validated schema and resolve every allowed column by name.

### Client behavior

Assuming its compile errors are corrected, `arrow-view`:

1. Connects to the fixed socket path.
2. Blocks in `recvmsg` for one payload byte and ancillary data.
3. Selects the first descriptor in the first `SCM_RIGHTS` control message.
4. Treats that raw descriptor as owned and maps its entire current length read-only.
5. Rejects only a **zero-byte file**. A valid Arrow stream containing a schema and zero rows is not empty, so an empty result is accepted.
6. Computes and prints SHA-256 over every IPC byte.
7. Gives a `Cursor<&[u8]>` over the mapping to Arrow's stream reader.
8. Iterates batches and converts every row to line-delimited JSON on stdout.

The loop `while let Some(Ok(batch)) = reader.next()` silently turns a later Arrow parse error into successful termination. If iteration yields `Some(Err(_))`, the pattern fails, the loop ends, and `main` returns `Ok(())`. Initial stream/schema errors still propagate from `try_new`.

Creating a new line-delimited JSON writer for each batch is unnecessary overhead. Not calling `finish()` happens not to corrupt line-delimited output because that format has no closing delimiter, but the documented, robust pattern is to keep one writer and finish it once.

## What it does protect

Under a narrow threat model, after repairing the code:

- Unix file permissions prevent ordinary unprivileged processes from directly opening the master file.
- A process that cannot assume UID 1001 or 1002 cannot make `SO_PEERCRED` report either UID for its own new connection. The kernel supplies the credentials that were in effect at connection time.
- The broker can ensure that omitted rows and columns are not present in the particular derived payload it sends.
- `memfd` avoids a named result file and its associated path, cleanup, and accidental filesystem-permission problems.
- `SCM_RIGHTS` passes a reference to the open file description; it does not transmit all payload bytes through the Unix socket.
- Mapping the result avoids a conventional `read(2)` loop and a separate application read buffer.

Those are useful properties. They are simply narrower than the specification claims.

## What it does not protect or provide

### `SO_PEERCRED` is UID attestation, not complete identity attestation

The kernel reports the peer PID/UID/GID associated with the connection. This code uses only UID. It does not attest:

- a human identity;
- the executable, code signature, package, hash, or process behavior;
- supplementary groups, SELinux/AppArmor label, cgroup, container identity, or an application role;
- that an authorized process will not pass the connected socket or received `memfd` to another process;
- that all processes sharing the same UID should receive the same data;
- freshness of account ownership after numeric UID reuse.

An ordinary process cannot fabricate another UID without relevant privilege, but root or a process with suitable capabilities is outside this protection. An authorized process can always copy the data or delegate the descriptor. Calling spoofing “impossible” is therefore too broad.

The client does not authenticate the server with `SO_PEERCRED` at all. It relies on the security of the socket pathname and its parent directory. That can be adequate under a correctly root-owned `/run`, but it is an assumption, not a check performed by this client.

### Delivery is not revocable or confining

Once a client receives the view, the daemon cannot revoke it, stop copying, stop JSON export, control onward descriptor passing, impose a TTL, or prove deletion. RLS/CLS controls initial disclosure only. This design is unsuitable for DRM-like requirements or for mutually distrustful programs running under the same UID.

### It is not an integrity-verification system

The client computes a hash and prints it. It does not compare the result with anything trusted. Consequently:

- a corrupted or malicious payload simply receives a different printed hash;
- a spoof server can send arbitrary bytes and the client will faithfully hash them;
- the server does not sign or MAC the hash;
- the unsealed descriptor can be changed after hashing and before/during parsing, creating a check/use race.

The non-empty SHA-256 value proves only that the mapped byte range was non-empty when hashed. It does not prove zero-copy, authenticity, authorization, or semantic correctness. Even a zero-row Arrow stream is non-empty because it contains protocol and schema bytes, so comparison with SHA-256 of the empty string is irrelevant.

The exact expected hash cannot be derived from this specification because the complete master data, ordering, schema metadata, writer version, and emitted IPC bytes are not supplied. It should not be presented as a generally expected value.

### It is not entirely in kernel space

The kernel performs socket routing, credential reporting, descriptor duplication, virtual-memory mapping, and memory-backed-file management. The policy engine, schema lookup, equality comparison, row filter, projection choice, Arrow serialization, Arrow parsing, SHA-256, and JSON serialization all execute in user space. The master data and result pages are mapped into user processes.

### It is not end-to-end zero-copy

The copy/allocation ledger is approximately:

| Stage | Copy/allocation behavior |
|---|---|
| Map master file | Maps file-backed pages; no ordinary application read buffer is required for this step. |
| Arrow `FileReader` over `Cursor<&[u8]>` | Reads IPC metadata and record-batch bodies into Arrow-owned buffers. The submitted API is a `Read + Seek` decoder, not a zero-copy view over the mmap. |
| `concat_batches` | Allocates a combined batch and copies/concatenates array data. |
| Equality mask | Allocates a Boolean result mask and scans all rows. |
| `filter_record_batch` | Materializes filtered arrays; selected values are copied into new buffers. |
| `project` | Mostly cheap `Arc`/schema selection after filtering; it does not undo earlier copies. |
| `StreamWriter` to memfd | Serializes the complete view and writes/copies it into new memfd pages. |
| `SCM_RIGHTS` | Passes a descriptor reference, not payload bytes; this part avoids a payload copy through the socket. |
| Client `mmap` | Maps the same memfd pages into the client; no separate `read(2)` destination buffer. |
| Arrow `StreamReader` | In Arrow 53, allocates metadata vectors and a `MutableBuffer`, then `read_exact`s every record-batch body from the cursor. That is a user-space copy from the mmap. |
| SHA-256 | Scans the entire serialized payload once. |
| JSON writer | Encodes every Arrow value again into JSON byte buffers and writes them to stdout. |

The honest claim is: **descriptor-passed shared-memory transport avoids copying the serialized payload through the Unix socket and avoids a conventional client read buffer, but the pipeline still materializes and copies the data several times.**

### It is not streaming end to end

The daemon filters and serializes the complete view before sending the descriptor. The client maps the complete file, hashes the complete file, then iterates it. Arrow uses a stream-format container, but delivery is a fully materialized snapshot. Large-view latency and memory pressure occur before the first row reaches stdout.

### It is not a complete security or operational control plane

There is no policy configuration/reload, master-data reload, audit trail, successful-decision log, policy version, schema contract, request ID, response status, quota, timeout, backpressure protocol, service supervision, health check, graceful shutdown, metrics, key management, cryptographic master verification, or tests. File mode `0600` provides DAC confidentiality at rest; it is not encryption.

The data remains exposed to the root daemon, the client process, processes able to inspect either process under Linux debugging rules, a compromised kernel, and possibly swap/core-dump mechanisms depending on host configuration. `memfd` is anonymous, not magically secret, guaranteed resident, or securely erased.

## Build and correctness defects

### Fatal: the declared daemon dependency has no `compute` feature

Arrow 53.0.0's features include `ipc`, `csv`, `json`, `prettyprint`, and related options, but no feature named `compute`. Compute kernels are normal dependencies/re-exports. Cargo rejects:

```toml
arrow = { version = "53.0.0", features = ["ipc", "compute"] }
```

Remove `"compute"`. Also note that `version = "53.0.0"` is a caret requirement, not an exact pin; it can resolve a later compatible `53.x` release unless constrained by a lockfile or `=53.0.0`.

### Fatal: `IoSlice` and `IoSliceMut` are imported from a private Nix import

In Nix 0.29.0, `nix::sys::uio` privately imports the standard-library types. It does not publicly re-export them. Both programs must import these from `std::io`:

```rust
use std::io::{IoSlice, IoSliceMut};
```

### Fatal: Arrow 53 has no top-level `arrow::compute::eq_scalar` used this way

Arrow 53's comparison API uses `arrow::compute::kernels::cmp::eq` with `Datum`, including scalar-array wrappers. For example, construct `StringArray::new_scalar(allowed_region)` and compare it with the region array via `cmp::eq`. The submitted `arrow::compute::eq_scalar(region_column, allowed_region)` does not match the version-53 API.

### Fatal: Unix permissions extension trait is not imported

`std::fs::Permissions::from_mode(0o666)` requires:

```rust
use std::os::unix::fs::PermissionsExt;
```

### Fatal: Nix 0.29 `RecvMsg::cmsgs()` returns a `Result`

The client uses:

```rust
for cmsg in msg.cmsgs() {
```

In Nix 0.29.0, `cmsgs()` returns `Result<CmsgIterator>`, specifically so ancillary-data truncation becomes an error. It must be handled, for example with `for cmsg in msg.cmsgs()?`. As written, iteration is over the `Result` wrapper and the loop item is not a `ControlMessageOwned`, causing a type mismatch.

### Critical: two owners are created for one file descriptor

`memfd_create` already returns an `OwnedFd`. The code then calls:

```rust
File::from_raw_fd(owned_memfd.as_raw_fd())
```

`as_raw_fd()` borrows the descriptor; `from_raw_fd()` claims ownership. Both `owned_memfd` and `mem_file` now believe they exclusively own the same descriptor. Dropping either closes it. Dropping the second closes the same integer again; in a multithreaded process another thread can acquire that descriptor number between closes, allowing the second close to close an unrelated socket or file. Error paths have the same ownership violation.

Move ownership instead:

```rust
let mut mem_file = File::from(owned_memfd);
```

After successful `sendmsg`, the kernel has queued/installed its own reference, so the sender may safely close its single reference.

### Critical: unknown users are filtered, not denied

Using `"None"` as a sentinel is an authorization bug. A dataset value can equal it. Authorization should return an error before any filtering for an unlisted UID. A zero-row result for an authorized user must remain distinguishable from access denial.

### High: the client receives a writable, unsealed memfd

`memfd_create` creates a writable file description. `SCM_RIGHTS` is semantically similar to duplicating that open file description, so the access mode is preserved. A read-only `Mmap` in the reference client does not stop a different client from calling `write`, `ftruncate`, or creating a writable mapping.

Create it with `MFD_CLOEXEC | MFD_ALLOW_SEALING`, finish writing, then add at least `F_SEAL_WRITE | F_SEAL_GROW | F_SEAL_SHRINK | F_SEAL_SEAL` before sending. Check every result. Sealing makes the snapshot immutable; it does not prevent an authorized recipient from reading or redistributing it.

### High: descriptors can leak across `exec`

The daemon passes empty memfd flags, so its descriptor is not close-on-exec. The client receives with empty message flags, so the received descriptor is also not made close-on-exec. Use `MFD_CLOEXEC` at creation and `MSG_CMSG_CLOEXEC` on `recvmsg`. An SDK is especially likely to coexist with code that launches child processes.

### High: schema/order is not validated before security projection

Only `region` is checked. Validate the complete expected schema—including names, types, nullability as appropriate, uniqueness, and order—or select all output fields by validated name. Refuse startup on mismatch. Never let untrusted position changes redefine a security policy.

### High: concurrency limiting is incomplete and work blocks Tokio

The daemon calls `tokio::spawn` before acquiring the semaphore. It can therefore accept an unbounded number of connections and allocate an unbounded number of parked tasks/sockets. There is no per-UID rate, queue bound, deadline, result-size bound, or connection timeout.

`generate_view`, Arrow serialization, hashing, and Nix `sendmsg` are synchronous. The server runs the CPU- and allocation-heavy daemon work directly on Tokio worker threads. The semaphore permits 100 handlers, but actual parallelism is largely the Tokio worker count, while the work can starve unrelated async tasks. Raw `sendmsg` on Tokio's nonblocking socket can return `EAGAIN`; this code logs the error and drops the connection instead of awaiting writability and retrying.

Acquire capacity before spawning/accepting more work, use a bounded `spawn_blocking` pool for Arrow computation, impose per-UID quotas and deadlines, cap output size, and integrate nonblocking send readiness correctly. A listen backlog is not a complete queue policy.

### Medium: client ancillary-data handling is too trusting

The client should require exactly one payload byte with the expected protocol value, exactly one rights message, and exactly one descriptor. It should reject truncation and unexpected messages. If a malicious server supplies multiple descriptors, the current “take the first” logic can leak the unused raw descriptors. It should also authenticate the server UID and validate a versioned response header before parsing.

### Medium: Arrow iteration errors are suppressed

Replace the pattern-matching loop with a loop that applies `?` to each item. Otherwise a payload truncated after a valid header can yield partial JSON and a successful exit status.

### Medium: root is broader privilege than the steady-state daemon needs

Root is used to read the file and create the socket, but the long-lived parser, policy engine, and IPC surface retain full root authority. Prefer a dedicated service account that can read only the master file and create a socket in a dedicated root-controlled runtime directory. If startup privilege is unavoidable, open required resources and then permanently drop UID/GID and all capabilities. Add service-level hardening, resource limits, and a restrictive socket group/mode rather than `0666` when the intended client population is known.

### Medium: errors and lifecycle behavior are operationally fragile

One `accept()` error exits the whole daemon. Socket deletion is not paired with graceful cleanup. There is no atomic readiness signal, structured logging, audit record, or policy decision record. Client disconnects, output backpressure, `EMFILE`, memory exhaustion, and malformed inputs are not deliberately handled.

## Optimal use case

After the critical fixes, the best fit is:

> A single, well-administered Linux host with a trusted local data broker, a small number of cooperative services that have distinct dedicated UIDs, a mostly static moderate-size Arrow dataset, simple allowlist policies, and consumers that want to continue operating on Arrow rather than immediately convert everything to JSON.

A concrete example is a local analytics appliance or workstation where several sandboxed worker services need stable departmental snapshots. The daemon opens the protected source once, validates its exact schema, precomputes or caches one immutable sealed view per policy/region, and cheaply duplicates the cached descriptor to authorized workers. This makes the expensive filtering and serialization amortized rather than repeated per connection. The view is a snapshot; workers are allowed to retain and redistribute data within the host's trust model.

The pattern is strongest when:

- host UID boundaries already match application trust boundaries;
- clients need medium/large identical snapshots repeatedly;
- policies have a small cardinality and views can be cached;
- avoiding named temporary files matters;
- local-only operation is a feature;
- low latency after materialization matters more than zero-copy purity;
- revocation after delivery is not required.

If the final consumer is just a CLI printing a few JSON rows, ordinary framed Unix-socket I/O is likely simpler and sufficiently fast. The memfd mechanism pays off when the receiver will use the binary Arrow representation directly or when the same sealed view is reused.

## Use cases where this is a terrible idea

### Adversarial multi-tenant security or regulated enforcement

Do not use the submitted implementation as the primary control for highly restricted payroll, health, financial, or legal data. It lacks fail-closed authorization, immutable results, server authentication, auditability, policy lifecycle, robust schema enforcement, and operational hardening. A root daemon with unsafe descriptor ownership makes the blast radius worse.

Even a corrected implementation cannot prevent authorized recipients from copying data. If the requirement is “the user may inspect this but must not retain or redistribute it,” this architecture cannot satisfy it.

### Shared UIDs, desktop sessions, or identity based on a person/application

If multiple apps or humans share an account, UID is too coarse. The broker cannot tell an approved binary from malware running as the same user. Numeric UID reuse and container/user-namespace mappings further complicate policy administration.

### Multi-host, remote, Windows, macOS, Kubernetes, or serverless systems

The protocol depends on Linux `memfd_create`, Unix ancillary descriptor passing, a shared kernel, and local UID semantics. It does not cross a network or host boundary. Container orchestration frequently makes host UID identity the wrong authorization model.

### High-QPS or very large/dynamic datasets

Every connection scans the whole master region column, allocates a mask, materializes filtered arrays, serializes the full view, and then makes the client hash and parse it. With large data or many unique policies this produces CPU, memory-bandwidth, allocation, and memory-capacity amplification. The current daemon additionally keeps the mmap and concatenated representation.

Use an indexed/query engine, prepartitioned files, cached sealed views, Arrow Flight/DataFusion-style service, or another architecture designed for backpressure and query planning.

### Frequently changing, transactional, or freshness-sensitive data

The daemon is a startup snapshot with no reload or transaction/version protocol. It cannot express “latest committed data,” monotonic reads, snapshot IDs, revocation, or change streams.

### Environments requiring cryptographic provenance or remote attestation

`SO_PEERCRED` says which local credentials connected. It does not prove code identity, dataset provenance, payload authenticity to an external verifier, trusted execution, or remote host state. A printed unhashed comparison value is not attestation.

### Tiny results or JSON-first consumers

For small JSON output, this design is complexity without a meaningful transport win. It builds an Arrow stream, maps it, hashes it, parses it back to Arrow, then serializes it to JSON. A small length-prefixed response over the existing Unix socket is easier to reason about and operate.

## Recommended production design, in priority order

1. **Make the build and descriptor ownership correct.** Remove the invalid feature, use standard `IoSlice` types, use Arrow 53's `cmp::eq` scalar API, import `PermissionsExt`, unwrap `cmsgs()` correctly, and move `OwnedFd` into `File` exactly once.
2. **Fail closed.** Represent policy as an explicit allowlist returning `AccessDenied` for unknown UIDs. Never encode denial as a data value. Distinguish denial from an authorized empty result.
3. **Validate the full schema and select by name.** Refuse startup on any contract mismatch. Add tests proving restricted columns cannot be exposed by reordering, duplication, nullability, or type changes.
4. **Seal snapshots and close on exec.** Use `MFD_CLOEXEC | MFD_ALLOW_SEALING`, add all mutation/resize seals before send, and receive with `MSG_CMSG_CLOEXEC`.
5. **Define a small versioned protocol.** Include success/denial/error, protocol version, policy version, dataset/snapshot ID, byte length, row count, schema fingerprint, and one descriptor. Validate exact ancillary-message shape. Authenticate the daemon on the client.
6. **Choose an integrity goal.** For local accidental-corruption detection, sealed memfd plus strict parsing may be enough. If a digest is needed, the trusted daemon must supply it through an authenticated channel and the client must compare it. If the daemon itself is not trusted, this architecture needs a different trust anchor/signature model.
7. **Reduce daemon privilege.** Use a dedicated account, dedicated `/run/arrow-guard/` directory, least-permissive socket group/mode, no capabilities after startup, and service-manager sandbox/resource settings.
8. **Bound resource use.** Apply admission control before task creation, quotas per UID, maximum view bytes/rows, queue limits, deadlines, FD/memory/CPU limits, and correct nonblocking readiness. Move Arrow work to a deliberately bounded blocking/compute pool.
9. **Cache when policy cardinality is small.** Precompute one sealed memfd per immutable policy/snapshot and pass duplicates. Invalidate cache on an explicit master-version reload. This is the architecture's most compelling performance form.
10. **Preserve Arrow if performance is the goal.** Expose an SDK that returns the Arrow view. Make JSON a separate optional presentation layer; do not call a JSON-printing path “true zero-copy.”
11. **Add auditability and adversarial tests.** Log UID/GID/PID, decision, policy and dataset version, rows/bytes, latency, and errors without logging restricted values. Test unknown UIDs, literal `None`, reordered fields, malformed/truncated IPC, multiple FDs, ancillary truncation, client disconnects, UID reuse assumptions, descriptor redistribution, `EMFILE`, and request floods.

## Bottom line

The architectural primitive—**kernel-attested local UID + user-space policy broker + sealed memfd snapshot + `SCM_RIGHTS`**—can be excellent for fast, local, cooperative distribution of cached Arrow views.

The submitted claim is much larger than the delivered mechanism. The current program does not compile, contains a critical unsafe descriptor-lifetime error, is fail-open for a sentinel region, transfers writable data, does not verify integrity, performs multiple full data copies, and lacks production resource controls. Use it as a prototype to refine, not as proof that RLS/CLS or “true zero-copy” security has been achieved.

## Primary references

- [Apache Arrow 53.0.0 `arrow/Cargo.toml` and feature list](https://raw.githubusercontent.com/apache/arrow-rs/53.0.0/arrow/Cargo.toml)
- [Apache Arrow 53.0.0 comparison API (`cmp.rs`)](https://raw.githubusercontent.com/apache/arrow-rs/53.0.0/arrow-ord/src/cmp.rs)
- [Apache Arrow 53.0.0 IPC reader source](https://raw.githubusercontent.com/apache/arrow-rs/53.0.0/arrow-ipc/src/reader.rs)
- [Nix 0.29.0 `memfd_create` source and flags](https://raw.githubusercontent.com/nix-rust/nix/v0.29.0/src/sys/memfd.rs)
- [Nix 0.29.0 socket source (`RecvMsg::cmsgs`, `sendmsg`, `recvmsg`)](https://raw.githubusercontent.com/nix-rust/nix/v0.29.0/src/sys/socket/mod.rs)
- [Tokio 1.38.0 Unix peer-credential implementation](https://raw.githubusercontent.com/tokio-rs/tokio/tokio-1.38.0/tokio/src/net/unix/ucred.rs)
- [Linux `unix(7)` manual: pathname permissions, `SO_PEERCRED`, and `SCM_RIGHTS`](https://man7.org/linux/man-pages/man7/unix.7.html)
- [Linux `memfd_create(2)` manual](https://man7.org/linux/man-pages/man2/memfd_create.2.html)
- [Linux file-seal operations](https://man7.org/linux/man-pages/man2/F_GET_SEALS.2const.html)
- [Rust `OwnedFd` ownership contract](https://doc.rust-lang.org/std/os/fd/struct.OwnedFd.html)
