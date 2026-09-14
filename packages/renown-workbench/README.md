# renown-workbench

**Status:** alpha — survey suite 16 pass / 0 fail / 0 skip; 0 gates; 1 consumer; README present in survey, measured 2026-09-14T08:11:12.580Z at fd29d2450a96abc68a6fc98b1effeb649a35f818.

Renown-workbench provides pure view adapters for language-service and document-revision responses.

It validates hostile JSON before editors render completions, edits, previews, or revision actions.

Start with `src/language-views.ts`; `bun test packages/renown-workbench` is the first proof command.

## Contract

Its modules export language views, revision views, validation helpers, and RW0xx failures.

## Verification

From the installed repository root, run `bun test packages/renown-workbench`; zero passes, nonzero names failures.

## Ownership

Ownership is unresolved; package-local records name no accountable maintainer or contact path.

## Index

This package is a leaf with no child projects.
