<!-- FROZEN NORMATIVE COPY — harkness-grounding-1.0 -->

> **FROZEN NORMATIVE COPY — `harkness-grounding-1.0` (v1 implementation contract)**
> Source: `memore/harkness-unscoped-agents.md` at tag `spec-baseline-1.0` · Frozen: 2026-07-27 · ADR-0004
> Conflict resolutions: `specs/normative/CONFLICTS.md` · Decision record: find-tradeoffs `renown-1.0-freeze`
> The source file remains historical; **this copy is the contract**. This path is
> ADR-guarded: changes require an accepted `[ADR-NNNN]` reference (and, from dogfood
> gate D3, a Written unlock commit).
>
> **Amendments applied to the source (normative deltas):**
> 1. Adopted verbatim. The rejection error string is **contractual** and exported as a
>    constant by `@soverain/harkness-core`:
>    `scope is an ungrounded policy template; call \`ground()\` with an authenticated workspace`
> 2. Audit records bind, at minimum: policy digest, workspace identity, grounding
>    revision, and the canonical resource decision — in **both** advisory (macOS) and
>    enforced (Linux) modes, with `enforcement: "advisory" | "native"` stamped on every
>    decision (see authority-model-1.0).

---

# Decision: Policy templates grant nothing until explicitly grounded

## Context

Harkness scopes are repo-agnostic policy templates. A template like `Builder`
is a declarative ArkType union over proposed actions, but its relative resource
paths do not name or authenticate a workspace:

```typescript
import { ground, scope, workspace } from "harkness"

const ReadSource = scope({
	operation: "'fs.read'",
	resource: {
		kind: "'file'",
		relativePath: /^src\/.*\.(ts|tsx)$/,
	},
})

const SvaBuilder = ground(ReadSource, workspace("~/sva"))
```

This leaves a question: what does a policy template with no grounded resource
universe mean to the daemon?

Two candidate interpretations:

1. **Implicit ambient grounding** — resolve the template against whichever
   workspace or process environment happens to invoke it.
2. **Explicit authenticated grounding** — the template grants nothing until a
   broker binds it to a canonical workspace resource universe.

## Decision

**Interpretation 2: explicit authenticated grounding.** An ungrounded Scope is
an inert policy template. The Harkness daemon grants it no visibility, write
access, or execution rights. `ground(policy, workspace)` asks the privileged
broker to authenticate the workspace, canonicalize its resource universe, and
return an enforceable `GroundedScope`.

An ungrounded policy is not an extensionally empty capability set: ordinary
set intersection cannot turn empty authority into live authority. Policy
union, intersection, and exclusion construct templates; grounding is the
distinct authority transition.

## Rationale

- **Fail closed.** A forgotten or misassembled policy should deny everything
  rather than inherit ambient authority. The broker also denies failed or
  unknown grounding decisions.
- **Composition stays mathematical.** `.and()`, `.or()`, and `.exclude()`
  remain operations over policy denotations. None of them secretly resolves a
  path, authenticates a workspace, or issues authority.
- **Resource identity is explicit.** Grounding is where relative paths,
  symlinks, mounts, and filesystem identity are resolved against a canonical
  workspace.
- **Templates remain portable.** Publishing a repo-agnostic Builder policy is
  safe because the definition carries no ambient authority.

## Consequences

- The daemon must treat successful broker grounding as a precondition for
  enforcement, not as an optional filter.
- Policy templates expose pure ArkType membership through `matches()`;
  authoritative `allows()` decisions exist only on `GroundedScope`.
- Documentation and quickstarts must show `ground()` as the authority
  transition.
- Tooling must reject ungrounded policies passed to run or enforce entry
  points with a clear error: “scope is an ungrounded policy template; call
  `ground()` with an authenticated workspace.”
- Audit records must include the policy digest, workspace identity, grounding
  revision, and canonical resource decision.
