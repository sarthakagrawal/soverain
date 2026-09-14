# harkness-conductor

**Status:** alpha — survey suite 79 pass / 0 fail / 0 skip; 0 gates; 0 consumers; README present in survey, measured 2026-09-14T08:11:12.580Z at fd29d2450a96abc68a6fc98b1effeb649a35f818.

Harkness-conductor is a pure scheduler and state machine for proprietary Harkness development runs.

It turns heat and inventory into divergent builds, tiered gates, and explicit next moves.

Start with `package.json`; `bun test packages/harkness-conductor` is the first proof command.

## Contract

It exports schedule, seeds, bar, and conduct subpaths declared by package.json.

## Verification

From the installed repository root, run `bun test packages/harkness-conductor`; zero passes, nonzero names failures.

## Ownership

Ownership is unresolved; package-local records name no accountable maintainer or contact path.

## Index

This package is a leaf with no child projects.
