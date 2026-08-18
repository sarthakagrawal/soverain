# r3-interfaces — the pre-committed Wave-R3 write-time-surface contract

> **Status:** binding for all R3 TaskRequests · ADR-0010 · 2026-08-13 (system-architect).
> Packages (all NEW): `@soverain/renown-lsp`, `@soverain/renown-mcp`, and the program's
> first product, `products/renown-vscode`. Normative sources:
> `renown/renown-implementation-plan.md` §1 (versioned identity — the write-time
> service is the claim's condition) + §3 Phase 3 (WP3.1–3.3),
> `specs/contracts/r2-interfaces.md` (frozen, consumed — §2.1 cards/lock, §2.3 binding,
> §2.5 `renown entities` envelopes, **§2.7 `renown-receipt/1` — R3 WRITES these**,
> §2.8 drift vocabulary, §4.3.6 `renown-near-atoms/1`),
> `specs/contracts/r1-interfaces.md` §2.1 (the frozen router's `lsp`/`mcp` launcher
> seams), `specs/contracts/m1-interfaces.md` + `m2-interfaces.md` (frozen, consumed).
> Where this file names a signature, schema object, pinned string, method name, or
> encoding rule, it is final: executors implement it verbatim. Changing anything here =
> contract change (new ADR + conformance update, architecture.md §5).

## 0. Ground rules

### 0.1 Packages, product, and dependencies

| Home | Dependencies | Dev dependencies | tsconfig references |
|---|---|---|---|
| `packages/renown-lsp` (`@soverain/renown-lsp`) | `vscode-languageserver` `^10.1.0`, `vscode-languageserver-textdocument` `^1.0.12`, `arktype` `^2.2.0`, `@soverain/renown-core` `*`, `@soverain/renown-index` `*`, `@soverain/renown-identity` `*` | — | `../renown-core`, `../renown-index`, `../renown-identity` |
| `packages/renown-mcp` (`@soverain/renown-mcp`) | `arktype` `^2.2.0`, `@soverain/renown-core` `*`, `@soverain/renown-index` `*`, `@soverain/renown-identity` `*` — **no MCP SDK, no transport library: the JSON-RPC subset is hand-rolled (§3.1)** | — | `../renown-core`, `../renown-index`, `../renown-identity` |
| `products/renown-vscode` (`renown-vscode`, a VS Code extension — the first `products/*` workspace member; the root glob already covers it, **no root-manifest edit**) | `vscode-languageclient` `^10.1.0`, `@soverain/renown-lsp` `*` (build-time only: the server is bundled from its src; nothing else is imported) | `@types/vscode` `~1.91.0` (floor-aligned to `engines.vscode`), `@vscode/vsce` `^3.9.0` | `../../packages/renown-lsp` |

Scaffolds are pre-committed with the ADR-0005 §3 dual export conditions for the two
packages; the extension manifest carries `engines.vscode: "^1.91.0"`,
`main: "./dist/extension.js"`, `activationEvents: ["onLanguage:renown"]`, and the §2.1
contributes block. Dependency pins were **registry-verified 2026-08-13**:
`vscode-languageserver`/`vscode-languageclient` latest stable major is **10.1.0** (LSP
3.17 surface + ESM builds — the advisory `^9` is superseded; v9 is CJS-only);
`vscode-languageclient@10` floors the editor at VS Code `^1.91.0`, so `engines.vscode`
and `@types/vscode` pin there (tilde: types must not exceed the engine floor);
`@vscode/vsce@3.9` requires node ≥ 20 (repo floor 24 ✓) and carries `keytar` as an
**optional** native dependency used only by the publish/credential path — never loaded
by `vsce package` (recorded caveat; the zero-native-dependency law, ADR-0003 §2,
governs shipped runtime deps and is not breached by an optional dev-time tool).

**Dependency-registry entries land BEFORE the scaffolds commit** (check-deps gate;
capability keys in `specs/contracts/r3-dependency-entries.json`, merged by the
orchestrator: `lsp-server-framework`, `lsp-textdocument-store`, `lsp-client-vscode`,
`vscode-api-types`, `vscode-extension-packaging`). Note for the record: the pre-commit
hook triggers only when the ROOT `package.json` is staged; the registry entries are the
binding governance regardless of trigger mechanics. Declines recorded in ADR-0010:
`@modelcontextprotocol/sdk` (7 small tools, 5 methods — hand-rolled subset, plan
standing choice), `@vscode/test-electron` (C3 human drive covers real-editor UX, §2.6),
`esbuild`/`webpack` (bun is the repo bundler — `bun build` produces the extension
bundles, §2.5).

**No R3 package imports another R3 home, statically or dynamically, in any direction**,
except the extension's sanctioned build-time bundling of `renown-lsp`'s src (§2.5). The
inter-surface couplings are: (a) the r1 §2.1.2 launcher seams (`runCli(argv, env)` from
each package root; argv includes the verb); (b) frozen file formats and envelopes —
`renown-receipt/1` (r2 §2.7), `renown-lock/1`, `renown-entities-{report,audit}/1`,
`renown-judge/1`, `renown-near-atoms/1`, `renown-ast/1`, the m2 §2.5 query JSON; (c)
the LSP custom protocol methods (§1.4) between the extension and the server; (d) the
**router subprocess seam** (§0.6). The LSP and MCP servers never import each other; the
seam helper is declared structurally in both (DocumentParser precedent, r1 §3.4).

### 0.2 Inherited ground rules

m1 §0 error style, m2 §0 purity, and m2 §0 fail-closed apply verbatim. Failed documents
have no completion/hover/serve semantics. Process-spawning sites in R3 (all injected or
pinned): the router subprocess seam (§0.6 — one designated site per package), the
extension's server launch (via `vscode-languageclient`), and the packaging smoke's
`bunx vsce` + `unzip -l` subprocesses (§2.5, dev-time). Tests are hermetic: temp
`SOVERAIN_HOME`, temp corpus roots copied from fixtures; never touch `~/.renown`;
never assert a clean `git status`.

**The stdout law (new, absolute):** for both servers, stdio IS the protocol channel.
No code path in `renown-lsp` or `renown-mcp` may write a non-protocol byte to stdout
(no `console.log`; diagnostics/logging go to stderr). One stray byte corrupts framing;
conformance asserts protocol-clean streams over whole sessions.

**The EOF-exit law (new):** both servers, launched over stdio, exit `0` promptly when
stdin reaches EOF before or after initialization. This is what keeps the R1
resolution-conditional suites (`cli-r1.test.ts`, `dataset-and-verbs.test.ts`,
DECISIONS 2026-08-13 step-3a) green once the launcher verbs start resolving: their
delegation-branch probes spawn `renown lsp` / `renown mcp` with closed stdin and must
observe a clean exit, never a hang. Extra argv after the verb → one-line usage on
stderr, exit `2`.

### 0.3 R2 boundary and entry condition

The R2 fan-in (`conformance/renown-identity/` + `checkpoints/`) is executing as this
contract is authored: **no R3 pre-commit artifact and no R3 task touches those paths**
(the R3 demo files are new names, §5.3). R3 dispatch begins only after the R2 gate
closes — the shapes R3 writes and reads (`renown-receipt/1`, the audit/report/judge
envelopes, `renown-lock/1`) freeze at R2 close and are consumed here as law.

### 0.4 Stability laws

1. **No R3 task edits any existing source file.** All of `packages/renown-{core,index,
   profiles-code,algebra,identity,calibrate,embed}`, `packages/soverain-*`,
   `packages/harkness-*`, `packages/writ-core`, every existing conformance suite and
   fixture, the root `package.json` (the workspace glob already includes `products/*`),
   and the root `tsconfig.json` are untouched by all 7 tasks. The three tsconfig
   references (`renown-lsp`, `renown-mcp`, `products/renown-vscode`) + the
   `conformance/build-health.test.ts` package-list extension land only in the R3 gate
   commit. `renown-index/src/cli.ts` stays frozen: `lsp`/`mcp` arrive through the
   already-pinned launcher rows of the r1 §2.1 table.
2. **Frozen goldens untouched; intended frozen-golden changes this wave: none.** New
   frozen artifacts (all `[ADR-0010]`): the §5.1 fixture inputs, the MCP transcript
   fixtures, the §6 envelope/method set.
3. **Byte-identity of every existing verb is untouched.** R3 changes the behavior only
   of `renown lsp` and `renown mcp` (previously the pinned not-installed line, exit 2).
4. **`renown-receipt/1` is consumed byte-exactly as frozen** (r2 §2.7): arktype
   validation with unknown-field rejection; R3 adds no fields (that would be a new
   ADR). R3's sanctioned choice under r2 §2.7 ("R3 chooses file granularity") is
   §1.3.1: one file per channel.
5. **Universal claims are conditioned and mechanism-named** (ADR-0009 discipline —
   consequences ¶2). This contract makes three: the MCP never-crash claim (§3.1.8),
   the serve-before-accept invariant (§3.3.4), and the receipts-validity claim
   (§1.3.5). Each names its property/fuzz evidence mechanism in §5.2; enumerated
   vectors are regression pins, not the verification method.

### 0.5 Single-writer rules

- `packages/renown-lsp/src/index.ts`: written **only** by the receipts task (§1.3 —
  the stream's last package task), `[ADR-0010]`.
- `packages/renown-mcp/src/index.ts`: written **only** by the identity-tools task
  (§3.3), `[ADR-0010]`.
- `products/renown-vscode/**`: written **only** by the extension task (§2) after the
  pre-committed scaffold (`package.json`, `tsconfig.json`, `README.md`,
  `src/server-main.ts` — §2.4); it may add `.vscodeignore` and
  `.vscode/launch.json`.
- Each stream's first task is its package's manifest owner (expected: no manifest edits
  post-scaffold).
- `checkpoints/r3-demo.sh`, `conformance/node-smoke-r3.mjs`, and the demo driver
  `conformance/renown-mcp/demo-driver.ts`: owned by the transcripts fan-in task (§5.2.2
  — the wave's only multi-file task).
- **No `fixtures-r3.ts`**; suites use suite-local `new URL(...)` fixture constants
  (architecture.md §4 addendum 6).

### 0.6 The router subprocess seam (designated spawn site, declared per package)

`renown entities …` and `renown judge …` are CLI surfaces only (`@soverain/
renown-identity` exports `runCli`, not the audit/report builders — verified against its
shipped `src/index.ts`), and `runCli` writes to process stdout, which is the servers'
protocol channel. The pinned mechanism — **the envelope-decoupling doctrine extended to
a process boundary**: identity-shaped data is obtained by spawning the frozen router
and parsing its frozen envelopes. Never widen R2's package surface; never call
`runCli` in-process inside a stdio server.

Shape (declared structurally in `renown-lsp/src/server.ts` AND `renown-mcp/src/
identity-tools.ts`; no cross-import — DocumentParser precedent):

```ts
export interface RouterResult { readonly exitCode: number; readonly stdout: string; readonly stderr: string; }
export function routerEntry(): string;
export function runRouter(args: readonly string[], env: Readonly<Record<string, string | undefined>>): Promise<RouterResult>;
```

Pins: `routerEntry` resolves the `@soverain/renown-index` package directory as
`dirname(dirname(createRequire(import.meta.url).resolve("@soverain/renown-index")))`
— the ROOT export resolves to `src/index.ts` under bun (the `"bun"` condition) and
to `dist/index.js` under node, both exactly one level below the package dir;
resolving `"@soverain/renown-index/package.json"` instead would throw
ERR_PACKAGE_PATH_NOT_EXPORTED (the frozen manifest exports only `"."`) — then
returns `<dir>/src/cli.ts` when `process.versions.bun` is set, else `<dir>/dist/cli.js`
(the soverain-sqlite runtime-seam precedent). `runRouter` spawns
`[process.execPath, routerEntry(), ...args]` with stdin closed, stdout/stderr piped
(never inherited — the stdout law), the caller's env passed through (so
`SOVERAIN_HOME` and `RENOWN_JUDGE` reach the router). Spawn failure or non-JSON stdout
where an envelope is required → RL002/RM004. The seam is each package's only
process-spawning site.

### 0.7 The delegation-link environmental invariant (every executor's ritual)

The frozen router resolves future packages through
`packages/renown-index/node_modules/@soverain/<pkg>` links (gitignored; DECISIONS
2026-08-13). Any suite that drives the router — directly, via the §0.6 seam, or via
the launcher verbs — dies environmentally without them. **Every R3 TaskRequest's
instructions include this ritual verbatim, run from the worktree root before any
test invocation:**

```sh
mkdir -p packages/renown-index/node_modules/@soverain
for p in renown-algebra renown-identity renown-calibrate renown-embed renown-lsp renown-mcp; do
  ln -sfn ../../../$p "packages/renown-index/node_modules/@soverain/$p"
done
```

(The R2 identity-stream incident cluster — three burned attempts on an environmental
miss — is the reason this is a per-task ritual, not a pre-dispatch-only step.)

---

## 1. `@soverain/renown-lsp` — the write-time definition server (LSP)

Implementation-plan §1.2.2 made real: definitions are served at the moment of writing;
completion acceptance is receipted. The server is the program's **resident process**
(ADR-0007 §3.3: no daemon — this is it): it holds the long-lived environment, cards,
lock, and binding state.

### 1.1 `src/server.ts` — stdio lifecycle + corpus state (+ the audit/card requests)

1. **Lifecycle.** `startLspServer(env: Readonly<Record<string, string | undefined>>):
   Promise<number>` creates a `vscode-languageserver` connection over **stdio**
   (`createConnection(ProposedFeatures.all)` is not required; plain stdio connection),
   wires `TextDocuments` (from `vscode-languageserver-textdocument`, incremental sync),
   and resolves with the process exit code when the connection closes. `if
   (import.meta.main) …` starts it — protocol suites and the extension both spawn this
   module. EOF on stdin (before or after `initialize`) → clean exit `0` (§0.2).
2. **Corpus root.** From `initialize`: the first `workspaceFolders` entry's URI, else
   `rootUri`, decoded `file://` → path; neither → `process.cwd()`. The workspace root
   IS the corpus root (no walk-up — the editor opens the corpus). `clientInfo` is
   retained: the receipt `writer` is `"lsp:" + (clientInfo?.name ?? "unknown")` (§1.3).
3. **Capabilities** (the pinned set): incremental `textDocumentSync`;
   `completionProvider: {}` (no trigger characters — word-based); `hoverProvider`;
   `definitionProvider`; `inlayHintProvider`; `codeActionProvider`;
   `executeCommandProvider: { commands: ["renown.recordReceipt"] }`.
4. **Identity state.** Loaded lazily, cached, and shared by all features:
   the effective registry environment (`loadRegistryEnvironment`, m2 §2.2, over the
   corpus root + machine home); one `readCard` outcome per declared entity/proposition
   handle (card path from the lock when present, else the `entities/<handle>.rn`
   convention); `readLockFile(corpusRoot)`; the near-atoms envelope
   (`.renown/near-atoms.json`, §1.2.6) when present. **Invalidation:** on
   `workspace/didChangeWatchedFiles` (the server registers watchers for
   `entities/**`, `**/renown-registry.json`, `.renown/lock.json`,
   `.renown/near-atoms.json` when the client supports dynamic registration) and
   unconditionally on every `textDocument/didSave` — the deterministic path
   conformance drives.
5. **Position↔offset conversions** (exported for the sibling modules): LSP positions
   are UTF-16 code units; renown spans are UTF-8 **byte** offsets.
   `positionToByteOffset(text, position)` = UTF-8 byte length of the document prefix
   up to the position; `byteOffsetToPosition(text, byte)` inverts. RenownDiagnostic
   line/col (1-based, m1 envelope) map to 0-based LSP ranges through the same helper
   (`renownDiagnosticToRange(text, diag)`); ASCII documents degenerate to the identity
   mapping, and one multibyte vector pins the non-trivial branch.
6. **`renown/audit` request** (custom method, client→server; params `{}`): runs the
   §0.6 seam — `runRouter(["entities", "audit", "--root", corpusRoot, "--json"],
   env)` — and returns the parsed stdout envelope verbatim (`renown-entities-audit/1`,
   ok:true or ok:false, frozen at R2 close). Subprocess failure or non-JSON stdout →
   `{ ok: false, schema: "renown-entities-audit/1", errors: [{ code: "RL002",
   message }] }`. Never throws into the connection.
7. **`renown/card` request** (custom; params `{ uri: string, position: Position }`):
   resolves the occurrence at the position (§1.2.2's detection); if its name is a
   declared entity/proposition handle with a readable card, returns
   `{ handle, path, activeVersion, definitionText, frozen, driftKinds }` — `path`
   corpus-relative, `activeVersion`/`definitionText` null when frozen,
   `driftKinds` = the sorted distinct drift-annotation kinds across the card's
   versions; else returns `null`.
8. **The seam + state are testable without stdio**: `createServerState(corpusRoot,
   env)` is exported and pure-IO (reads files; no connection), used by §1.2's unit
   suites.

### 1.2 `src/features.ts` — completion, hover, diagnostics, inlay hints, go-to-card, near-atoms (2 subtasks)

Features apply to documents matching the ADR-0013 reach set (languageId `renown`, `markdown`, or `plaintext`, scheme `file`) — the r3 form named `renown`/`.rn` only
(profile via `profileForPath`, default markdown). A document whose parse fails has no
completion/hover/definition/inlay semantics (fail-closed); it has diagnostics.

1. **Completion** (`textDocument/completion`): the item set is derived from the
   identity state — one item per declared entity/proposition handle and one per
   declared tag name. Pins: handle items have `kind: 18` (Reference), tag items
   `kind: 14` (Keyword); `textEdit` replaces the maximal run of rag-name-class
   characters (`ragNamePattern`, m1) containing the request position (empty run →
   insert at position); a handle item whose active definition is resolvable (§1.3.2)
   additionally carries `documentation` (markdown `MarkupContent` **containing the
   active definition text verbatim and the active version atom**; the surrounding
   template is unpinned) and the receipt command
   `{ title: "renown: record receipt", command: "renown.recordReceipt", arguments:
   [RecordReceiptArgs] }` (§1.3.3). Handles without a resolvable definition complete
   bare — no documentation claim, no receipt command (receipts attest serving;
   nothing was served).
2. **Occurrence detection** (shared by hover/definition/card): parse the current
   document text (`parseDocument` under its profile); the occurrence at a position is
   the one whose lexeme span (`occurrenceLexeme`) contains the position's byte offset.
3. **Hover**: every parsed rag occurrence returns markdown contents. A handle with a
   readable definition **contains** the selected version atom and definition text,
   the literal `frozen` when the handle is frozen, and each distinct drift kind
   recorded on the card (sorted). A declared tag reports its dimension and modifier
   contract. An undeclared rag or a handle without a readable card reports that it
   needs a definition. Positions outside an occurrence still return null. Exact
   templates are unpinned. This total occurrence behavior is amended by ADR-0018.
4. **Diagnostics** (push model, on `didOpen` + every `didChange`, no debounce —
   determinism): `parseDocument` + `validateGraph` + `checkDeclarations` against the
   effective environment; every resulting RenownDiagnostic maps via §1.1.5 with
   `severity: 1` (Error), `code` = the RN code, `source: "renown"`. Plus the
   near-atom hints (rule 6). A clean document publishes an empty array (clearing).
5. **Inlay hints** (`textDocument/inlayHint`): for every occurrence in range carrying
   a scalar modifier whose tag name has a declared dimension: one hint positioned
   immediately after the modifier's closing `]`, `label: ": <dimension-name>"`,
   `kind: 1` (Type), `paddingLeft: true`.
6. **Near-atom hints + quick-fix** (renown-embed's envelope, decoupled as a file —
   the R2 pattern): when `<corpusRoot>/.renown/near-atoms.json` parses as
   `renown-near-atoms/1` (r2 §4.3.6), every occurrence whose name appears in any
   reported pair gets a `severity: 4` (Hint) diagnostic, `code: "near-atom"`, message
   containing both names and the pair's `cosineDistance`; `textDocument/codeAction`
   over such a diagnostic offers one `quickfix` action per counterpart —
   `title: "Replace with '<other>' (near-atom)"` — whose edit replaces exactly the
   occurrence's name token span. File absent or invalid → no near-atom diagnostics
   (honest degradation; never an error). The file is user/CI-produced:
   `renown similar --near-atoms --json > .renown/near-atoms.json` (layout row added
   under ADR-0010).
7. **Go-to-card** (`textDocument/definition`): occurrence at position is a declared
   handle with a readable card → one `Location` at the card file; range = the active
   version's sequence span (its `sequenceId` byte span, converted through the card
   bytes), or `[0,0]–[0,0]` when frozen/no-active. Else null.

### 1.3 `src/receipts.ts` — receipt recording on completion-accept (+ writes `src/index.ts` `[ADR-0010]`)

The claim mechanism (implementation-plan §1.2.2): the LSP serves the definition on
completion; **acceptance** is what gets receipted, via the LSP-standard post-insert
command. Any client honoring `CompletionItem.command` (VS Code does) produces receipts.

1. **File granularity (R3's sanctioned choice under r2 §2.7):** one JSONL file per
   channel — the LSP appends to `<corpusRoot>/.renown/receipts/lsp.jsonl`, the MCP to
   `.renown/receipts/mcp.jsonl` (§3.3). `mkdir -p` on first write; each record is one
   line of canonical JSON (sorted keys, single line) + `\n`, appended with the
   O_APPEND-equivalent (`fs.appendFileSync`); the two channels never share a file, so
   there is no cross-process interleaving.
2. **Serve resolution** (shared, exported `resolveActiveDefinition(state, handle)`):
   the lock's `activeVersion` when the lock is present and fresh enough to name one,
   else the card's active `DefinitionVersion`; the definition text is that version's
   `text`. Returns `{ version, text, card } | null` (frozen or card-less → null).
3. **`RecordReceiptArgs`** (the completion command's single argument, pinned):
   `{ handle: string, defVersion: string, contextSha256: string, uri: string,
   range: Range }` — `contextSha256` = lowercase-hex sha256 of the definition text
   that rode the item's documentation (computed at item-build time — the served
   bytes), `range` = the item's textEdit range.
4. **`workspace/executeCommand` handler for `renown.recordReceipt`**: builds and
   appends the `renown-receipt/1` record — `schema` pinned; `servedAt` = `new
   Date().toISOString()` (excluded from every determinism assertion, r2 §7.3);
   `channel: "lsp"`; `writer` per §1.1.2; `handle`/`defVersion`/`contextSha256` from
   the args; `document` = the corpus-relative forward-slash path of `uri` (null when
   the uri falls outside the corpus root); `span` = `{ startByte, endByte }` with
   `startByte` = byte offset of `range.start` in the **current** document text and
   `endByte = startByte + utf8ByteLength(handle)` (null when `document` is null).
   The record is arktype-validated against the r2 §2.7 shape **before** the append
   (invalid → RL004, nothing written); after a successful append the server sends the
   notification **`renown/receipt`** `{ handle, defVersion, channel: "lsp" }`
   (server→client — the extension's status-bar trigger).
5. **Receipts-validity claim (conditioned, ADR-0009 form):** every line this module
   writes parses under the r2 §2.7 arktype schema — enforced by construction (rule 4)
   and evidenced by the §5.2.2 property suite (seeded randomized accept sequences;
   every produced line re-validated). Malformed lines can therefore only enter
   `.renown/receipts/` from outside the toolchain; the audit already counts and skips
   them (r2 §2.5).
6. **`src/index.ts`** (this task, `[ADR-0010]`): exports `runCli`, `startLspServer`,
   `createServerState`, `resolveActiveDefinition`, `appendReceipt`,
   `parseReceiptLine` (arktype outcome — the node-smoke op), the conversion helpers,
   and the public types. `runCli(argv, env)`: `argv[0] === "lsp"`, no further args →
   `startLspServer(env)` (resolves when the server exits — the r1 §2.1.2 launcher
   law); extra args → usage line on stderr, exit `2`.

### 1.4 The custom protocol surface (frozen at R3 close)

| Method | Direction | Params → Result |
|---|---|---|
| `renown/audit` | client→server request | `{}` → `renown-entities-audit/1` envelope (§1.1.6) |
| `renown/card` | client→server request | `{ uri, position }` → card summary or null (§1.1.7) |
| `renown/receipt` | server→client notification | `{ handle, defVersion, channel: "lsp" }` (§1.3.4) |
| `renown.recordReceipt` | executeCommand | `[RecordReceiptArgs]` (§1.3.3) |

### 1.5 Protocol-level integration tests (the pinned test transport)

The §5.2.1 suites spawn the real server headlessly: `Bun.spawn([process.execPath,
"<pkg>/src/server.ts"])` with piped stdio, speaking the **LSP base protocol**
(`Content-Length: N\r\n\r\n<utf8 json>` frames — the transport pin; no IPC, no
sockets). The suite-local minimal client is test code (tdd-authored); `clientInfo.name`
is pinned `"conformance"` so `writer` is deterministic (`"lsp:conformance"`).

---

## 2. `products/renown-vscode` — the editor product (LSP client + receipts UX)

The extension is deliberately thin: **all language intelligence lives in the server**
(any LSP client gets completion/hover/diagnostics/receipts for free); the extension
contributes client wiring, the card preview, and the audit status bar. It consumes
`@soverain/renown-lsp` only (§0.1).

### 2.1 Manifest pins (pre-committed scaffold)

`name: "renown-vscode"`, `publisher: "soverain"`, `displayName: "Renown"`,
`engines: { vscode: "^1.91.0" }`, `main: "./dist/extension.js"`,
`type: "commonjs"` (the host `require()`s `main` — §2.4),
`activationEvents`: **amended by ADR-0013** to cover the reach set (`onLanguage:renown`, `onLanguage:markdown`, `onLanguage:plaintext`) — the r3 form `["onLanguage:renown"]` left the extension inert in the files annotations actually live in (commands auto-activate ≥ 1.74);
`contributes.languages: [{ id: "renown", extensions: [".rn"], aliases: ["Renown"] }]`;
`contributes.commands: ["renown.showCard" ("Renown: Show Entity Card"),
"renown.refreshAudit" ("Renown: Refresh Audit Status")]`. `private: true` (repo law;
`vsce package` does not reject it — the publish path would, and never runs here).

### 2.2 `src/extension.ts` — activation and client wiring (2 subtasks)

1. **`activate(context)`** constructs one `LanguageClient` (id `"renown"`, name
   `"Renown"`): `documentSelector` — **amended by ADR-0013** to the three-filter reach array (`renown`, `markdown`, `plaintext`, each with `scheme: "file"`); the r3 form was `[{ language: "renown" }]`. Code hosts are deliberately EXCLUDED: `renown-lsp` does not depend on `renown-profiles-code` and `profileForPath` returns null for `.ts`/`.py`, so they would fall back to `markdownProfile` and lex `^` operators as rag occurrences. `serverOptions` runs
   the **bundled** server `context.asAbsolutePath("dist/server.js")` with
   `transport: TransportKind.stdio` and `runtime` = `"bun"` when a `bun` executable
   is spawnable (probe once; the repo's primary runtime), else the extension host's
   node (recorded C3 limitation: index/audit paths need `node:sqlite`, Node ≥ 22.5 —
   the status bar then shows its honest unavailable state). Dev override: when
   `process.env.RENOWN_LSP_SERVER_PATH` is set, that path is the server module (F5
   development against src). `activate` returns `{ client }` (testability);
   `deactivate` stops the client.
2. **Card preview** (`renown.showCard`): sends `renown/card` with the active editor's
   uri + cursor position; on a non-null result opens a `WebviewPanel` (viewType
   `"renownCard"`, `ViewColumn.Beside`) whose HTML is dependency-free: an escaped
   `<pre>` of the definition text under a header carrying the handle, version, and
   frozen/drift metadata. HTML-escaping is mandatory (definition text is corpus
   input). Null result → `window.showInformationMessage("No entity card at cursor")`.
3. **Audit status bar**: one `StatusBarItem` (right). Refresh = send `renown/audit`;
   render pins: rate non-null → `Renown: <round(rate*100)>% informed`; envelope ok
   with `informedUseRate: null` → `Renown: no receipts`; request/envelope failure →
   `Renown: audit unavailable`. Tooltip = the counts (records, rawUses, findings).
   Triggers: activation, the `renown/receipt` notification (client.onNotification),
   and the `renown.refreshAudit` command.
4. **The C3 boundary (contract-stated):** the merge gate verifies the headless suite
   and the packaged artifact only. **A human drives the real editor at checkpoint C3**
   (hover/completion/receipt UX approval, implementation-plan §6) — delivered as a
   handoff doc at R4; the gate does NOT substitute for C3.

### 2.3 The mock seam (pinned for unit tests)

The extension reaches the editor API **only** through `import * as vscode from
"vscode"` and the client library only through `import { … } from
"vscode-languageclient/node"` — no other module touches either, and module top-level
runs no vscode calls (everything inside `activate`/`deactivate`). Unit tests
(bun test) mock **both specifiers** with `mock.module("vscode", …)` /
`mock.module("vscode-languageclient/node", …)` before importing `src/extension.ts`,
then drive `activate` with a fake `ExtensionContext`. Asserted: client construction
args (selector, stdio transport, server path), showCard round-trip + escaping, status
bar text for all three §2.2.3 states, notification-triggered refresh, deactivate
stops the client.

### 2.4 Bundling (bun, no new bundler dep — CJS, pinned)

VS Code's extension host `require()`s the manifest `main` (ESM extension entry
points are unsupported), and `bun build --target node` emits ESM by default — so
**both bundles are explicitly CJS** and the manifest declares `"type": "commonjs"`.
`build:client`: `bun build src/extension.ts --outfile dist/extension.js --target
node --external vscode --format cjs`. `build:server`: `bun build
src/server-main.ts --outfile dist/server.js --target node --format cjs` (node
builtins stay external automatically; `vscode-languageserver` bundles in).
`src/server-main.ts` (pre-committed scaffold; task #4's write scope) is the
one-line always-start server entry: it imports `startLspServer` from
`../../../packages/renown-lsp/src/server.ts` (the §0.1-sanctioned build-time
bundling path) and unconditionally runs `startLspServer(process.env).then((c) =>
process.exit(c))` — `if (import.meta.main)` has no reliable meaning inside a CJS
bundle, so the bundled server never relies on it, while `server.ts` keeps its
`import.meta.main` self-start for the bun-run src path the §1.5 suites spawn. tsc
(`tsconfig.json`, outDir `out-tsc`) is typecheck-only — `dist/` belongs to bun.

### 2.5 Packaging — the vsce adjudication (ADR-0010)

**Adjudicated: `@vscode/vsce` as a devDependency + a `package` script, headlessly
verified** (over the alternative of building the vsix only at C3 handoff time):
the artifact is then reproducible at every gate, and C3 receives a file, not a
procedure. Script pin: `bun run build && bunx vsce package --no-dependencies
--allow-missing-repository --skip-license -o renown-vscode.vsix`
(`--no-dependencies` because the bundles are self-contained). The packaging smoke
(subtask 2) runs the script as a subprocess and asserts: exit `0`; the vsix exists;
`unzip -l renown-vscode.vsix` lists `extension/package.json`,
`extension/dist/extension.js`, and `extension/dist/server.js` (`unzip` is a recorded
dev-machine tool assumption, like `git`). If the resolved vsce version still prompts
headlessly, the executor adds the missing non-interactive flag — the pinned OUTCOME is
the exit-0 + listing assertion.

---

## 3. `@soverain/renown-mcp` — the agent-facing definition service (MCP)

Hand-rolled stdio JSON-RPC subset (the SDK decline stands: 5 methods, 7 tools —
smaller than the SDK's surface). The server makes the versioned-identity condition
hold for LLM writers: **serve-before-accept** with receipts.

### 3.1 `src/server.ts` — framing, lifecycle, dispatch, the four deterministic tools

1. **Framing (pinned):** newline-delimited JSON-RPC 2.0 over stdio — one message per
   LF-terminated line; messages contain no embedded newlines (the MCP stdio
   transport). Stdout carries protocol lines only (§0.2); logs go to stderr.
2. **Protocol version pin:** `export const MCP_PROTOCOL_VERSION = "2025-06-18"`.
   `initialize` → result `{ protocolVersion: MCP_PROTOCOL_VERSION, capabilities:
   { tools: {} }, serverInfo: { name: "renown-mcp", version: "0.1.0" } }` — the
   server always answers with its own version (spec-conformant counter-offer;
   the client disconnects if unsupported). `clientInfo` is retained for the receipt
   writer (`"mcp:" + (clientInfo?.name ?? "unknown")`).
3. **Lifecycle:** `notifications/initialized` accepted (no reply); `ping` → `{}`
   (allowed any time); any other request before `initialize` completes → error
   `-32002` ("server not initialized"). EOF on stdin → exit `0` (§0.2).
4. **Dispatch law:** unknown request method → `-32601` (method not found — never a
   crash; this covers every MCP capability the subset omits: resources, prompts,
   logging, sampling, progress, cancellation, `structuredContent`); unknown
   **notification** → ignored silently; a line that is not valid JSON → `-32700`
   with `id: null`; a JSON value that is not a single request/notification object
   (arrays included — 2025-06-18 removed batching) → `-32600`; `tools/call` with an
   unknown `name` or arguments failing the tool's arktype validation → `-32602`;
   handler exceptions → `-32603`, server stays up.
5. **`tools/list`** → the seven tools sorted by name (`ast, check, compile,
   definition, entities, judge, query`), each `{ name, description, inputSchema }`
   with the §3.2/§3.3 JSON Schemas (draft-07 style: `type: "object"`, `properties`,
   `required`, `additionalProperties: false`).
6. **Tool results:** every success = `{ content: [{ type: "text", text:
   <one JSON envelope> }] }`; every tool-level failure = the same shape with
   `isError: true` and a uniform failure envelope `{ ok: false, schema: "<tool
   schema>", errors: [{ code, message }] }` (m1 §0 style — tool errors are results,
   protocol errors are JSON-RPC errors, per MCP).
7. **The four deterministic tools** (in-process library calls; no subprocess):
   - **`check`** — input `{ root: string (required), text: string (required),
     path?: string, profile?: "markdown" | "text" }` (profile default: by `path` via
     `profileForPath`, else markdown; code profiles are a recorded v1 fence — this
     package does not depend on renown-profiles-code). Runs `parseDocument` +
     `validateGraph` + `checkDeclarations` against `loadRegistryEnvironment(root,
     env)`. Envelope **`renown-mcp-check/1`**: `{ ok, schema, path, profile,
     diagnostics: RenownDiagnostic[] }`, `ok` ⇔ diagnostics empty. Subject to the
     §3.3 serve gate.
   - **`compile`** — input `{ root, text (required), path?, profile?, map?:
     boolean }`. `compileWithMap` (r1 §2.4); envelope **`renown-mcp-compile/1`**:
     `{ ok: true, schema, output, map: LineMap | null }`; failed compile → the
     uniform failure envelope carrying the diagnostics. Subject to the serve gate.
   - **`ast`** — input `{ root, text (required), path?, profile? }`. `astDocument`
     (r1 §2.2); the result text IS the frozen `renown-ast/1` envelope verbatim
     (pass-through — envelopes are the API).
   - **`query`** — input `{ root (required), db?: string, mode: "written" | "scope"
     (required), selector: string (required) }`. `openIndex` + `parseSelector` +
     `queryWritten`/`queryScope`; the result text is the m2 §2.5 `--json` object
     verbatim (frozen). No index → the uniform failure envelope (RM005 wrapping the
     RX003 condition). Inspect modes and identity flags: recorded v1 fences (agents
     query; inspection is an interactive surface, expansion rides the router).
8. **Never-crash claim (conditioned, ADR-0009 form):** for any byte sequence
   presented as stdin lines, the server emits only pinned responses/silence per rule
   4 and never exits before EOF — **as evidenced by the §5.2.2 seeded malformed-frame
   fuzz** (generator over valid/near-valid/garbage frames; oracle = the rule-4
   dispatch table; the property is "response classified per table ∧ process alive").
   Enumerated vectors are regression pins only.
9. **Composition seam:** `createMcpServer(options: { state; gate?: ServeGate;
   extraTools?: readonly ToolDef[] })` — server.ts declares `ServeGate`
   (`{ intercept(tool: "check" | "compile", input, session): Promise<GateOutcome> }`)
   and applies it before check/compile execution; §3.3 supplies the implementation
   and the three identity tools. `handleMessage(server, line): Promise<string |
   null>` is exported pure-ish (the node-smoke op drives one `initialize` line
   through it).

### 3.2 Session state

In-process only (pinned — my task's law and ADR-0007 §3.3's no-daemon stance): the
served-set is a `Map` keyed `"<corpusRoot>\u0000<handle>"` (separator is U+0000,
`corpusRoot + "\u0000" + handle` — a byte that cannot occur in paths or handles),
one per server process; no file, no cross-session memory. A new session (new
process) starts unserved — by design: receipts are the durable trace, sessions
are not.

### 3.3 `src/identity-tools.ts` — serve-before-accept + the three identity tools (+ writes `src/index.ts` `[ADR-0010]`)

1. **Definition resolution** (same rule as §1.3.2, declared here structurally):
   lock-active version else card-active; text = that version's `text`; frozen or
   card-less → unresolvable.
2. **The serve gate** (implements §3.1.9's `ServeGate`, applied to `check` and
   `compile`): parse the submitted `text` under its profile; when the parse succeeds,
   collect the distinct occurrence names that are declared entity/proposition handles
   in the effective environment; those that are **unserved this session AND
   resolvable** trigger the rejection. (A failed parse has no occurrences — m2
   fail-closed — so the gate passes through and `check` reports the diagnostics;
   unresolvable handles never gate — nothing exists to serve, and the audit already
   lints `handle-without-card`.)
3. **The rejection IS the serving.** Gate result envelope **`renown-mcp-serve/1`**
   (returned with `isError: true`):
   ```jsonc
   { "ok": false, "schema": "renown-mcp-serve/1", "rejection": "serve-before-accept",
     "tool": "check", "served": [ { "handle": "e_acme-corp", "version": "def-v2",
         "card": "entities/e_acme-corp.rn", "definition": "<the full active definition text>",
         "contextSha256": "<lowercase hex>" } ],
     "note": "first use of a handle in a session must follow definition service (renown-implementation-plan §1.2.2); the definition(s) above are now served — retry the call" }
   ```
   `served` is sorted by handle and covers **all** unserved handles at once (one
   round-trip). For each entry, atomically with the response: one `renown-receipt/1`
   line appends to `.renown/receipts/mcp.jsonl` (§1.3.1 granularity; canonical-JSON
   line; arktype-validated pre-write) with `channel: "mcp"`, `writer` per §3.1.2,
   `defVersion`/`contextSha256` from the served entry, `document` = the call's
   corpus-relative `path` (null when absent), `span` = the byte span of the handle's
   first occurrence in the submitted text when `path` is present (else null); and the
   handle is marked served. The retried call then passes the gate.
4. **Serve-before-accept invariant (conditioned universal, ADR-0009 form):** in any
   session, no `check`/`compile` call over parseable text containing a resolvable
   declared handle succeeds unless that handle was previously served (by a gate
   rejection or the `definition` tool) — **as evidenced by the §5.2.2 seeded
   session-script property** (randomized tool-call sequences over the fixture corpus;
   oracle predicate: every non-rejected check/compile has served-set ⊇ its resolvable
   handles; every rejection's `served` = exactly the unserved-resolvable set) and by
   the recorded transcripts as regression pins.
5. **`definition`** — input `{ root (required), handle (required) }`: proactive
   serving. Resolvable → envelope **`renown-mcp-definition/1`** `{ ok: true, schema,
   handle, version, card, definition, contextSha256, receiptRecorded: true }`, with
   the receipt (document/span null) appended and the handle marked served;
   unresolvable → uniform failure (RM005). This is the polite path an informed agent
   uses before writing.
6. **`entities`** — input `{ root (required), action: "list" | "report" | "audit" |
   "refresh" (required), handle?: string }`: the §0.6 router seam —
   `runRouter(["entities", action, ...(handle ? ["--handle", handle] : []),
   "--root", root, "--json"], env)` — result text = the router's stdout envelope
   verbatim (frozen `renown-entities-*/1`; exit 1 still carries a valid envelope and
   is NOT `isError` — findings are results, r2 exit law). Exit 2 / non-JSON → uniform
   failure (RM004). `scaffold` is deliberately absent: the MCP server writes nothing
   to the corpus except receipts in v1 (recorded fence — agent-driven corpus writes
   are a later, gated decision).
7. **`judge`** — input `{ root (required), handle (required), kind: "edit-drift" |
   "raw-use-binds" | "same-as" (required), against?: string, provider?: "recorded" |
   "claude" (default "recorded"), fixtures?: string, write?: boolean (default
   false) }`: the router seam again (`judge` verb, flags mapped 1:1); result text =
   `renown-judge/1` verbatim. The `RENOWN_JUDGE=claude` interlock is inherited
   unchanged through the env passthrough — CI never sets it (r2 §2.4.2).
8. **`src/index.ts`** (this task, `[ADR-0010]`): exports `runCli`, `createMcpServer`,
   `handleMessage`, `MCP_PROTOCOL_VERSION`, the tool table, and public types.
   `runCli(argv, env)`: `argv[0] === "mcp"`, no further args → serve stdio until EOF,
   resolve `0`; extra args → usage, exit `2`.

---

## 4. Error classes (one class per package, m1 §0 style)

**RL — `@soverain/renown-lsp`** (`RenownLspError`):

| Code | Meaning |
|---|---|
| RL001 | corpus root unresolvable / unreadable at initialize |
| RL002 | router subprocess failed or produced non-envelope stdout (§0.6) |
| RL003 | receipt append failed (IO) |
| RL004 | receipt record failed pre-write validation (a bug surfaced before any byte lands) |
| RL005 | internal invariant violation |

**RM — `@soverain/renown-mcp`** (`RenownMcpError`):

| Code | Meaning |
|---|---|
| RM001 | framing violation on OUR side (an outbound message would embed a newline — thrown, never emitted) |
| RM002 | unknown tool name (surfaces as JSON-RPC `-32602`) |
| RM003 | tool input failed schema validation (surfaces as `-32602`) |
| RM004 | router subprocess failed or produced non-envelope stdout (§0.6) |
| RM005 | corpus/index/definition unavailable for the requested operation |
| RM006 | internal invariant violation (surfaces as `-32603`) |

JSON-RPC error mapping (pinned): parse `-32700` · invalid request/batch `-32600` ·
method not found `-32601` · unknown tool / invalid params `-32602` · internal
`-32603` · not initialized `-32002`. `products/renown-vscode` has no error class:
it is a product, not a library — failures surface through the §2.2.3 status states
and `window.show*Message`.

## 5. Fixtures and conformance

### 5.1 Pre-committed fixture inputs (`[ADR-0010]`, tdd-authored at pre-dispatch)

The architect writes md/json only; `.rn`/corpus/transcript sources are tdd-authored
(ADR-0007 §5.1 precedent). Committed before the first R3 dispatch:

| File | Content |
|---|---|
| `conformance/fixtures/renown-r3/corpus/` | a no-git corpus shared by both channels' suites: `renown-registry.json` (registry@2 declaring `e_acme-corp`, `e_widget`, `prop_q3-ship` + the r2 §2.8 drift vocabulary); `entities/e_acme-corp.rn` (clarify chain def-v1→def-v2 active — hover/completion/serve target), `entities/e_widget.rn` (single def-v1 active), `entities/prop_q3-ship.rn` (def-v1 active); **no card for nothing** — every declared handle resolvable except one extra declared handle `e_orphan` (card-less: the gate-skip + bare-completion vector); `docs/notes.md` with informed-shaped occurrences, one scalar-modifier occurrence on a declared tag (inlay vector), and one occurrence each of the near-atom pair |
| `conformance/fixtures/renown-r3/corpus/.renown/near-atoms.json` | a handwritten `renown-near-atoms/1` envelope (one pair over names present in `docs/notes.md`, one control pair over absent names) — the §1.2.6 vector; **no `.renown/receipts/`** in the fixture (servers create it in temp copies; the audit's null→non-null transition must be observable) |
| `conformance/fixtures/renown-mcp/transcripts/*.json` | recorded sessions in the §5.2.2 transcript format: `handshake.json` (initialize/initialized/ping/tools-list), `serve-loop.json` (check → serve rejection → retry accepted → definition → entities audit), `dispatch-errors.json` (unknown method, premature request, invalid params, unknown tool, batch array, parse-error line) |
| `conformance/fixtures/renown-mcp/session-seeds.json` | `{ "seeds": [ints], "ciCases": 150, "maxCalls": 8 }` for the §3.3.4 property generator and the §3.1.8 fuzz |

**Fixture homes are deliberately asymmetric (pinned):** shared-by-both-channels
inputs live under the wave-named home (`conformance/fixtures/renown-r3/`);
channel-specific inputs under the package-named home matching the suite directory
(`conformance/fixtures/renown-mcp/`) — neither the tdd author nor a future wave
"unifies" the two.

**Transcript format `renown-mcp-transcript/1`** (frozen): `{ "schema":
"renown-mcp-transcript/1", "steps": [ { "send": <object | rawLine string>, "expect":
<response object | null> } ] }` — `null` expect = notification (no reply);
comparison normalizes `servedAt` values and nothing else (`writer` is deterministic:
`clientInfo.name` is pinned `"conformance"` in every fixture).

### 5.2 Conformance suites

**Receipts-writer strictness (both channels):** the frozen R2 receipt READER is
permissive (`handle`/`servedAt`/`contextSha256` validate as plain strings), so the
R3 receipts-writer suites must pin strict emission — grammar-valid handle, ISO-8601
UTC `servedAt`, lowercase-hex 64-char `contextSha256` — on every receipt either
channel writes.

**§5.2.1 LSP protocol suites** (ride the lsp stream's package tests;
`packages/renown-lsp/test/`): unit suites per module against `createServerState` over
a temp fixture-corpus copy, plus — landing with the receipts task — the stdio
protocol suite over the §1.5 transport: initialize (capabilities shape) → didOpen →
completion (item pins, documentation contains definition text, command present; bare
item for `e_orphan`) → executeCommand → `renown/receipt` notification →
`.renown/receipts/lsp.jsonl` line validates + fields match (modulo `servedAt`) →
`renown/audit` (after a suite-setup router `index` run) returns **non-null
`informedUseRate`** → hover/definition/inlay/near-atom codeAction vectors →
diagnostics mapping (one RN vector + the multibyte conversion vector) → shutdown/exit
+ the EOF-exit check.

**§5.2.2 `conformance/renown-mcp/transcripts.test.ts`** (the wave fan-in, 2
subtasks): (a) transcript replay — every §5.1 fixture transcript byte-checks against
a live server (spawned per §1.5's spawn pattern, NDJSON framing); the §3.1.8
malformed-frame fuzz and the §3.3.4 session-script property, both seeded from
`session-seeds.json`, with deep sweeps env-gated (`RENOWN_MCP_DEEP=1`) and the seeded
CI subset always on; every receipt line produced anywhere in the suite re-validated
(§1.3.5). (b) **the cross-channel audit integration** — the moment the identity claim
becomes measurable: one temp corpus; a scripted LSP session accepts a completion
(writes `lsp.jsonl`); a scripted MCP session triggers a serve rejection (writes
`mcp.jsonl`); router `entities audit --json` then reports `receipts.files == 2`,
non-null `informedUseRate`, span-grain join for the LSP receipt; and the same audit
on a receipts-free copy still reports the honest nulls (r2 §2.5 regression). Owns
`checkpoints/r3-demo.sh`, `conformance/node-smoke-r3.mjs`, and
`conformance/renown-mcp/demo-driver.ts`.

**§5.2.3 Extension unit suite** (`products/renown-vscode/test/extension.test.ts`):
the §2.3 mocked-vscode assertions + the §2.5 packaging smoke.

### 5.3 `checkpoints/r3-demo.sh` + `conformance/node-smoke-r3.mjs`

The demo (temp `SOVERAIN_HOME`, temp corpus from the fixture): router `entities
scaffold`/`refresh` + `index`; `bun conformance/renown-mcp/demo-driver.ts` drives both
servers headlessly — an MCP session showing the serve rejection text, the accepted
retry, the `definition` tool; an LSP session showing completion-accept → receipt —
then `renown entities audit --json` prints the **non-null informed-use rate** (the
program's claim condition, first satisfied here); exits 0. node-smoke: `bunx tsc -b
packages/renown-lsp packages/renown-mcp`, import both `dist/` roots under stock Node,
one pure op each — `parseReceiptLine(<pinned valid line>).ok === true`;
`handleMessage` answers an `initialize` line with `MCP_PROTOCOL_VERSION`. (The
extension is excluded from node-smoke — it needs an editor host; its tsc build joins
root build-health at the gate.)

## 6. Envelope/artifact freeze list (freezes at R3 close)

New, frozen by this contract `[ADR-0010]`: `renown-mcp-check/1`,
`renown-mcp-compile/1`, `renown-mcp-serve/1`, `renown-mcp-definition/1`,
`renown-mcp-transcript/1`; the `tools/list` surface (seven names + input schemas);
`MCP_PROTOCOL_VERSION = "2025-06-18"`; the §1.4 custom LSP methods and
`RecordReceiptArgs`; the receipts file granularity `.renown/receipts/{lsp,mcp}.jsonl`;
the `.renown/near-atoms.json` layout row (r2 §0.3 table gains one row under
ADR-0010); the §2.5 vsix listing floor. Consumed frozen (upstream, unchanged):
`renown-receipt/1`, `renown-lock/1`, `renown-entities-{list,scaffold,refresh,report,audit}/1`,
`renown-judge/1`, `renown-near-atoms/1`, `renown-ast/1`, `renown-linemap/1`, the m2
§2.5 query JSON. R4 consumes only envelopes.

## 7. Task → contract-section map (7 tasks; DAG in architecture.md §2.6)

| # | Stream | task.file | Contract § | Notes |
|---|---|---|---|---|
| 1 | lsp | `packages/renown-lsp/src/server.ts` | §1.1, §0.6 | manifest owner (expected: none); 1st, ~10t |
| 2 | lsp | `packages/renown-lsp/src/features.ts` | §1.2 | 2st (completion/hover/go-to-card; diagnostics/inlay/near-atom), ~13t |
| 3 | lsp | `packages/renown-lsp/src/receipts.ts` | §1.3, §1.4, §1.5, §5.2.1 | writes `renown-lsp/src/index.ts` `[ADR-0010]`; stdio protocol suite; 1st, ~11t |
| 4 | lsp | `products/renown-vscode/src/extension.ts` | §2 | manifest owner (expected: none); 2st (wiring/panel/status-bar; bundle+vsix smoke), ~12t |
| 5 | mcp | `packages/renown-mcp/src/server.ts` | §3.1, §3.2 | manifest owner (expected: none); 1st, ~12t |
| 6 | mcp | `packages/renown-mcp/src/identity-tools.ts` | §3.3, §0.6 | writes `renown-mcp/src/index.ts` `[ADR-0010]`; 1st, ~13t |
| 7 | fan-in | `conformance/renown-mcp/transcripts.test.ts` | §5.2.2, §5.3 | 2st; **wave fan-in** (← #4, #6); owns `checkpoints/r3-demo.sh`, `conformance/node-smoke-r3.mjs`, `conformance/renown-mcp/demo-driver.ts`; ~13t |

Within-stream tasks are strictly sequential (`depends_on_tasks` the predecessor):
lsp = 1→2→3→4 (the extension follows receipts because the vsix bundles the finished
server — a deviation from the advisory's parallel placement, recorded in
architecture.md §2.6), mcp = 5→6, fan-in #7 ← {#4, #6}. ~84 tests estimated
(tdd-developer finalizes counts; `number_of_tests` must equal the mechanically
verified suite totals — standing rule). Executors implement signatures verbatim; each
task's `subagent_context` = its contract sections + the normative sections named
there — nothing else — plus the §0.7 ritual in the instructions block.
