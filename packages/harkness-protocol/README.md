# harkness-protocol

**Status:** alpha — survey suite 50 pass / 0 fail / 0 skip; 0 gates; 26 consumers; README present in survey, measured 2026-09-16T16:05:30.694Z at 414bf737c6e80bffc435996b8af7adbbec266a0f.

Harkness-protocol defines vendor-neutral wire types shared by conductors, clients, and providers.

It keeps heat, tier, move, provenance, verdict, and spread records portable across model vendors.

Start with `package.json`; `bun test packages/harkness-protocol` is the first proof command.

## Contract

Package.json exports heat, tier, provenance, move, verdict, and spread subpaths.

## Verification

From the installed repository root, run `bun test packages/harkness-protocol`; zero passes, nonzero names failures.

## Ownership

Ownership is unresolved; package-local records name no accountable maintainer or contact path.

## Index

This package is a leaf with no child projects.
