# renown-identity

**Status:** alpha — survey suite 68 pass / 0 fail / 0 skip; 1 gate; 10 consumers; README present in survey, measured 2026-09-14T08:11:12.580Z at fd29d2450a96abc68a6fc98b1effeb649a35f818.

Renown-identity manages definition cards, bindings, authored edits, judging, expansion, and drift vocabulary.

It keeps rag identities versioned, auditable, and resolvable across authored changes.

Start with `src/index.ts`; `bun test packages/renown-identity` is the first proof command.

## Contract

The root exports card locks, binding resolution, identity linting, judging, expansion, and registry APIs.

## Verification

From the installed repository root, run `bun test packages/renown-identity`; zero passes, nonzero names failures.

## Ownership

Ownership is unresolved; package-local records name no accountable maintainer or contact path.

## Index

This package is a leaf with no child projects.
