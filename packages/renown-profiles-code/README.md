# renown-profiles-code

**Status:** alpha — survey suite 101 pass / 0 fail / 0 skip; 1 gate; 1 consumer; README present in survey, measured 2026-09-14T08:11:12.580Z at fd29d2450a96abc68a6fc98b1effeb649a35f818.

Renown-profiles-code parses and strips Renown embedded in TypeScript, JavaScript, Python, and Rust hosts.

It lets code comments join Renown corpora without treating source files as Markdown.

Start with `src/index.ts`; `bun test packages/renown-profiles-code` is the first proof command.

## Contract

The root exports code profiles plus host resolution, parsing, and stripping APIs.

## Verification

From the installed repository root, run `bun test packages/renown-profiles-code`; zero passes, nonzero names failures.

## Ownership

Ownership is unresolved; package-local records name no accountable maintainer or contact path.

## Index

This package is a leaf with no child projects.
