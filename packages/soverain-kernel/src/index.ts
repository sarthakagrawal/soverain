/**
 * The entire public surface of `@soverain/soverain-kernel`, flat.
 *
 * Contract: specs/contracts/m1-interfaces.md §2.4 — everything declared in
 * §2.1 (`src/types.ts`), §2.2 (`src/rule.ts`) and §2.3 (`src/evaluate.ts`), and
 * nothing else. Guarded path: changes here are contract changes.
 *
 * Consumers import from the package root only. No deep imports, ever (§0) —
 * `@soverain/soverain-ir` and every later milestone bind to this manifest, so a
 * module boundary can move without breaking a single caller.
 *
 * [ADR-0005]
 */
export * from "./types.ts";
export * from "./rule.ts";
export * from "./evaluate.ts";
