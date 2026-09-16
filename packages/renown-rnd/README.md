# renown-rnd

**Status:** alpha — survey suite 0 pass / 0 fail / 0 skip; 1 gate; 9 consumers; README present in survey, measured 2026-09-16T16:05:44.774Z at 414bf737c6e80bffc435996b8af7adbbec266a0f.

Renown-rnd is a host-neutral document and Git-backed sequence revision engine.

It preserves visible Renown heads while pinning immutable revisions and lineage in Git.

Start with `src/index.ts`; `bun test packages/renown-rnd` is the first proof command.

## Contract

The root exports manifests, snapshots, projections, reconciliation, transactions, migration, and RndEngine APIs.

## Verification

From the installed repository root, run `bun test packages/renown-rnd`; zero passes, nonzero names failures.

## Ownership

Ownership is unresolved; package-local records name no accountable maintainer or contact path.

## Index

This package is a leaf with no child projects.
