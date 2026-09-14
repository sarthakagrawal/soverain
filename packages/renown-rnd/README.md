# renown-rnd

**Status:** alpha — survey suite 0 pass / 0 fail / 0 skip; 1 gate; 9 consumers; README present in survey, measured 2026-09-14T08:11:12.580Z at fd29d2450a96abc68a6fc98b1effeb649a35f818.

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
