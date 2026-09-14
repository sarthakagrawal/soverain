# harkness-run

**Status:** alpha — survey suite 59 pass / 0 fail / 0 skip; 1 gate; 7 consumers; README present in survey, measured 2026-09-14T08:11:12.580Z at fd29d2450a96abc68a6fc98b1effeb649a35f818.

Harkness-run executes processes against grounded scopes with broker authentication and append-only audit storage.

It validates representability and supervises scoped work while preserving explicit outcomes.

Start with `src/index.ts`; `bun test packages/harkness-run` is the first proof command.

## Contract

The root exports Landlock planning, LocalBroker, SQLite audits, and scoped spawning; CLI remains private.

## Verification

From the installed repository root, run `bun test packages/harkness-run`; zero passes, nonzero names failures.

## Ownership

Ownership is unresolved; package-local records name no accountable maintainer or contact path.

## Index

This package is a leaf with no child projects.
