# harkness-conductor

**Status:** alpha — survey suite 79 pass / 0 fail / 0 skip; 0 gates; 0 consumers; README present in survey, measured 2026-09-16T16:05:30.270Z at 414bf737c6e80bffc435996b8af7adbbec266a0f.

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
