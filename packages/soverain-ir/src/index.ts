/**
 * `@soverain/soverain-ir` public surface — the §3.4 export manifest.
 *
 * Contract: specs/contracts/m1-interfaces.rn §3.4 — everything declared in §3.1
 * (`src/types.ts`) and §3.2 (`src/encode.ts`), flat, and nothing else. Guarded
 * path: changes cite [ADR-0005]. Consumers import from this module only; no deep
 * imports, ever (§0).
 */
export * from "./types.js";
export * from "./encode.js";
