# renown-recall

**Status:** alpha — survey suite 65 pass / 0 fail / 0 skip; 0 gates; 2 consumers; README present in survey, measured 2026-09-14T08:11:12.580Z at fd29d2450a96abc68a6fc98b1effeb649a35f818.

Renown-recall performs rag-native retrieval over indexed Renown containment forests.

It ranks exact-rational matches and pairs structured retrieval with direct-search telemetry.

Start with `src/cli.ts`; `bun test packages/renown-recall` is the first proof command.

## Contract

Its modules export recall envelopes, dual search, gap adoption, telemetry, analysis, and CLI seams.

## Verification

From the installed repository root, run `bun test packages/renown-recall`; zero passes, nonzero names failures.

## Ownership

Ownership is unresolved; package-local records name no accountable maintainer or contact path.

## Index

This package is a leaf with no child projects.
