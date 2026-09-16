# trust-core

**Status:** alpha — survey suite 0 pass / 0 fail / 20 skip; 0 gates; 0 consumers; README present in survey, measured 2026-09-16T16:05:44.863Z at 414bf737c6e80bffc435996b8af7adbbec266a0f.

Trust-core implements signed, encrypted, owner-controlled sharing across local and networked Renown resources.

It lets peers disclose scoped projections without transferring authority or exposing private source.

Start with `src/standalone-protocol.ts`; `bun test packages/trust-core` is the first proof command.

## Contract

Standalone-protocol.ts exports canonical encoding, identities, releases, grants, peers, streams, queries, and history verification.

Native-service.ts exports NativeMeshService; no package manifest defines a single public barrel.

## Verification

From the installed repository root, run `bun test packages/trust-core`; zero passes, nonzero names failures.

## Ownership

Ownership is unresolved; package-local records name no accountable maintainer or contact path.

## Index

This package is a leaf with no child projects.
