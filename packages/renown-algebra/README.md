# renown-algebra

**Status:** beta — survey suite 158 pass / 0 fail / 0 skip; 5 gates; 0 consumers; README present in survey, measured 2026-09-14T08:11:12.580Z at fd29d2450a96abc68a6fc98b1effeb649a35f818.

Renown-algebra parses and evaluates exact set algebra over indexed Renown annotations.

It gives workers deterministic expression, SQL-oracle, influence, ledger, and memoir evaluations.

Start with `src/index.ts`; `bun test packages/renown-algebra` is the first proof command.

## Contract

The root exports algebra AST, parsing, evaluators, rational influence graphs, and fused fold APIs.

## Verification

From the installed repository root, run `bun test packages/renown-algebra`; zero passes, nonzero names failures.

## Ownership

Ownership is unresolved; package-local records name no accountable maintainer or contact path.

## Index

This package is a leaf with no child projects.
