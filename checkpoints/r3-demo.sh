#!/usr/bin/env bash
# R3 check-in demo — exercises the r3-interfaces §5.3 demo wave: the
# write-time surface (`@soverain/renown-lsp` + `@soverain/renown-mcp`) over
# a temp copy of the shared R3 corpus fixture, driven entirely through the
# FROZEN router (`renown-index/src/cli.ts`, ADR-0007) plus
# `conformance/renown-mcp/demo-driver.ts` (§0.5's fan-in-owned demo driver)
# for the two headless protocol sessions.
#
# Sequence: `entities scaffold` -> `entities refresh` -> `index` over a temp
# corpus, then `demo-driver.ts` drives an MCP session (serve-before-accept
# rejection -> accepted retry -> the `definition` tool) and an LSP session
# (completion-accept -> `renown/receipt` -> `.renown/receipts/lsp.jsonl`),
# then `entities audit --json` — the moment the identity claim becomes
# measurable: a non-null `informedUseRate` on stdout, first satisfied here
# (r3-interfaces §5.3).
#
# Strictly read-only over the repo except `dist/` (not touched by this demo)
# and the `mktemp -d` home/corpus this script creates outside the repo tree:
# no source writes, no git mutations, no network, never `~/.renown`.
set -euo pipefail

ROOT="$(git rev-parse --show-toplevel)"
cd "$ROOT"

fail() { echo "✗ $1" >&2; exit 1; }

command -v bun >/dev/null 2>&1 || fail "bun not found on PATH"

echo "Soverain R3 check-in — renown-lsp + renown-mcp (write-time surface)"
echo "repo root: $ROOT"

ROUTER="$ROOT/packages/renown-index/src/cli.ts"
DRIVER="$ROOT/conformance/renown-mcp/demo-driver.ts"
renown() { bun run --silent "$ROUTER" "$@"; }

echo
echo "== 0. wiring =="
for f in "$ROUTER" \
         packages/renown-lsp/src/server.ts \
         packages/renown-lsp/src/index.ts \
         packages/renown-mcp/src/server.ts \
         packages/renown-mcp/src/index.ts \
         "$DRIVER" \
         conformance/fixtures/renown-r3/corpus/renown-registry.json; do
  [ -s "$f" ] || fail "missing or empty: $f"
  echo "  ✓ $f"
done
echo "✓ bun $(bun --version)"

DEMO_HOME="$(mktemp -d)"
DEMO_ROOT="$(mktemp -d)"
cp -r conformance/fixtures/renown-r3/corpus/. "$DEMO_ROOT/"
export SOVERAIN_HOME="$DEMO_HOME"
trap 'rm -rf "$DEMO_HOME" "$DEMO_ROOT"' EXIT

echo
echo "== 1. entities scaffold + entities refresh + index over the temp corpus =="
renown entities scaffold --root "$DEMO_ROOT" --json >/dev/null || fail "entities scaffold failed"
echo "✓ entities scaffold"
renown entities refresh --root "$DEMO_ROOT" --json >/dev/null || fail "entities refresh failed"
echo "✓ entities refresh"
renown index "$DEMO_ROOT" --json >/dev/null || fail "index failed"
echo "✓ index"

echo
echo "== 2. demo-driver.ts: headless MCP + LSP sessions over both channels =="
bun "$DRIVER" "$DEMO_ROOT" || fail "conformance/renown-mcp/demo-driver.ts failed"

echo
echo "== 3. entities audit — the claim condition: a non-null informedUseRate =="
AUDIT_JSON="$(renown entities audit --root "$DEMO_ROOT" --json)"
echo "$AUDIT_JSON"
case "$AUDIT_JSON" in
  *'"schema":"renown-entities-audit/1"'*) : ;;
  *) fail "entities audit did not emit the renown-entities-audit/1 envelope" ;;
esac
case "$AUDIT_JSON" in
  *'"informedUseRate":null'*) fail "entities audit reported a null informedUseRate after both channels wrote receipts" ;;
esac
echo "✓ entities audit → renown-entities-audit/1, non-null informedUseRate"

echo
echo "R3 CHECK-IN: PASS"
