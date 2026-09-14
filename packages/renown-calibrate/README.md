# renown-calibrate

**Status:** alpha — survey suite 36 pass / 0 fail / 0 skip; 0 gates; 0 consumers; README present in survey, measured 2026-09-14T08:11:12.580Z at fd29d2450a96abc68a6fc98b1effeb649a35f818.

Renown-calibrate computes calibration, declared pooling, and review reports from Renown datasets.

It turns judge outcomes and unresolved propositions into reproducible metrics and work queues.

Start with `src/index.ts`; `bun test packages/renown-calibrate` is the first proof command.

## Contract

The root exports calibrate, pool, reviewQueue, unresolvedPropositions, calibrationReport, their types, and runCli.

## Verification

From the installed repository root, run `bun test packages/renown-calibrate`; zero passes, nonzero names failures.

## Ownership

Ownership is unresolved; package-local records name no accountable maintainer or contact path.

## Index

This package is a leaf with no child projects.
