# authority-model-1.0 — how anything in Soverain becomes authority (v1 contract)

> **FROZEN NORMATIVE DOCUMENT** (distilled; no single source file) · Frozen: 2026-07-27 ·
> ADR-0004. Distilled from: `memore/harkness-unscoped-agents.md` (grounding ADR, frozen
> separately as harkness-grounding-1.0),
> `genAI-tradeoffs/proposed_plans/hark-linux-grounding-and-launch-boundary.md`,
> `genAI-tradeoffs/analyses/reknown-sequence-scoped-document-authority.md`,
> `design_questions/isomorphic-scopes/README.md` §7, and
> `5.6-sol_analysis/ADJUSTED_ARCHITECTURE.md`. Where this document and those analyses
> differ, this document is the contract.

## 1. The one sentence

**Writ selects, Harkness authorizes, Renown annotates, Memore guides and constrains,
Sprint executes — and nothing becomes authority except through `ground()`.**

## 2. The authority state machine

Every enforceable policy passes through exactly these states (no skips, no back-edges
except full re-grounding):

```
InertTemplate → ValidatedIR → AuthenticatedGroundedPlan → ProtectedManifest → EnteredEnforcementDomain
```

- **InertTemplate** — any composition of scopes/desk-lifts/spectacle-guarantees. Grants
  nothing. `matches()` may inspect it; `allows()` must throw the contractual
  harkness-grounding-1.0 error.
- **ValidatedIR** — the template compiled (in an unprivileged process) to closed,
  versioned, serializable IR (definition-protocol-1.0). No closures, no host callbacks.
  The broker revalidates IR as hostile input; a path string is never a capability.
- **AuthenticatedGroundedPlan** — the broker authenticates the workspace (canonical
  identity, not a spelled path), canonicalizes the resource universe, and binds retained
  resource references. This is **the** authority transition.
- **ProtectedManifest** — the grounded plan frozen: policy digest, workspace identity,
  grounding revision, canonical resource decisions, enforcement mode. Immutable; policy
  changes require a new grounding (new sessions) or termination of the old process tree —
  never in-place mutation.
- **EnteredEnforcementDomain** — the process (tree) running under the manifest.

## 3. Enforcement modes — honest labeling (macOS/Linux split)

Every decision, audit record, and CLI banner carries `enforcement: "advisory" | "native"`.

- **advisory** (macOS v1): deterministic allow/deny decisions + process hygiene (cwd
  pinning, env allowlist, FD hygiene, spawn supervision, preflight checks) + full audit.
  Advisory mode is a *cooperative check*, not containment, and must never be described as
  containment.
- **native** (Linux, from M12): the same decisions enforced by the OS (Landlock
  filesystem subset per the landlock-representable plan; launcher applies the complete
  handled-rights ruleset before exec). Policies not representable in the native subset
  are **rejected, never approximated**.
- One conformance suite runs against both modes and must produce identical
  decision/audit behavior; only the `enforcement` label and the OS-level effect differ.

## 4. Fail-closed rules

1. Unknown operation, unknown resource, unauthenticated workspace, stale grounding
   revision, or any broker error ⇒ **deny**, with audit.
2. Composition can only narrow: `and`/`exclude` of templates narrows; `or` is a visibly
   different constructor; **no operation on templates or spectacles can widen a grounded
   scope** (no-soft-escalation).
3. Guidance (Memore) may guide behavior *inside* an allowed scope; it may **never** grant
   an operation the deterministic scope does not allow.
4. Partial/neutral base scopes may exist at composition time but **fail closed at
   finalization**: grounding a template with an unresolved neutral element is an error.

## 5. Documents and regions (the laminar-leak rule)

- Renown sequences are laminar annotations and carry **no authority by default**
  (CONFLICTS #10: the "hat trick" is a visible, authenticated lift).
- Authority over document content attaches only to **disjoint governed regions**
  (CONFLICTS #11). A grant whose region overlaps or nests another governed region is
  rejected at grant time. Rationale: returning a readable parent that contains a denied
  child leaks the child; region disjointness makes the leak impossible by construction.
- **Authorization precedes every projection**: search candidates, counts, titles,
  outlines, backlinks, previews, embeddings, history, logs, errors, exports, and prompts
  are all computed from the authorized view only.

## 6. Audit contract

Every grounding and every decision appends an audit record binding at minimum:
`{policyDigest, workspaceIdentity, groundingRevision, canonicalResourceDecision,
enforcement, timestamp, principalContext}`. Audit is append-only, queryable
(`hark audit`), and its own limits are documented (advisory mode cannot observe what a
process does through channels it never mediated).

## 7. The ten composition invariants (binding)

From isomorphic-scopes §7, all ten are v1 requirements with conformance tests:
actor separation (a scope is assigned to a principal, it does not define the principal);
monotone narrowing; no soft escalation; fail-closed finalization; typed lifting only
(`soverain-lifts`, each lift named, directional, information-loss-explicit,
revision-bound); stable explanation (`explain()` output is deterministic per revision);
snapshot consistency (dynamic desk membership must be snapshotted before use as a
resource set — no TOCTOU); ordered procedures live outside the commutative algebra
(`then` ≠ `and`); guidance provenance (clause identity + source + priority, never string
concatenation); principal neutrality (the same template grounds for different principals
into distinct manifests).
