/**
 * `@soverain/harkness-run` — the package's entire public surface, flat.
 *
 * Contract: specs/contracts/m3-interfaces.rn §0 ("Both packages re-export their
 * public surfaces flat from `src/index.ts`; no deep imports by any consumer"),
 * namely everything declared in §2.1 (`landlock-subset.ts`), §2.2 (`broker.ts`),
 * §2.3 (`audit-store.ts`) and §2.4 (`spawn.ts`) — and nothing else. Guarded
 * path: changes here are contract changes `[ADR-0006]`.
 *
 * `src/cli.ts` is deliberately absent (§2.5, "Not exported from `index.ts`"):
 * the dev CLI is a bin, not API, and it is the only module in the package that
 * touches stdout or `process.exitCode`. Re-exports are named rather than
 * star-form so that "and nothing else" is checkable by reading this file — a
 * module gaining an export never silently widens the package.
 *
 * What is absent is as binding as what is present. There is no lift, no
 * rebranding helper, and nothing here that turns another sort's noun into a
 * scope: typed lifting is `@soverain/soverain-lifts`' named job at M6
 * (authority-model-1.0 §7 invariant 5), and the §3 export sweep exists to keep
 * that boundary from eroding one convenience export at a time. There is
 * likewise no mutator over a `ProtectedManifest` and no composition method on a
 * grounded scope — a policy change is a new `ground()` at a new revision
 * (invariant 3).
 */

// ─── §2.1 landlock-subset.ts — representability validation and planning ──────

export type {
  RepresentabilityViolationKind,
  RepresentabilityViolation,
  RepresentabilityReport,
} from "./landlock-subset.js";
export {
  validateRepresentable,
  globHasWildcard,
  isSubtreeGlob,
  admitsCreation,
  planFromUniverse,
} from "./landlock-subset.js";

// ─── §2.2 broker.ts — LocalBroker (workspace authentication) ─────────────────

export type { LocalBrokerOptions, WorkspaceOutcome, UniverseOutcome } from "./broker.js";
export { LocalBroker } from "./broker.js";

// ─── §2.3 audit-store.ts — append-only SQLite persistence ────────────────────

export type { AuditStoreOptions } from "./audit-store.js";
export { AUDIT_MIGRATIONS, SqliteAuditStore } from "./audit-store.js";

// ─── §2.4 spawn.ts — process hygiene under a grounded scope ──────────────────

export type { SpawnRequest, SpawnReport, SpawnOutcome, AgentRequest } from "./spawn.js";
export { ENV_ALLOWLIST, spawnScoped, superviseAgent, isShadow } from "./spawn.js";

/** {<Native launch is explicit and fails closed; advisory spawn behavior is unchanged. ^contract>} */
export { launchNative } from "./native-launch.js";
export type { NativeRuntime, NativeLaunchRequest, NativeLaunch } from "./native-launch.js";
