# writ-core

**Status:** alpha — survey suite 346 pass / 0 fail / 0 skip; 0 gates; 18 consumers; README present in survey, measured 2026-09-16T16:05:44.977Z at 414bf737c6e80bffc435996b8af7adbbec266a0f.

Writ-core manages Git-tracked libraries, typed desks, snapshots, and coordinated commits.

It makes file views and their histories deterministic without turning desks into grants.

Start with `src/index.ts`; `bun test packages/writ-core` is the first proof command.

## Contract

The root exports Git, tracking, desk, codegen, cross-repository, read, and history APIs.

## Verification

From the installed repository root, run `bun test packages/writ-core`; zero passes, nonzero names failures.

## Ownership

Ownership is unresolved; package-local records name no accountable maintainer or contact path.

## Index

This package is a leaf with no child projects.
