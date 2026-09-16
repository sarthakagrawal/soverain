# renown-core

**Status:** alpha — survey suite 241 pass / 0 fail / 0 skip; 5 gates; 120 consumers; README present in survey, measured 2026-09-16T16:05:34.229Z at 414bf737c6e80bffc435996b8af7adbbec266a0f.

Renown-core implements grammar types, parsing, graphs, host profiles, canonicalization, and stripping.

It gives every Renown consumer one deterministic syntax and semantic foundation.

Start with `src/index.ts`; `bun test packages/renown-core` is the first proof command.

## Contract

The root exports versioning, names, types, profiles, parser, graph helpers, canonicalization, and strip APIs.

## Verification

From the installed repository root, run `bun test packages/renown-core`; zero passes, nonzero names failures.

## Ownership

Ownership is unresolved; package-local records name no accountable maintainer or contact path.

## Index

This package is a leaf with no child projects.
