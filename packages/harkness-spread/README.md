# harkness-spread

**Status:** alpha — survey suite 148 pass / 0 fail / 0 skip; 0 gates; 0 consumers; README present in survey, measured 2026-09-16T16:05:32.210Z at 414bf737c6e80bffc435996b8af7adbbec266a0f.

Harkness-spread measures divergence and agreement among independently built versions.

It reports decision-axis, annotation, and behavioral channels separately, without collapsing them into one score.

Start with `package.json`; `bun test packages/harkness-spread` is the first proof command.

## Contract

Package.json exports rational, identity, decision-axis, rag-bag, behavioural, agreements, report, and spawn-runner subpaths.

## Verification

From the installed repository root, run `bun test packages/harkness-spread`; zero passes, nonzero names failures.

## Ownership

Ownership is unresolved; package-local records name no accountable maintainer or contact path.

## Index

This package is a leaf with no child projects.
