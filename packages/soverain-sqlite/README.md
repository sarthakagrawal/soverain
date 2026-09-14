# soverain-sqlite

**Status:** alpha — survey suite 15 pass / 0 fail / 0 skip; 0 gates; 22 consumers; README present in survey, measured 2026-09-14T08:11:12.580Z at fd29d2450a96abc68a6fc98b1effeb649a35f818.

Soverain-sqlite is the shared SQLite runtime, migration, path-resolution, and error seam.

It keeps database consumers portable across Bun and supported SQLite implementations.

Start with `src/index.ts`; `bun test packages/soverain-sqlite` is the first proof command.

## Contract

The root exports database types, openDatabase, migrate, path resolvers, migrations, and SqliteError.

## Verification

From the installed repository root, run `bun test packages/soverain-sqlite`; zero passes, nonzero names failures.

## Ownership

Ownership is unresolved; package-local records name no accountable maintainer or contact path.

## Index

This package is a leaf with no child projects.
