# harkness-native

**Status:** alpha — survey suite 56 pass / 0 fail / 12 skip; 0 gates; 3 consumers; README present in survey, measured 2026-09-14T08:11:12.580Z at fd29d2450a96abc68a6fc98b1effeb649a35f818.

Harkness-native houses Linux enforcement, frozen vectors, and advisory-versus-native parity batteries.

It tests whether grounded Harkness policy becomes matching kernel behavior without hiding skipped capabilities.

Start with `src/parity.ts`; `bun test packages/harkness-native` is the first proof command.

## Contract

It contains TypeScript batteries plus Rust policy, probe, launcher, and harkd crates.

## Verification

From the installed repository root, run `bun test packages/harkness-native`; zero passes, nonzero names failures.

## Ownership

Ownership is unresolved; package-local records name no accountable maintainer or contact path.

## Index

This package is a leaf with no child projects.
