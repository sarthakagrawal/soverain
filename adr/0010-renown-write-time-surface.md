# ADR-0010: Wave-R3 write-time surface — LSP server, VS Code extension, MCP definition service

## Status

accepted (2026-08-13)

## Context

Wave R3 builds the write-time definition service that the versioned-identity claim is
conditioned on (`renown/renown-implementation-plan.md` §1: "the condition is a
toolchain property, so the VS Code extension and MCP server move … to the critical
path"; §3 Phase 3 WP3.1–3.3). Two new packages and the program's first product
dispatch as two streams plus a fan-in (7 tasks): `@soverain/renown-lsp` (stdio
language server), `products/renown-vscode` (LSP client + receipts UX), and
`@soverain/renown-mcp` (hand-rolled stdio JSON-RPC subset with serve-before-accept).
Per the milestone-entry protocol (architecture.md §2.2, ADR-0005…0008 pattern), the
binding contract is pre-committed as `specs/contracts/r3-interfaces.md` and the 7-task
DAG as architecture.md §2.6. Executors implement signatures verbatim; all R3
guarded-surface commits cite `[ADR-0010]`.

Numbering note: the advisory DAG (approved plan, 2026-08-12) assigned R3's contract
"ADR-0009"; ADR-0009 was consumed on 2026-08-13 by the conditioned H11 safety claim.
R3 is ADR-0010; R4's demo-freeze ADR shifts to ADR-0011.

## Decision

1. `specs/contracts/r3-interfaces.md` is the binding public-interface contract for
   Wave R3. It consumes m1/m2/r1/r2 without amending them; **no R3 task edits any
   existing source file**; the router stays ADR-0007-frozen (the `lsp`/`mcp` launcher
   rows resolve via the pinned lazy seams); the root manifests are untouched (the
   workspace glob already covers `products/*` — renown-vscode is the first member).
   The three tsconfig references + the build-health package-list extension land only
   in the R3 gate commit.
2. **Manifests for the three new homes** (scaffolds pre-committed): `renown-lsp`
   depends on `vscode-languageserver` + `vscode-languageserver-textdocument` +
   arktype + renown-core + renown-index + renown-identity; `renown-mcp` on arktype +
   the same three `@soverain` packages — **no MCP SDK, no transport dependency**;
   `products/renown-vscode` on `vscode-languageclient` + `@soverain/renown-lsp`
   (build-time bundling only), with `@types/vscode` + `@vscode/vsce` as
   devDependencies, `engines.vscode: "^1.91.0"`, language contribution
   `renown`/`.rn`, activation `onLanguage:renown`.
3. **New npm dependencies — five, all registry-governed, entries committed BEFORE the
   scaffolds** (`specs/contracts/r3-dependency-entries.json`, merged into
   `dependency-registry.json` by the orchestrator; the check-deps hook triggers only
   on root-manifest staging, but the registry entries are the binding governance
   regardless):
   - `vscode-languageserver` `^10.1.0` + `vscode-languageserver-textdocument`
     `^1.0.12` (capability: LSP server framework / text-document store). Hand-rolling
     declined: the LSP surface (capability negotiation, incremental sync, dozens of
     message types) is orders of magnitude larger than the MCP subset; these are the
     reference Microsoft implementations, MIT, pure JS.
   - `vscode-languageclient` `^10.1.0` (capability: VS Code LSP client; extension
     only).
   - `@types/vscode` `~1.91.0` (dev; tilde-pinned to the engine floor so type
     availability never exceeds `engines.vscode`).
   - `@vscode/vsce` `^3.9.0` (dev; the vsix packager — the adjudication below).
   Version pins were verified against the npm registry 2026-08-13:
   languageserver/client latest stable major = **10.1.0** (LSP 3.17 + ESM builds; the
   plan's advisory `^9` is superseded — v9 is CJS-only, and this is an ESM repo);
   `vscode-languageclient@10` floors the editor at `^1.91.0`, which propagates to
   `engines.vscode` and `@types/vscode`. Caveat recorded: `@vscode/vsce` lists
   `keytar` (native) as an **optional** dependency used only by publish/credential
   flows; `vsce package` never loads it, and the zero-native-dependency law
   (ADR-0003 §2) governs shipped runtime dependencies — an optional dev-time tool
   does not breach it. Declines reaffirmed/recorded: `@modelcontextprotocol/sdk`
   (7 tools, 5 methods — the hand-rolled NDJSON JSON-RPC subset is smaller than the
   SDK's API surface; plan standing choice), `@vscode/test-electron` (C3's human
   drive covers real-editor UX; headless mocked-vscode unit tests + packaged-artifact
   verification are the gate's evidence), `esbuild`/`webpack` (`bun build` is the
   repo's bundler and produces both extension bundles).
4. **The vsce adjudication:** `@vscode/vsce` ships as a devDependency of
   `products/renown-vscode` with a pinned `package` script (`bun run build && bunx
   vsce package --no-dependencies --allow-missing-repository --skip-license -o
   renown-vscode.vsix`), and the packaging is **headlessly verified** by the
   extension task's smoke (exit 0 + `unzip -l` listing must show
   `extension/package.json`, `extension/dist/extension.js`,
   `extension/dist/server.js`). The alternative — building the vsix only at C3
   handoff time — was declined: a gate-reproducible artifact beats a procedure, and
   C3 receives a file. The vsix is self-contained: bun bundles the client (external
   `vscode`) and the whole server (`src/server-main.ts` → `renown-lsp` src →
   `dist/server.js`), so `--no-dependencies` is sound.
5. **Receipts are THE identity-audit input** (the claim's condition,
   implementation-plan §1.2–1.3): R3 is the first and only writer of
   `renown-receipt/1` records (r2 §2.7, consumed byte-exactly; unknown fields still
   reject — R3 adds none). Sanctioned choices under that contract: file granularity =
   one JSONL per channel (`.renown/receipts/lsp.jsonl`, `mcp.jsonl`); LSP receipts
   fire on **completion-accept** via the LSP-standard post-insert command
   (`renown.recordReceipt`), carrying the served version + sha256 of the served
   definition text and the byte span where the accepted completion landed; MCP
   receipts fire on **serve** — the serve-before-accept rejection that carries the
   definition into the agent's context, and the proactive `definition` tool. The
   wave's fan-in proves the transition the whole program has been building toward:
   `renown entities audit` reports a **non-null informedUseRate** for the first time,
   fed by both channels, span-grain for LSP receipts — and the receipts-free audit
   still reports the honest nulls. The strong-identity claim continues to publish
   exactly as far as the audit numbers support (r2 §2.5 pins unchanged).
6. Design adjudications made by the r3 contract (recorded for visibility):
   - **The stdout law and the EOF-exit law** (r3 §0.2): stdio is the protocol
     channel — no non-protocol stdout bytes in either server, logs to stderr; both
     servers exit 0 promptly on stdin EOF, which keeps the R1
     resolution-conditional router suites green when the launcher verbs resolve.
   - **The router subprocess seam** (r3 §0.6): identity-shaped data
     (`entities audit/list/report/refresh`, `judge`) is obtained by spawning the
     frozen router and parsing its frozen envelopes — the R2 envelope-decoupling
     doctrine extended to a process boundary. `@soverain/renown-identity` exports
     `runCli` only (no library audit surface), and `runCli` owns process stdout;
     widening R2's frozen `src/index.ts` was declined. The seam is declared
     structurally in both packages (DocumentParser precedent, no cross-import) and is
     each package's sole designated spawn site; entry resolution rides the
     bun-vs-node runtime seam (src/cli.ts vs dist/cli.js).
   - **MCP protocol subset** (r3 §3.1): newline-delimited JSON-RPC 2.0 over stdio;
     `MCP_PROTOCOL_VERSION = "2025-06-18"` (the server always counter-offers its own
     version); methods `initialize`/`notifications/initialized`/`ping`/`tools/list`/
     `tools/call` only; unknown request → `-32601`, unknown notification → ignored,
     parse error → `-32700`, arrays (batching removed in 2025-06-18) → `-32600`,
     unknown tool or invalid arguments → `-32602`, premature request → `-32002`,
     handler exception → `-32603` with the process alive. The never-crash and
     serve-before-accept claims are stated in ADR-0009's conditioned form with named
     mechanisms: a seeded malformed-frame fuzz against the dispatch-table oracle, and
     a seeded session-script property whose oracle checks the served-set invariant —
     recorded transcripts are regression pins, not the verification method.
   - **Serve-before-accept semantics** (r3 §3.3): the rejection IS the serving — one
     rejection serves all unserved resolvable handles (batched, sorted), writes one
     receipt per handle, and the retry passes; parse-failed text passes the gate
     (fail-closed documents have no occurrences); card-less handles never gate
     (nothing to serve — the audit lints them instead). Session served-state is
     in-process only; receipts are the durable trace. The MCP server writes nothing
     to the corpus except receipts (the `entities scaffold` action and corpus-editing
     tools are recorded v1 fences), and query/inspect scope is fenced to
     written/scope selectors.
   - **LSP feature pins** (r3 §1): completion from the registry environment + cards
     (handles + declared tags; documentation carries the served definition;
     receipt command only on resolvable handles); hover = active definition excerpt
     + version + frozen/drift flags; diagnostics = parse/graph/RN006 envelopes
     mapped 1-based→0-based with a pinned UTF-8-byte↔UTF-16 conversion; dimension
     inlay hints; go-to-card via the active version's sequence span; near-atom
     hint diagnostics + quick-fix consuming `renown-near-atoms/1` **as a file**
     (`.renown/near-atoms.json` — one new r2 §0.3 layout row under this ADR),
     implemented server-side so every LSP client gets it. Custom methods
     `renown/audit`, `renown/card`, `renown/receipt` + the `renown.recordReceipt`
     command are the extension's whole private surface.
   - **Extension thinness** (r3 §2): all language intelligence lives in the server;
     the extension is client wiring + card preview (dependency-free escaped-HTML
     webview) + audit status bar with three pinned honest states (`% informed`,
     `no receipts`, `audit unavailable`). Runtime resolution: bun when spawnable,
     else the extension-host node (node:sqlite floor recorded as a C3 note). The
     mocked-vscode seam is pinned (`mock.module` over exactly `"vscode"` and
     `"vscode-languageclient/node"`).
   - **Extension bundle format — CJS, explicitly pinned twice** (r3 §2.4): the VS
     Code extension host `require()`s the manifest `main` and does not support ESM
     extension entry points, while `bun build --target node` emits ESM by default —
     so both build scripts carry an explicit `--format cjs` and the manifest
     declares `"type": "commonjs"` (never `"module"`). The server bundle's entry is
     `products/renown-vscode/src/server-main.ts`, a one-line always-start wrapper
     inside the extension's own write scope that imports `startLspServer` from
     `renown-lsp/src/server.ts` and unconditionally runs it: `if (import.meta.main)`
     has no reliable meaning inside a CJS bundle, so the bundled server never
     relies on it, while `server.ts` keeps its `import.meta.main` self-start for
     the bun-run src path the r3 §1.5 suites spawn.
   - **Error classes** RL (lsp) / RM (mcp), m1 §0 style, with a pinned JSON-RPC
     mapping table; the extension is a product and has none.
   - **The 0-of-0 `informedUseRate` ruling (R2 behavior stands as implemented):**
     when receipts exist but the corpus join finds zero handle occurrences, the R2
     audit reports `informedUseRate` 0, not null. The R2 envelope is frozen, and
     the R3 fan-in corpus has occurrences by construction, so the case cannot arise
     there; the semantics are revisited only if a real corpus surfaces it (then: a
     new ADR).
7. **C3 is a human boundary, not a gate item** (r3 §2.2.4): the merge gate verifies
   headless suites and the packaged vsix listing only; a human drives the real editor
   at checkpoint C3 (hover/completion/receipt UX), delivered as a handoff doc at R4.
   The gate does NOT substitute for C3.
8. **Parallel-stream ownership** (r3 §0.5): `renown-lsp/src/index.ts` is written only
   by the receipts task, `renown-mcp/src/index.ts` only by the identity-tools task
   (each stream's last package task), `[ADR-0010]`; the extension task owns
   `products/renown-vscode/**`; the transcripts fan-in owns `checkpoints/r3-demo.sh`,
   `conformance/node-smoke-r3.mjs`, and the demo driver; no `fixtures-r3.ts`. The
   §0.7 delegation-link ritual (six symlinks under
   `packages/renown-index/node_modules/@soverain/`) rides EVERY task's instructions —
   the R2 environmental-lockout incident is the reason.
9. **Frozen-artifact posture**: intended changes to existing frozen goldens — none;
   the full R2-close suite stays green under every task. New frozen artifacts under
   this ADR: the r3 §5.1 fixture inputs (corpus, near-atoms envelope, MCP transcripts,
   session seeds — tdd-authored), and at R3 close the r3 §6 envelope/method set:
   `renown-mcp-{check,compile,serve,definition,transcript}/1`, the seven-tool
   `tools/list` surface, `MCP_PROTOCOL_VERSION`, the custom LSP methods +
   `RecordReceiptArgs`, the receipts file granularity, the near-atoms layout row, and
   the vsix listing floor.

## Consequences

- R3 TaskRequests cite their r3 contract sections in `subagent_context`; every
  guarded commit (`*/src/index.ts`, `conformance/fixtures/**`) carries `[ADR-0010]`.
- The r3 §6 set freezes at R3 close; R4 (demo corpus, docs, the published audit
  numbers) consumes only envelopes. Changing `renown-receipt/1` remains a new-ADR
  event for everyone, including R3's writers.
- After R3, `informedUseRate` is live: R4's identity-audit report publishes the
  strong-identity claim exactly as far as the measured rate supports
  (implementation-plan §1.3) — the honest-residual pins of r2 §2.5 are unchanged and
  now have both a writer and a reader.
- The R3 gate: all merges + `checkpoints/r3-demo.sh` green from a clean checkout →
  root tsconfig gains the three references + build-health list extension →
  `bunx tsc -b --force` → Fable merge-gate review (explicit checklist items: the
  stdout law over whole recorded sessions, the EOF-exit law, receipt-write
  append-onlyness + pre-write validation, serve-set correctness, the §2.5 vsix
  listing, no corpus writes by the MCP server beyond receipts) → C3 handoff doc
  queued for R4 → wave close bookkeeping (DEVELOPMENT_PLAN/dev_status/DECISIONS).
- ADR-0011 is reserved for R4 (demo-corpus freeze + program close).

## References

ADR-0003 (zero-native-dependency law) · ADR-0005 §3 (scaffold export conditions) ·
ADR-0007 (frozen router + launcher seams; no-daemon amendment — the LSP is the
resident process) · ADR-0008 / r2-interfaces §2.7 (receipt shape), §2.5 (audit
honesty), §0.3 (`.renown/` layout) · ADR-0009 (conditioned universal claims;
mechanism-naming discipline) · `renown/renown-implementation-plan.md` §1, §3 P3, §6
(C3) · approved plan `implement-users-atlantic-01-dev-soverain-lexical-token.md`
(Wave R3 + advisory DAG).
