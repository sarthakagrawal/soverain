# renown-lsp

**Status:** alpha — survey suite 46 pass / 0 fail / 0 skip; 0 gates; 7 consumers; README present in survey, measured 2026-09-14T08:11:12.580Z at fd29d2450a96abc68a6fc98b1effeb649a35f818.

Renown-lsp provides language-server analysis, navigation, diagnostics, actions, hints, and receipt handling.

It gives editors a protocol-safe Renown authoring surface backed by canonical parsing and indexes.

Start with `src/index.ts`; `bun test packages/renown-lsp` is the first proof command.

## Contract

The root exports server lifecycle, editor features, position conversions, definition resolution, receipts, and runCli.

## Verification

From the installed repository root, run `bun test packages/renown-lsp`; zero passes, nonzero names failures.

## Ownership

Ownership is unresolved; package-local records name no accountable maintainer or contact path.

## Index

This package is a leaf with no child projects.
