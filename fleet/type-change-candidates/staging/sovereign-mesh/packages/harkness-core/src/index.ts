/**
 * `@soverain/harkness-core` public surface — the §1.1–§1.4 export manifest.
 *
 * Contract: specs/contracts/m3-interfaces.rn §0 ("Both packages re-export their
 * public surfaces flat from `src/index.ts`; no deep imports by any consumer")
 * and §1.1 (`types.ts`), §1.2 (`scope.ts`), §1.3 (`ground.ts`), §1.4
 * (`audit.ts`) — everything those four declare, flat, and nothing else. Core
 * has no CLI; `hark` lives in harkness-run (§2.5). Guarded path: changes cite
 * [ADR-0006].
 *
 * What is deliberately absent is part of the contract. There is no lift, no
 * rebranding, and no desk-typed helper here: typed lifting is `soverain-lifts`'
 * business (authority-model §7 invariant 5), and nothing in this package may
 * offer a side door that turns some other package's noun into a scope.
 * Likewise there is no mutator over a `ProtectedManifest` — a policy change is
 * a new `ground()` at a new revision (§1.3 pin 4).
 */
export * from "./types.js";
export * from "./scope.js";
export * from "./ground.js";
export * from "./audit.js";

export * from "./mesh-resource.js";
