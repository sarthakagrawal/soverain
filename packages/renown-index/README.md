# renown-index

**Status:** alpha — survey suite 153 pass / 0 fail / 0 skip; 7 gates; 79 consumers; README present in survey, measured 2026-09-16T16:05:36.130Z at 414bf737c6e80bffc435996b8af7adbbec266a0f.

Renown-index builds and queries persistent indexes for Renown corpora.

It makes declarations, occurrences, scopes, ASTs, compiled projections, and datasets addressable.

Start with `src/index.ts`; `bun test packages/renown-index` is the first proof command.

## Contract

The root exports database, registry, indexing, query, AST, adopt, compile, and dataset-export APIs.

## Verification

From the installed repository root, run `bun test packages/renown-index`; zero passes, nonzero names failures.

## Ownership

Ownership is unresolved; package-local records name no accountable maintainer or contact path.

## Index

This package is a leaf with no child projects.
