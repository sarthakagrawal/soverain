# private-store

**Status:** alpha — survey suite 9 pass / 0 fail / 0 skip; 0 gates; 20 consumers; README present in survey, measured 2026-09-14T08:11:12.580Z at fd29d2450a96abc68a6fc98b1effeb649a35f818.

Private-store provides encrypted local records, key rotation, and recovery envelopes.

It lets applications persist private JSON and files with authenticated encryption and recoverable keys.

Start with `src/index.ts`; `bun test packages/private-store` is the first proof command.

## Contract

The root exports key providers, AES-GCM sealing, recovery wrapping, and EncryptedRecordStore.

## Verification

From the installed repository root, run `bun test packages/private-store`; zero passes, nonzero names failures.

## Ownership

Ownership is unresolved; package-local records name no accountable maintainer or contact path.

## Index

This package is a leaf with no child projects.
