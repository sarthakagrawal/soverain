# harkness-providers

**Status:** alpha — survey suite 74 pass / 0 fail / 0 skip; 0 gates; 0 consumers; README present in survey, measured 2026-09-16T16:05:30.866Z at 414bf737c6e80bffc435996b8af7adbbec266a0f.

Harkness-providers resolves abstract Harkness tiers into concrete workspace or chat execution.

It uses subscriptions, keys, or local models while recording honest fallback and refusal.

Start with `package.json`; `bun test packages/harkness-providers` is the first proof command.

## Contract

Package.json exports requirement, catalog, config, launcher, fetcher, escape, workspace, chat, and mock.

It also exports registry, bridge, and build; no root subpath exists.

## Verification

From the installed repository root, run `bun test packages/harkness-providers`; zero passes, nonzero names failures.

## Ownership

Ownership is unresolved; package-local records name no accountable maintainer or contact path.

## Index

This package is a leaf with no child projects.
