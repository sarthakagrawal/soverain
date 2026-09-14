# renown-embed

**Status:** alpha — survey suite 31 pass / 0 fail / 0 skip; 1 gate; 3 consumers; README present in survey, measured 2026-09-14T08:11:12.580Z at fd29d2450a96abc68a6fc98b1effeb649a35f818.

Renown-embed provides deterministic embeddings and similarity over Renown manifests and indexed annotations.

It lets semantic retrieval compare atoms while pinning model identity and cached bytes.

Start with `src/index.ts`; `bun test packages/renown-embed` is the first proof command.

## Contract

The root exports manifest validation, char n-grams, embedding cache, similarity, near-atom, and runCli APIs.

## Verification

From the installed repository root, run `bun test packages/renown-embed`; zero passes, nonzero names failures.

## Ownership

Ownership is unresolved; package-local records name no accountable maintainer or contact path.

## Index

This package is a leaf with no child projects.
