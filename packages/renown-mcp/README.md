# renown-mcp

**Status:** alpha — survey suite 28 pass / 0 fail / 0 skip; 0 gates; 0 consumers; README present in survey, measured 2026-09-14T08:11:12.580Z at fd29d2450a96abc68a6fc98b1effeb649a35f818.

Renown-mcp serves Renown and identity capabilities through a gated Model Context Protocol server.

It exposes deterministic repository tools to MCP clients while validating sessions and tool inputs.

Start with `src/index.ts`; `bun test packages/renown-mcp` is the first proof command.

## Contract

The root exports protocol constants, server construction, message handling, identity tools, and runCli.

## Verification

From the installed repository root, run `bun test packages/renown-mcp`; zero passes, nonzero names failures.

## Ownership

Ownership is unresolved; package-local records name no accountable maintainer or contact path.

## Index

This package is a leaf with no child projects.
