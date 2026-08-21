# Use cases: where this shines, and where it is a terrible idea

The design has one clear sweet spot and several categories where it is actively the wrong tool. The deciding questions are always: **Is the OS user the real security principal? Is it one trusted Linux host? Is the data large, static, and read-only? Do you need privacy guarantees, or just access restriction?**

---

## The optimal use case

> **A single, trusted, high-memory Linux host where multiple local jobs — each running as a distinct OS user — need fast, read-only access to authorized row/column slices of a large, slowly-changing Apache Arrow dataset, and the OS user IS the intended security boundary.**

Concretely, this is a **local in-memory data-access broker / hot columnar cache.** The pattern earns its keep when:

- The dataset is **large and mostly static** (a feature table, a reference/dimension dataset, a daily-built analytics extract), so loading it once and sharing pages beats re-reading or re-serializing it per consumer.
- Consumers are **local processes you already isolate by UNIX user** — e.g. per-tenant or per-team batch jobs on a shared analytics/ML box, scheduled ETL/reporting processes, or notebook kernels launched under distinct service accounts.
- You want **near-zero marginal cost to serve another reader** — the kernel duplicates a descriptor; you do not copy gigabytes per client — and consumers can compute over the Arrow buffers **in place** (mapping and scanning columns, feeding a query/compute kernel) rather than immediately re-serializing.
- You are happy to treat **"which OS user connected" as the whole of authorization**, and to run one trusted root daemon that owns the data.

Archetypes that fit almost perfectly: a **shared read-only OLAP/feature-store cache on one big-memory node**; a **per-user partitioned view server for an HPC or ML training host**; an **internal "data mesh gateway" for a single analytics server** where each team's jobs run as their own user and should see only their partition. In these settings the design is genuinely elegant: strong, unspoofable local identity for free, and a copy-free fan-out of hot data.

**Why it fits:** every strength of the system is load-bearing here (kernel UID attestation, page sharing, in-memory residency) and none of its gaps bite (no cross-host need, no end-user identity below the OS user, no anonymization requirement, data changes slowly).

---

## Where it is a terrible idea

Each of these is a category where a core assumption of the design is false. The failure is not "it runs slowly" — it is "it silently does the wrong thing" or "it cannot express the requirement at all."

### 1. As an anonymizer or for privacy/compliance (GDPR, HIPAA, PCI)

The output still contains `employee_id`, a **direct identifier**; row filtering and column dropping are access restriction, not de-identification. There is no masking, tokenization, generalization, k-anonymity, or differential privacy, no audit trail, and no encryption. Anyone who receives a view can re-identify every record. Presenting this as "data minimization" for a privacy regime would be a **compliance misstatement**, not just a technical shortfall. **Do not use it to satisfy a de-identification or minimization control.**

### 2. Multi-tenant SaaS or any web/app tier where end-user ≠ OS user

In almost every web or service architecture, all requests run under **one service account.** `SO_PEERCRED` then reports that single UID for everyone, so every end-user collapses to the same policy identity and receives the same view. The security primitive the whole design rests on **does not exist** at the application layer. For per-end-user isolation you need application-level identity (tokens, sessions, row-level security in a database) — this system cannot express it.

### 3. Containerized / Kubernetes multi-tenancy with user namespaces

`SO_PEERCRED` returns UIDs **as translated into the daemon's user namespace.** Across containers with user-namespace remapping, distinct tenants can map to the **same** UID, or a UID can denote different principals in different namespaces. The result is not a clean failure — it can **silently hand tenant A's rows to tenant B.** Using UID attestation as a tenancy boundary across namespaces is a live authorization hazard. **Avoid entirely** unless you have proven the UID mapping is flat and unambiguous.

### 4. Anything distributed, networked, or multi-host

`memfd_create` and `SCM_RIGHTS` are strictly local-kernel mechanisms. There is no network transport, no remote client, no replication. A remote consumer, a second host, or a horizontally scaled fleet cannot participate. For those you want an actual data service (Arrow Flight, a database, an object store), not a Unix-socket descriptor pass. **Wrong architecture.**

### 5. Frequently-mutating data or strong freshness requirements

The master is read **once at startup** with no reload path. If the underlying data changes often and consumers must see current values, this serves **stale** views until the daemon is restarted. **Wrong tool** for live/transactional data.

### 6. Datasets larger than RAM

The whole table is resident, plus per-request filtered and serialized copies with no memory ceiling. Beyond available RAM this simply cannot run; well before that, concurrent large views cause memory pressure. For out-of-core data use a query engine or columnar store with spill-to-disk. **Does not fit.**

### 7. Environments where you cannot run a trusted root daemon

The whole model depends on one privileged process that owns the data and is trusted to attest identity and enforce policy. In hardened or least-privilege environments where a long-lived root daemon is disallowed, the design is a non-starter.

### 8. When you need tamper-evidence, immutability guarantees, or write-back

The `memfd` is unsealed, the "integrity hash" verifies nothing, and the path is read-only. If consumers must **prove** a view is authentic/unmodified, or must write data back, this provides neither. (Sealing + a real committed hash could add the former; the latter is out of scope by design.)

### 9. Non-Linux platforms

`memfd_create` and `SO_PEERCRED` do not exist on macOS or Windows. **Linux-only, full stop.**

### 10. As a general, scalable access-control layer for many users/roles

Policy is hard-coded to two UIDs in compiled Rust, with no groups, roles, or external configuration, and unknown users fall through to an empty-but-successful-looking stream. Scaling this to real org policy means rebuilding the authorization core. For general RBAC/ABAC over data, use a purpose-built policy engine or a database's native row/column security. **Outgrows the design immediately.**

### 11. In production as-is, regardless of use case

Independent of fit, the daemon carries a **descriptor double-close bug** (data-corrupting under concurrency), a **comparison call that does not match the pinned Arrow version** (likely won't build), and **DoS gating that does not gate `accept()`.** Even a perfectly-suited deployment must fix these first (see [02-correctness-and-security.md](02-correctness-and-security.md)).

---

## Decision cheat-sheet

| If your situation is… | Verdict |
|---|---|
| One trusted Linux host, large static Arrow data, consumers isolated by OS user, read-only, in-place compute | ✅ **Ideal** — this is exactly what it's for (after fixing the C1/C2 bugs) |
| Consumers are local users but data changes often / exceeds RAM | ⚠️ Add a reload path + memory bounds, or pick a query engine |
| End-users behind a shared service account (web/app tier) | ❌ Cannot express per-user identity |
| Multiple containers with user namespaces | ❌ UID attestation is ambiguous — real exposure risk |
| Need anonymization / compliance-grade minimization | ❌ Not anonymization; identifiers pass through |
| Remote / multi-host / networked consumers | ❌ Local-only mechanism |
| Need tamper-evidence, immutability, or write-back | ❌ Not provided (hash is decorative, memfd unsealed) |
| macOS / Windows | ❌ Linux-only primitives |
