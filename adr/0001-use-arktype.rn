# ADR-0001: Use ArkType for Runtime Validation

## Status

Accepted

## Context

The project needs runtime validation for data flowing between the orchestrator and subagent processes. Schemas must be defined once and infer static TypeScript types automatically to avoid type drift.

## Decision

Use ArkType v2.x as the sole runtime validation library. It provides:
- Concise schema definitions using string syntax
- Automatic TypeScript type inference
- Branded types support
- Small bundle size (~15KB)

## Consequences

- All external input validation uses `type()` from arktype
- Internal types (reports) can use plain TypeScript interfaces
- Adding a competing validation library (zod, yup, io-ts) requires a new ADR

## Affected Files

- `subagent/schema.ts` — primary schema definitions
- `subagent/hooks/dep-registry-schema.ts` — dependency registry validation
- Any future files importing from arktype
