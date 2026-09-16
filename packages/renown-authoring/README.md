# renown-authoring

**Status:** experiment — survey suite 0 pass / 0 fail / 0 skip; 1 gate; 1 consumer; README present in survey, measured 2026-09-16T16:05:34.131Z at 414bf737c6e80bffc435996b8af7adbbec266a0f.

Renown-authoring supplies host-neutral authoring, definition views, semantic transactions, and deterministic save history.

It lets editors and other consumers share canonical document operations without importing editor product source.

Start with `src/index.ts`; `bun test products/renown-vscode/test` is the first proof command for the extracted operations and their existing editor adapters.

## Contract

Consumers resolve public @soverain/renown-authoring exports from the Fleet-provided SOVERAIN2_ROOT. Bun uses source exports; Node uses compiled exports and declarations. Document-revision primitives remain owned by @soverain/renown-rnd.

## Verification

From the installed repository root, run `bun test products/renown-vscode/test` after the declared editor build prerequisite. A zero exit reports passing selected tests; retain skip and failure counts. The consuming applications also require candidate-bound Linux receipts.

There is no package-local runnable test suite. The current editor adapter suite passed 166 cases with zero failures and zero skips at committed source 414bf737c6e80bffc435996b8af7adbbec266a0f. That is consumer coverage, not an owned package suite.

## Ownership

Ownership is unresolved; the extracted package does not yet name an accountable maintainer or contact path.

## Index

This package is a leaf with no child projects.
