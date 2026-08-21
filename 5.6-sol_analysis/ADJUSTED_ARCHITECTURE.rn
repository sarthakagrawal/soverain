# Adjusted architecture: revocable, high-cardinality policy access with writes

## Recommendation in one sentence

Replace “connect once and receive a complete file descriptor” with a **transactional local data broker**: it authenticates every operation over a Unix socket, evaluates versioned high-cardinality policy data server-side, serves reads through short-lived chunk leases, accepts edits as versioned mutation commands, commits them to an MVCC source of truth, and treats Arrow/memfd objects as disposable transport and cache artifacts rather than authorities.

This architecture meets the adjusted needs with one unavoidable qualification:

> Revocation can stop new reads, stop an active stream at its next chunk boundary, and reject pending writes. It cannot erase plaintext that a client already received or copied. No `memfd`, seal, `mmap`, FD-close, or unmap operation can make an untrusted process forget bytes it has copied into its own memory or storage.

If “revocation” means recovering previously disclosed data, the requirements are inconsistent with giving clients medium/large plaintext snapshots. The only defensible solution is to keep sensitive data and computation inside the broker and return only approved results, or to make the client a trusted, locked-down component. Trusted execution can narrow the threat model but still cannot generally stop a legitimately visible value from being recorded.

## Revised requirement interpretation

| Requirement | Design response |
|---|---|
| Host UID boundaries match trust boundaries | Continue using Unix sockets and `SO_PEERCRED`, but map numeric UID to a stable principal record and policy epoch. |
| Medium/large identical snapshots are repeatedly consumed | Cache policy-independent Arrow partitions, compiled visibility selectors, and—opportunistically—popular authorized result chunks. Do not require one materialized view per policy. |
| Hundreds of thousands of policies | Store grants/relationships/attributes as indexed data; evaluate a small generic rule set. Compile primitives into reusable row-ID bitmaps and column permission bitsets. |
| Policies change | Every change commits a monotonically increasing policy epoch. Reads and writes are fenced by that epoch; active streams revalidate between chunks. |
| Access can be revoked | Deny new operations immediately after policy commit, invalidate sessions, and stop active streams at the next bounded chunk. Previously delivered bytes remain delivered. |
| Users can edit canonical data | Never make a client mapping the canonical store writable. Accept explicit mutations with row IDs and expected versions, authorize them, and commit transactionally. |
| Avoid named temporary files | Use memfds for bounded result/upload chunks. Durable canonical storage and crash-safe publication remain broker-owned implementation details. |
| Local-only operation | Use a root-controlled Unix socket; no network listener is required. |
| Low post-materialization latency | Retain server-owned columnar caches and selector indexes; pass only already-authorized chunks by descriptor. |

## Proposed system

```mermaid
flowchart LR
    C["Local client<br/>UID-bound principal"]
    S["Unix socket control plane<br/>SO_PEERCRED + framed protocol"]
    B["data-brokerd<br/>query, mutation, lease coordinator"]
    P["Policy relation store<br/>versions + change log"]
    I["Compiled policy indexes<br/>row bitmaps + column bitsets"]
    D["MVCC canonical database<br/>rows + WAL + audit/outbox"]
    A["Server-owned Arrow cache<br/>partitioned by data epoch"]
    M["Short-lived sealed memfd chunks"]
    X["Snapshot publisher<br/>versioned Arrow exports"]

    C <-->|"open / next / mutate / commit"| S
    S <--> B
    B <--> P
    P -->|"policy epoch events"| I
    B <--> I
    B <--> D
    D -->|"commit + data epoch"| A
    A --> B
    B --> M
    M -->|"SCM_RIGHTS after recheck"| C
    D --> X
```

### 1. Canonical transactional store

Make a transactional data store—not an Arrow IPC file—the source of truth. PostgreSQL is the conservative default for concurrent writers because it supplies MVCC, WAL durability, transaction isolation, indexes, constraints, and mature failure recovery. Run it locally under a dedicated service account and expose it only to the broker, not to end users.

The broker maps each row to a stable `row_id` and stores a `row_version` or commit sequence. Policy facts and their epochs should live in the same transaction domain when practical. This makes “policy stayed valid through commit” enforceable rather than a best-effort check across two unrelated systems.

A representative logical schema is:

```text
principals(principal_id, host_uid, status, auth_epoch, ...)
records(row_id, row_version, employee_id, department, salary, region, ...)
policy_relations(subject_id, relation, object_type, object_id,
                 condition_id, valid_from, valid_until, policy_version)
policy_attributes(subject_or_object_id, key, value, policy_version)
policy_epochs(scope_id, epoch)
audit_events(event_id, principal_id, action, object_id,
             policy_epoch, data_epoch, decision, timestamp, ...)
outbox_events(sequence, kind, scope_id, new_epoch, ...)
```

This does **not** mean creating hundreds of thousands of database `CREATE POLICY` objects. Store high-cardinality grants and relationships as indexed rows and use a small number of generic authorization rules. PostgreSQL RLS can be a defense-in-depth layer for read and modification checks, including `WITH CHECK`, but the broker should remain the only public interface and should construct allowed projections itself. The database role used for requests must not own protected tables or possess `BYPASSRLS`; enable forced RLS if relying on it.

If write concurrency is low and an embedded deployment is mandatory, the same logical design can be implemented with an embedded WAL/MVCC engine owned by the one broker process. That is more custom security and recovery work. A read-optimized engine alone is a poor canonical store when end-user edits and concurrent conflict handling are first-class needs.

### 2. Policies as indexed data, not materialized files

Separate three concepts:

1. **Policy facts:** grants, group membership, resource relations, attributes, conditions, and validity windows.
2. **Compiled selectors:** reusable row-ID sets and column permission bitsets derived from policy primitives.
3. **Result materializations:** optional, bounded caches of the exact output of a popular query and entitlement set.

The first two scale much better than one file per policy. For example:

```text
department = Engineering       -> row bitmap E
region = North                 -> row bitmap N
project membership = P42       -> row bitmap P42
principal's current visibility -> (E AND N) OR P42
allowed columns                -> 00110101 bitset
```

Use compressed bitmap/index structures when row IDs are stable and predicates are suitable. For arbitrary predicates, compile an authorization filter into the broker's query plan and let database indexes execute it. Cache subexpressions and visibility cohorts, not a full snapshot for every principal.

Each compiled artifact is keyed by the policy-fact versions from which it was built. A policy commit advances the affected principal/group/resource epoch and publishes an invalidation event. Stale artifacts remain harmless because no read path may use an artifact whose epoch does not match the current authorization epoch.

### 3. Server-owned Arrow cache

Keep Arrow because it is useful for analytical reads, but change what is cached:

- Partition canonical data into server-owned Arrow record batches by data epoch and a useful physical key such as row-ID range, department, or time partition.
- Never pass an unfiltered policy-independent partition to a client if it contains unauthorized rows or columns.
- Apply the current visibility selector and column bitset inside the broker.
- Cache a final authorized chunk only when an entitlement hash and query shape are genuinely popular. Use strict byte limits, LFU/LRU admission, and short TTLs.
- Key result chunks by at least `(data_epoch, entitlement_hash, query_hash, schema_version)` so policy or data changes cannot accidentally reuse old output.

This bounds cache cardinality. Hundreds of thousands of possible policies may produce only a modest number of reusable primitive selectors or identical entitlement hashes. Rare combinations are evaluated on demand and are not admitted to the final-result cache.

### 4. Leased, chunked read protocol

Do not return one descriptor for an entire medium/large snapshot. Use a server-side cursor and bounded pull protocol:

```text
OPEN_VIEW(dataset, query, requested_columns, consistency)
  -> lease_id, data_epoch, auth_epoch, schema, estimated_rows

NEXT_CHUNK(lease_id, sequence)
  -> status, sequence, row_count, byte_count, sealed memfd

CLOSE_VIEW(lease_id)
```

An open lease contains:

```text
principal_id
peer connection identity
auth_epoch and policy dependencies
data snapshot/epoch
normalized query hash
allowed columns
expiry and last sequence
```

Before every `NEXT_CHUNK`, the broker checks that:

- the session is still bound to the same authenticated connection/principal;
- the lease has not expired or been cancelled;
- all policy dependency epochs still match;
- the data snapshot is still retained;
- requested sequence and size are within limits.

Only then does it send a sealed, close-on-exec memfd containing one authorized Arrow record batch. Chunk size is a security/performance control. Smaller chunks reduce the maximum additional disclosure after a revocation event and improve backpressure; larger chunks reduce syscall and serialization overhead. A starting target such as 8–64 MiB should be tuned from measurements and threat requirements, not treated as a universal constant.

Policy invalidation actively marks matching leases cancelled. A client already blocked on a request receives `REVOKED`; a client that does not request another chunk gets no more data. If a policy changes during chunk materialization, compare the epoch again immediately before `sendmsg` and discard the chunk if it changed.

Use a framed or `SOCK_SEQPACKET` control protocol with request IDs, exact ancillary-message counts, protocol/schema versions, deadlines, and structured errors. The client should authenticate the server UID. The broker should authenticate the client only from the accepted socket, never from a UID supplied in a request.

### 5. Transactional mutation protocol

Clients never receive a writable descriptor to canonical data. A read includes stable row identifiers and versions for rows the user may edit. The client submits intent:

```text
BEGIN_MUTATION(dataset, base_data_epoch)
  -> transaction_id, auth_epoch

APPLY_PATCH(transaction_id,
            row_id,
            expected_row_version,
            changed_columns,
            new_values)

COMMIT_MUTATION(transaction_id)
  -> committed_data_epoch, new_row_versions
```

For large batch edits, the client may create a memfd containing an Arrow batch of mutations, seal it, and pass it to the broker. That is an upload container, not shared mutable canonical storage.

For each mutation, the broker must enforce:

- the principal may perform that action (`INSERT`, `UPDATE`, or `DELETE`);
- the principal may target the specific row in its current state;
- every changed column is writable under CLS;
- the proposed new row still satisfies applicable `WITH CHECK`/domain constraints;
- the expected row version matches, preventing lost updates;
- the policy epoch used for authorization is still current at commit;
- size, rate, and semantic validation limits are satisfied.

The transaction atomically writes:

1. the data changes;
2. new row/data versions;
3. an audit event;
4. an outbox event that invalidates/rebuilds affected Arrow cache partitions.

If the row version changed, return a conflict rather than overwriting another user's update. If policy changed at any point, abort with `POLICY_CHANGED`; the client may reopen a view and retry only after seeing the new authorized state.

### 6. Policy changes and commit fencing

A policy modification is itself a transaction:

1. Write the changed policy facts.
2. Increment the affected scope/principal authorization epoch.
3. Write an audit record and durable outbox event.
4. Commit.
5. The broker consumes the event, invalidates compiled selectors/result manifests, and cancels active leases.

Every data mutation records the authorization epoch it checked. At commit, it conditionally succeeds only if the relevant epoch is unchanged. This removes the classic race:

```text
authorize update -> administrator revokes access -> stale update commits
```

If policies and data cannot share one database transaction, use an explicit epoch fence in the authoritative store and fail closed whenever the external policy service is unavailable or its version cannot be proven current. Distributed policy/data commits add complexity and should be avoided on this single-host design.

## Precise revocation guarantees

Define revocation in the product contract rather than saying simply “revocable.”

### Guarantee A: new-operation revocation — strong

After the policy transaction commits, no new view, next-chunk request, mutation, or commit using the revoked permission succeeds. This is achievable with current-epoch checks and commit fencing.

### Guarantee B: active-stream revocation — bounded

The broker cancels the stream and sends no chunk after observing the new epoch. A chunk that completed its final epoch check and was delivered just before the policy commit remains available. The maximum post-decision exposure is bounded by one delivered chunk plus whatever the client previously received.

### Guarantee C: already-delivered data revocation — impossible for an untrusted client

Closing the daemon's FD, truncating a shared object, killing the client, or invalidating a lease cannot recall copies. Truncation can at most fault future accesses to a particular mapping and introduces availability/safety problems; it does not erase copies and is incompatible with a clean immutable sealed-snapshot contract.

If the requirement is Guarantee C, replace bulk snapshots with server-side operations:

- run filters, joins, models, or aggregates inside the broker;
- expose only the minimum approved result;
- keep the controlling client trusted and sandboxed;
- accept that any value displayed to a human can still be recorded.

This limitation should appear in the threat model, API documentation, and compliance review.

## What “materialize in the original copy” should mean

Arrow IPC is an exchange/snapshot format, not a transactional record store. Treating `/opt/secure_data/master.arrow` as both the canonical mutable database and a repeatedly memory-mapped snapshot creates full-file rewrite, concurrency, crash-consistency, and reader-version problems.

The recommended definition is:

> A successful commit is immediately durable in the canonical MVCC dataset; every Arrow export carries the canonical `data_epoch` from which it was built.

If another system contract absolutely requires a file at `/opt/secure_data/master.arrow`:

1. Commit the change to the database/WAL first.
2. Build a new Arrow snapshot for a specific committed `data_epoch`.
3. `fsync` the new file and its containing directory as required.
4. Publish it atomically over the old pathname.
5. Retain or garbage-collect old versions according to active read leases.

Linux `O_TMPFILE` can keep most construction unnamed, but atomic replacement of an existing pathname ultimately needs a directory entry/publish step. A short-lived broker-private staging name is preferable to corrupting the canonical file in place. “No named client-visible result files” is fully compatible with this; “no internal filesystem names ever” is not a sensible durability requirement for a named canonical artifact.

For very large data, use a base Arrow snapshot plus a durable delta/WAL and compact periodically. Reads combine the base with committed deltas at a declared epoch. Rewriting the entire Arrow file on every cell edit is a terrible performance and reliability design.

## Capacity and performance model

The original design costs approximately `O(all rows + selected bytes)` for every connection. The proposed design changes the hot path to:

```text
policy lookup:       indexed facts / cached selector composition
read filtering:      selected partitions and row bitmap, not necessarily all rows
serialization:       one bounded chunk at a time
cache reuse:         shared primitives and entitlement cohorts
write:               changed rows plus affected cache partitions
```

Important limits:

- Bound open leases per principal and globally.
- Bound chunk bytes, rows, production time, and queued chunks.
- Never pre-produce an unbounded stream; pull with backpressure.
- Bound compiled-selector and final-result caches independently.
- Rate-limit reads, writes, and policy updates separately.
- Use a bounded compute pool for Arrow filtering/encoding.
- Apply memory, FD, CPU, and database connection limits at the service-manager level.
- Measure revocation propagation latency and expose it as an SLO.

## Security invariants

The implementation should be considered correct only if these invariants hold:

1. No client-supplied principal identifier overrides `SO_PEERCRED` mapping.
2. Unknown, disabled, or unmapped UIDs are denied before data evaluation.
3. No result FD is sent without a final current-epoch check.
4. Every output field is selected from a name-based, versioned schema contract.
5. No unauthorized row or column enters a client-visible memfd.
6. Result memfds are immutable and close-on-exec before transfer.
7. A data commit cannot succeed under a stale authorization epoch.
8. A mutation cannot overwrite a row version it did not read/declare.
9. Audit/outbox records commit atomically with policy and data changes.
10. Cache keys contain all policy, data, schema, and query dependencies needed to prevent stale reuse.
11. Policy-service/database uncertainty fails closed.
12. Revocation claims never imply erasure of previously disclosed plaintext.

## Suggested implementation phases

### Phase 1: correctness-first broker

- Put canonical records and normalized policy relations in PostgreSQL.
- Implement a Unix-socket broker with `SO_PEERCRED` principal mapping.
- Add server-side cursor reads over Arrow IPC chunks without memfd caching initially.
- Implement versioned patch/commit with optimistic concurrency and epoch fencing.
- Add audit, quotas, deadlines, and adversarial tests.

### Phase 2: local shared-memory transport

- Add sealed close-on-exec memfd chunks behind the same `NEXT_CHUNK` protocol.
- Keep chunks bounded and validate one descriptor per response.
- Measure whether descriptor transport improves the actual client workload.

### Phase 3: scalable policy compilation

- Profile real policy shapes.
- Add indexed relationship joins and compressed bitmap selectors for the predicates that benefit.
- Invalidate by dependency epoch; test policy-change races.

### Phase 4: Arrow cache and snapshot publication

- Add server-owned partition cache keyed by data epoch.
- Admit only popular authorized chunks to the final-result cache.
- Add incremental/periodic versioned Arrow snapshot exports if external tools require files.

This order avoids optimizing a security model before its revocation and write semantics are correct.

## Final fit assessment

With these changes, the architecture remains a strong fit for a single Linux host with UID-aligned trust boundaries and large local analytical reads. It no longer depends on small policy cardinality or permanent access. It supports policy changes and authorized edits through transactional mediation.

The central tradeoff is explicit:

- Whole-view FD delivery maximizes post-materialization convenience but makes active revocation coarse and previously delivered data irrevocable.
- Chunked leased delivery adds control-plane checks and some latency but bounds active-stream disclosure and handles high policy cardinality without per-policy files.
- Server-side-only computation gives the strongest revocation boundary but gives up bulk plaintext snapshots.

For the stated adjusted requirements, **chunked leased reads plus MVCC-mediated writes** is the best balance. Use whole-view cached memfds only for data classifications where future-only revocation is acceptable and recipients are trusted to retain the data.

## Primary references

- [PostgreSQL current concurrency control and MVCC documentation](https://www.postgresql.org/docs/current/mvcc.html)
- [PostgreSQL row security policies, including read/write checks and default deny](https://www.postgresql.org/docs/current/ddl-rowsecurity.html)
- [Apache Arrow Flight: streaming record-batch downloads/uploads and application methods](https://arrow.apache.org/docs/format/Flight.html)
- [Apache Arrow IPC format overview](https://arrow.apache.org/docs/format/IPC.html)
- [Linux Unix sockets, `SO_PEERCRED`, and `SCM_RIGHTS`](https://man7.org/linux/man-pages/man7/unix.7.html)
- [Linux `memfd_create(2)` and sealing](https://man7.org/linux/man-pages/man2/memfd_create.2.html)
