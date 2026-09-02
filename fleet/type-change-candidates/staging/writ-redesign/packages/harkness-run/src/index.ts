/** {<This file is the flat named public `@soverain/harkness-run` surface. It retains m3 §2.1–§2.4 and adds Writ-authoritative audit stores. The CLI, lifts, rebranding helpers, protected-manifest mutators, and grounded-scope composition remain absent. ^contract ^surface ^authority>} */

// {<m3 §2.1 exposes representability validation and planning. ^surface>}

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

// {<m3 §2.2 exposes the workspace-authenticating LocalBroker. ^surface>}

export type { LocalBrokerOptions, WorkspaceOutcome, UniverseOutcome } from "./broker.js";
export { LocalBroker } from "./broker.js";

// {<m3 §2.3 retains append-only SQLite as the compatibility projection. ^surface ^derived>}

export type { AuditStoreOptions } from "./audit-store.js";
export { AUDIT_MIGRATIONS, SqliteAuditStore } from "./audit-store.js";

// {<m3 §2.4 exposes process hygiene under a grounded scope. ^surface>}

export type { SpawnRequest, SpawnReport, SpawnOutcome, AgentRequest } from "./spawn.js";
export { ENV_ALLOWLIST, spawnScoped, superviseAgent, isShadow } from "./spawn.js";

export type { DecisionWriting, RecordAuditStoreOptions, VersionedAuditStoreOptions } from "./record-audit-store.js";
export { RecordAuditStore, VersionedAuditStore } from "./record-audit-store.js";
