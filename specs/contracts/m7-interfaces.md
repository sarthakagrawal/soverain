# m7-interfaces — the pre-committed Wave-C Harken product contract

> **Status: DRAFT — becomes binding for all M7 TaskRequests when committed together with
> the accepted Wave-C interfaces ADR (`[ADR-0012]`).** No M7 dispatch before that ADR is
> `Accepted` (architecture.md §5, ADR discipline). · 2026-08-15 (system-architect).
> Home: **`products/harken`** (package name `harken`, binary **`hark`**) — the program's
> second `products/*` member and its first CLI product. Creates no packages.
> Normative sources: `specs/normative/products-1.0.md` (the **harkness row** and the
> standing product rules), `harkness-grounding-1.0.md` (the authority transition and the
> byte-contractual rejection string), `authority-model-1.0.md` (**§3 honest enforcement
> labelling — advisory is a cooperative check and never containment**, §4 fail-closed,
> §6 audit, §7 invariants 3/6/7), `CONFLICTS.md` #7 (the binary is `hark`) and #12
> (`scope`/`ground`/`workspace`; no `agent()`).
> Consumed **frozen**: `specs/contracts/m3-interfaces.md` in full — `@soverain/
> harkness-core` and `@soverain/harkness-run` are used exactly as shipped and are not
> edited by any M7 task. House style: `r3-interfaces.md`.
> Where this file names a signature, envelope field, pinned string, exit code, or argv
> spelling, it is final: executors implement it verbatim. Changing anything here =
> contract change (new ADR + conformance update, architecture.md §5).

---

## 0. Ground rules

### 0.1 Home, dependencies, scaffold

| Home | Dependencies | Dev dependencies | tsconfig references |
|---|---|---|---|
| `products/harken` (`harken`, private, `"type": "module"`) | `arktype` `^2.2.0`, `@soverain/harkness-core` `*`, `@soverain/harkness-run` `*`, `@soverain/soverain-sqlite` `*` | — | `../../packages/harkness-core`, `../../packages/harkness-run`, `../../packages/soverain-sqlite` |

**Zero new npm dependencies.** Every capability M7 needs is already in the registry
(`runtime-validation` → arktype) or is a Node builtin (`node:crypto` for the run-id and
source digests, `node:util.parseArgs`, `node:fs`, `node:path`). No
`dependency-registry.json` fragment exists for this wave, and none is needed —
**the standing zero-new-dependency choice holds.**

`@soverain/soverain-sqlite` is depended on for exactly one pure function,
`resolveDataDir("hark", env)` (§2.4 receipt placement). The audit **database** is reached
only through harkness-run's `SqliteAuditStore`; `products/harken` never opens a database
itself and never writes SQL.

Scaffold (pre-committed by the architect before the first dispatch, ADR-0005 §3 dual
export conditions): `products/harken/{package.json,tsconfig.json,README.md}`.
`package.json` declares **no `bin` field** — the repo invocation is the root `hark`
script (§0.4), and a `bin` pointing at `dist/` would be an install path nothing in CI
exercises (recorded v1 fence).

### 0.2 Inherited ground rules

m1 §0 error style (operational failures return discriminated outcomes; programmer misuse
throws, here `HarkenError` with a stable `HnCode`, §6), m3 §0 fail-closed, and the r2
§0.2 hermeticity law apply verbatim: temp `SOVERAIN_HOME`, temp workspaces built
programmatically under `mkdtemp`, **never `~/.hark`, never the host repo, never assert a
clean `git status`**.

**Harken decides nothing itself.** Every allow/deny in this product is a `ScopeDecision`
produced by `GroundedScope.allows()` in `@soverain/harkness-core`. `products/harken`
contains no rule evaluation, no path canonicalization for decisions, no plan
construction, no glob matching, and no second audit-record shape. Re-implementing any of
those is a merge-gate smell (products-1.0 standing product rules).

### 0.3 Stability laws — the `hark` bin takeover (swept, and the sweep is part of the contract)

m3 §2.5 declares its CLI *"the M3 dev CLI (`hark`, bun-invoked until M7)"*. M7 is that
`until`. The standing inverted-assertion rule requires the sweep to happen **here**, at
contract-authoring time; it was run over `packages/*/test`, `conformance/`, every
`*.mjs`, and every `checkpoints/*.sh`. Result:

| Caller | How it reaches the CLI | Effect of the repoint |
|---|---|---|
| `checkpoints/m3-demo.sh` | `bun run --silent hark …` (the **root script**) | **Exercises `products/harken` after the repoint.** Its `ground`/`explain`/`audit tail` assertions become byte-compatibility obligations on the product (law 2 below). Its §0 wiring check reads `packages/harkness-run/src/cli.ts` as a file — hence law 3. |
| `packages/harkness-run/test/cli.test.ts` | `spawnSync(process.execPath, [<abs>/../src/cli.ts, …])` | unaffected (path-direct) |
| `conformance/harkness/grounding-contract.ts` | `HARK_CLI = packages/harkness-run/src/cli.ts` | unaffected (path-direct) |
| `conformance/node-smoke-m3.mjs` | imports `dist/` roots | unaffected |

Laws:

1. **The root `package.json` `hark` script repoints to `products/harken/src/cli.ts`.**
   That single line is the only root-manifest edit in this wave and is staged by exactly
   one task (§0.4). `packages/harkness-run` keeps its own CLI reachable as
   `bun run packages/harkness-run/src/cli.ts`; no new root script is added.
2. **m3 byte-compatibility (binding).** `hark ground`, `hark explain`, and
   `hark audit tail` keep the m3 §2.5 surface **exactly**: same required/optional flags,
   same exit codes, same banner-first rule, same human line labels and column spacing,
   same `--json` object shape *and key order*. Evidence is two-legged:
   (a) `checkpoints/m3-demo.sh` runs **unchanged and green** as an M7 acceptance leg;
   (b) the §7.2 parity suite runs both CLIs over one scratch workspace with a fresh temp
   `SOVERAIN_HOME` each and asserts `ground`/`explain` stdout is **byte-equal**
   (both are pure functions of the template and the workspace — same `policyDigest`,
   same `planDigest`, same `workspaceId`, and both processes start a fresh `LocalBroker`
   so both report `revision 1`), and that `audit tail` output is equal **record-shape
   for record-shape** (its content necessarily differs).
3. **No M7 task edits any existing source file, suite, fixture, demo, or package
   manifest.** `packages/harkness-run/src/cli.ts` is retained untouched. Everything M7
   lands is new, under the §0.4 ownership table, plus the one root-script line.
4. **The m3 §6 note 4 word ban is inherited and widened** (§0.5).

### 0.4 Single-writer table

| Path | Writer | Notes |
|---|---|---|
| `products/harken/src/scopes.ts` | task #1 only | manifest owner (expected: no edits post-scaffold) |
| `products/harken/src/session.ts` | task #2 only | |
| `products/harken/src/run.ts` | task #3 only | |
| `products/harken/src/cli.ts` | task #4 only | |
| `products/harken/src/index.ts` | task #4 only, commit cites `[ADR-0012]` | guarded surface (architecture.md §4.4) |
| root `package.json` (`hark` script line) | task #4 only | the wave's only root-manifest edit |
| `conformance/fixtures/harken/**` | pre-committed by the architect `[ADR-0012]`; extended by no task | §7.1 |
| `conformance/harken/deny-is-real.test.ts` | task #5 only | the fan-in |
| `checkpoints/m7-demo.sh`, `conformance/node-smoke-m7.mjs` | task #5 only | |
| root `tsconfig.json` (one reference) | **no task** — lands in the Wave-C gate commit | m3 §0/architecture.md §4.8 precedent |

**No `conformance/fixtures-m7.ts`**: suites use suite-local `new URL(...)` fixture
constants (architecture.md §4 addendum 6).

### 0.5 The advisory-honesty law (hard requirement, authority-model-1.0 §3)

1. **Every** decision, receipt, envelope, and human-readable banner emitted by `hark`
   carries `enforcement: "advisory"`, taken from
   `manifest.enforcement`/`decision.enforcement` — **never a literal Harken supplies and
   never omitted.** Every `--json` envelope in §1–§5 declares `enforcement` as a
   **required** field in its arktype schema; §7.2 asserts the field is present and equal
   to `"advisory"` on every envelope any M7 suite or the demo produces, and that a
   schema with the field removed fails validation (the mutation check).
2. The pinned banner is the m3 §2.4.4 literal, byte for byte, and opens every
   human-readable stdout **and stderr** document:

   ```
   enforcement: advisory — cooperative check, not containment
   ```

3. **What `hark run`'s deny actually is, stated once and repeated in the CLI help:** a
   **launch refusal**. The preflight decision is taken before `spawnSync`; when it denies
   and shadow mode is off, no process is created. That is the entire mechanism. It
   cannot:
   - stop a process that is already running (mid-session fencing is M13, m3 §2.2.5);
   - constrain what an **allowed** child then does — the child may write outside the
     plan, open the network, or `exec` something else; M7 mediates the launch, not the
     child's syscalls;
   - stop anyone from running the same command without `hark`;
   - close the window between the decision and the `exec`: the command is resolved to an
     absolute path at decision time (§3.2), and a binary replaced at that path in between
     is not detected (named TOCTOU limit);
   - enforce the **filesystem** half of a scope at all. `fs.*` decisions in M7 are
     planned, audited, explainable, and reportable — they are enforced by the OS only in
     native mode from M12, and today only by a tool that chooses to ask (§4.3).
4. The words **`contain`, `containment`, `sandbox`, `isolate`, `prevent`, `block`** may
   not appear in any help text, banner, envelope field, error message, or README line
   describing advisory enforcement. §7.2 greps `products/harken/src/**` and
   `checkpoints/m7-demo.sh` for these stems and fails on any occurrence outside a
   comment that is explicitly disclaiming them.

### 0.6 The CI interlock and the hermetic-spawn law (M7 must not spawn a model, and must not hang)

`spawnScoped` is `spawnSync` — **synchronous and without a timeout**. A test runner
cannot interrupt a blocking `spawnSync`, so "killable" here cannot be delegated to
`bun test`'s per-test timeout: it must hold **by construction**. The five pins:

1. **The agent interlock (mirrors r2 §2.4.2's `RENOWN_JUDGE`).** `hark run --agent`
   resolves its command as: `--agent-command <path>` when given, else
   `$HARK_AGENT_COMMAND` when set, else the literal `"claude"`. **No M7 suite and no
   step of `checkpoints/m7-demo.sh` may leave both unset.** The check is *behavioral,
   not a grep*: §7.2 reads every `hark-receipt/1` the suite and the demo produced and
   fails if any `command` field's basename is `claude` — a mutation that drops the
   interlock turns that assertion red.
2. **Every spawned child is a self-exiting program from a pinned set.** Children are
   `[process.execPath, <absolute .mjs probe from the fixture workspace>]` or
   `[process.execPath, "-e", <one-liner>]`. No shell, no PATH lookup (§3.2 resolves to
   absolute before spawning), no network, no `read`-from-stdin program.
3. **Child stdin is never a live channel.** Library-level tests use `stdio: "pipe"`,
   which m3 §2.4.2 wires as `["ignore","pipe","pipe"]` — the child's stdin is closed, so
   the whole "waits for input forever" class is unreachable. `stdio: "inherit"` is
   **forbidden in every M7 test**; the CLI's inherit default is exercised only by
   spawning `hark` itself out-of-process (pin 4).
4. **Anything observed while running is driven out-of-process and killably.** CLI-level
   tests spawn `hark` with `Bun.spawn([...], { stdin: "ignore", stdout: "pipe", stderr:
   "pipe" })`, race the exit against a pinned `HARK_TEST_TIMEOUT_MS = 15_000`, and call
   `proc.kill()` on the timeout before failing. In-process `spawnScoped` is called only
   with pin-2 children.
5. **Hermetic homes.** Each suite file creates one `mkdtemp` workspace and one
   `mkdtemp` `SOVERAIN_HOME`, passes them explicitly, and removes them in `afterAll`.
   No test reads the developer's `~/.hark`, the host repo, or `process.cwd()` as a
   workspace.

### 0.7 Raised, not silently decided (adjudications the orchestrator must confirm)

1. **ADR number.** This file cites `[ADR-0012]` as the single Wave-C interfaces ADR,
   following ADR-0006 (which covered all of Wave B). The concurrently authored
   `m5-interfaces.md`/`m6-interfaces.md` must cite the same number, or all four contracts
   must be renumbered together. **Confirm before the pre-commit.**
2. **Verbs beyond the products-1.0 row.** products-1.0 lists
   `hark run / ground / explain / audit` + `HARK_SHADOW`. This contract adds
   `hark audit export`, `hark shadow-report`, and `hark scopes` (§4.2). Each exists
   solely to make the **D2 gate mechanically checkable** (§5) — without them the dogfood
   ratchet has no machine-readable evidence. Raised for ratification in ADR-0012; the
   alternative (D2 evidence assembled by hand from `audit tail`) is recorded as
   rejected because a hand-assembled gate is not a gate.
3. **No `hark check` verb.** The banner's phrase *"cooperative check"* now names a real
   surface: `hark explain <scope> --workspace … --operation … --resource … --json`
   **is** the cooperative-check API (§4.3). A separate `check` verb was considered and
   declined as a redundant spelling of `explain`.
4. **`hark run` and the workspace.** harkness-grounding-1.0 rejects *implicit ambient
   grounding*, so `hark run` may not silently ground the cwd — yet the products-1.0
   grammar shows no `--workspace` flag. Resolved (§1.2/§3.1): a scope **book** may
   declare its own `workspace`, which is explicit rather than ambient; `--workspace`
   overrides it; **neither present → exit 2**, never a cwd default. Raised because it
   reads a flag into a normative grammar line.
5. **Exit-code collision on `hark run`.** The program law is `0 ok · 1 findings ·
   2 usage/environment`, but a runner that swallows its child's status is useless.
   Resolved (§6.2): a **preflight deny is exit 1**; once a child has started, `hark`
   propagates the child's exit code verbatim. A child that itself exits 1 is therefore
   indistinguishable *by code alone* from a denial — the discriminators are the pinned
   stderr line and `hark-run/1.outcome`, and **no M7 test may assert a denial by exit
   code alone** (§3.4). This ambiguity is named rather than papered over.
6. **`AuditRecord` carries no run correlation id, and `groundingRevision` is not one.**
   `LocalBroker` allocates revisions from an **in-process** map (m3 §2.2.4), so two
   `hark` processes over the same workspace both allocate `"1"`. The durable trail
   therefore cannot be filtered to a single run. **This is a noted limitation, not a
   stack gap**: the honest product-side answer is a run **receipt** written through the
   `AuditSink` seam the stack already declares (§2.3), and no stack change is requested.
   If a future gate needs run filtering *inside* `hark/audit.db`, that becomes an m3
   contract change (schema v2 + a correlation column) and its own ADR.

---

## 1. `products/harken/src/scopes.ts` — scope sources (`hark-scope/1`)

A **scope specifier** is the first operand of `run`, `ground`, and `explain`. Harken
resolves it to an inert `ScopeTemplate` and never to authority.

### 1.1 Surface

```ts
import type { HkIssue, ScopeTemplate, ScopeTemplateInput } from "@soverain/harkness-core";

export const SCOPE_SCHEMA: "hark-scope/1";

export interface ScopeBook {
  readonly schema: "hark-scope/1";
  readonly name: string;                                  // kernel compound-noun grammar
  readonly compose: "any" | "all";                        // fold operator over `atoms`
  readonly atoms: readonly ScopeTemplateInput[];          // ≥ 1
  readonly exclude?: readonly ScopeTemplateInput[];       // optional, folded with "any", then subtracted
  readonly workspace?: string;                            // §1.2 pin 4
  readonly guidance?: string;                             // book-level prose; never composed into an atom
}

export interface ResolvedScope {
  readonly name: string;
  readonly source: string;          // the specifier as written
  readonly sourcePath: string;      // absolute path when the source was a file, else the specifier
  readonly kind: "book" | "module" | "named";
  readonly sourceDigest: string;    // §1.2 pin 5
  readonly template: ScopeTemplate;
  readonly workspace: string | null;// absolute, from `book.workspace`; null for modules and books without one
}

export type ScopeOutcome =
  | { readonly ok: true; readonly scope: ResolvedScope }
  | { readonly ok: false; readonly errors: readonly HkIssue[] };

export function parseScopeBook(value: unknown): ScopeBookOutcome;
export type ScopeBookOutcome =
  | { readonly ok: true; readonly book: ScopeBook }
  | { readonly ok: false; readonly errors: readonly HkIssue[] };

export function foldScopeBook(book: ScopeBook): ScopeOutcomeTemplate;
export type ScopeOutcomeTemplate =
  | { readonly ok: true; readonly template: ScopeTemplate }
  | { readonly ok: false; readonly errors: readonly HkIssue[] };

export function scopeBookDigest(book: ScopeBook): string;   // §1.2 pin 5

export interface ResolveOptions {
  readonly cwd: string;
  readonly workspace?: string;                       // --workspace, when given
  readonly catalog?: string;                         // override for the named-scope directory
}
export function resolveScope(specifier: string, options: ResolveOptions): Promise<ScopeOutcome>;

export interface CatalogEntry { readonly name: string; readonly path: string; readonly kind: "book" | "module"; }
export function listScopes(options: ResolveOptions): readonly CatalogEntry[];   // sorted by name
```

### 1.2 Pins

1. **Resolution order (deterministic, first hit wins).** For specifier `s` with
   `options.cwd = C`:
   1. `s` ends in `.scope.json` **or** `.json`, and `resolve(C, s)` exists → **book**.
   2. `s` ends in `.ts`, `.mts`, `.js`, or `.mjs`, and `resolve(C, s)` exists →
      **module**: dynamic-import it and take the **default export**, which must be a
      `ScopeTemplate` (an object with a `paper` field) — the m3 §2.5 rule, verbatim, so
      `scopes/dev/builder.ts` keeps working.
   3. otherwise `s` must match `/^[a-z]+(?:[-_](?:[a-z]+|[0-9]+))*$/` and names a
      **named** scope: the first of `<catalog>/<s>.scope.json`, `<catalog>/<s>.ts`, where
      `<catalog>` is `options.catalog ?? join(C, ".hark", "scopes")`.
   4. no hit → `ok:false`, `HN001`.
   A specifier that *looks* like a path (contains `/` or starts with `.`) but does not
   exist is `HN001` — it is never retried as a named scope.
2. **Books are hostile input.** `parseScopeBook` is an arktype boundary with
   **unknown-field rejection**; `schema` must equal `"hark-scope/1"` exactly; `atoms`
   must be non-empty. Each atom is then handed to harkness-core's
   `parseScopeTemplate` — the shipped validator, not a copy — and every `HkIssue` it
   returns is surfaced with its path prefixed by `atoms.<i>` / `exclude.<i>`. Functions,
   closures, and any rule field outside `{operation, resource}` are rejected there
   (m3 §1.2 pin 1). **Harken never constructs a `Rule` itself.**
3. **Fold (pinned).** `base = atoms.map(parseScopeTemplate).reduce(compose === "all" ?
   andScope : orScope)`, left to right in array order. When `exclude` is present and
   non-empty: `template = excludeScope(base, exclude.reduce(orScope))`. Composition uses
   harkness-core's combinators and nothing else; the result is still a `Paper`, and each
   atom keeps its own `guidance` clause intact (m3 §1.2 pin 5). `book.guidance` is
   **display-only** and is never folded into a clause.
4. **`workspace` in a book** is resolved against the **book file's directory** when
   relative, taken as-is when absolute, and reported as `ResolvedScope.workspace` after
   `path.resolve`. `options.workspace` (the `--workspace` flag) always wins. A module
   scope never supplies a workspace. This is the only place a workspace may come from
   other than the flag, and it is explicit by construction (§0.7 item 4).
5. **`sourceDigest` (pinned).** For a **book**: `sha256` (lowercase hex) of the canonical
   JSON — keys sorted by code point recursively, `JSON.stringify` escaping, no
   whitespace, single line — of the parsed book with `workspace` **excluded** (a scope's
   identity must not change because it was moved). For a **module**: `sha256` of the
   module file's bytes. `scopeBookDigest` is exported so §7.2 can pin byte-stability.
6. **`resolveScope` grants nothing.** It returns a template. Nothing in this module
   calls `ground`, `allows`, or `spawnScoped`; §7.2 sweeps the module's imports.

### 1.3 Errors

`HN001` unresolvable specifier · `HN002` malformed book (schema/shape/unknown field) ·
`HN003` atom rejected by `parseScopeTemplate` (carries the lifted `HkIssue`s) ·
`HN004` module loaded but its default export is not a `ScopeTemplate`.

---

## 2. `products/harken/src/session.ts` — grounding, the tee sink, and receipts

### 2.1 Surface

```ts
import type {
  AuditRecord, AuditSink, Clock, GroundedScope, HkIssue, PrincipalContext,
} from "@soverain/harkness-core";
import { LocalBroker, SqliteAuditStore } from "@soverain/harkness-run";

export const RECEIPT_SCHEMA: "hark-receipt/1";
export const BANNER: "enforcement: advisory — cooperative check, not containment";

export interface CollectingSink extends AuditSink {
  readonly records: readonly AuditRecord[];   // append order
}
export function teeSink(durable: AuditSink): CollectingSink;

export interface SessionRequest {
  readonly scope: ResolvedScope;
  readonly workspace: string;                 // absolute; §3.1 resolves precedence
  readonly principal: PrincipalContext;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly clock?: Clock;                     // default: ISO-8601 UTC seconds from Date
  readonly db?: string;                       // override for the durable trail (tests)
}

export interface Session {
  readonly runId: string;                     // "run:" + 64 lowercase hex (§2.2)
  readonly startedAt: string;
  readonly scope: ResolvedScope;
  readonly grounded: GroundedScope;
  readonly broker: LocalBroker;
  readonly store: SqliteAuditStore;
  readonly sink: CollectingSink;
  readonly shadow: boolean;                   // isShadow(env) at session open
  close(): void;                              // closes the store; idempotent
}
export type SessionOutcome =
  | { readonly ok: true; readonly session: Session }
  | { readonly ok: false; readonly errors: readonly HkIssue[]; readonly records: readonly AuditRecord[] };

export function openSession(request: SessionRequest): SessionOutcome;

export interface HarkReceipt {
  readonly schema: "hark-receipt/1";
  readonly runId: string;
  readonly startedAt: string;
  readonly finishedAt: string;
  readonly enforcement: "advisory";
  readonly shadow: boolean;
  readonly scope: { readonly name: string; readonly source: string; readonly kind: string; readonly sourceDigest: string };
  readonly policyDigest: string;
  readonly workspaceId: string;
  readonly groundingRevision: string;
  readonly planDigest: string;
  readonly principal: PrincipalContext;
  readonly command: string | null;            // resolved absolute path; null when grounding failed
  readonly args: readonly string[];
  readonly preflight: { readonly allowed: boolean; readonly reason: string; readonly shadowed: boolean } | null;
  readonly outcome: "ran" | "denied" | "shadow-ran" | "grounding-denied";
  readonly exitCode: number | null;
  readonly records: readonly AuditRecord[];
}
export function receiptPath(runId: string, env: Readonly<Record<string, string | undefined>>): string;
export function writeReceipt(receipt: HarkReceipt, env: Readonly<Record<string, string | undefined>>): string;
export function readReceipt(path: string): ReceiptOutcome;
export type ReceiptOutcome =
  | { readonly ok: true; readonly receipt: HarkReceipt }
  | { readonly ok: false; readonly errors: readonly HkIssue[] };
export function listReceipts(env: Readonly<Record<string, string | undefined>>): readonly string[];  // sorted by filename
```

### 2.2 Pins — grounding and the run id

1. **`openSession` is the m3 §1.3 sequence and nothing more:** construct
   `SqliteAuditStore({ db, env })` → `sink = teeSink(store)` → `broker = new
   LocalBroker({ clock, sink })` → `ground(scope.template, { root: workspace }, broker,
   { clock, sink, principal })`. Failure returns `ok:false` with the `HkIssue`s **and
   the records the tee already collected** (so a grounding denial still produces a
   receipt, §2.3 pin 3).
2. **`runId` (pinned).** `"run:" + sha256hex(canonicalJson({ startedAt, pid, seq,
   workspaceRoot, sourceDigest, argv }))` where `seq` is a module-scoped counter
   starting at `0` and incremented per `openSession` in the process, `argv` is
   `[command, ...args]` (`[]` before a command is known). Shape is pinned
   (`/^run:[0-9a-f]{64}$/`) and **uniqueness across two sessions is pinned**; the value
   is never pinned, and `runId`, `startedAt`, `finishedAt` are excluded from every
   determinism assertion (the r2 §7.3 `servedAt` precedent).
3. **The clock** is `() => \`${new Date().toISOString().slice(0, 19)}Z\`` — the m3 §1.1
   `Clock` shape. It is injectable for tests and is the only real-time read in the
   product.
4. **Shadow is read once, at session open**, from `request.env` via harkness-run's
   `isShadow` — Harken does not re-implement the `=== "1"` rule. `HARK_SHADOW` is in the
   m3 `ENV_ALLOWLIST`, so a child of `hark run` inherits it and nested runs stay in
   shadow; that is intended and pinned (D2 monitors the whole tree).

### 2.3 Pins — the tee and the receipt

1. **`teeSink(durable)`** returns a sink whose `append` (a) pushes a frozen copy onto
   `records`, then (b) calls `durable.append`. If `durable.append` throws, the record
   **stays** in `records` and the throw is re-raised — the in-memory view is never
   silently narrower than the durable one. The tee has exactly one method plus the
   read-only `records` getter: **append-only, no update, no delete** (authority-model §6;
   §7.2 sweeps the surface).
2. **The tee is the only correlation mechanism** (§0.7 item 6). Because the same sink
   instance is handed to both `ground()` and `new LocalBroker(...)`, and because
   `spawnScoped` audits through `broker.sink` (m3 §2.4's published getter),
   `session.sink.records` is exactly the `grounding`/`grounding-denied`/`decision`/
   `spawn`/`spawn-denied` records this run produced, in order. The durable trail keeps
   its own copy and is unchanged.
3. **One receipt per session, always written**, including for grounding denials
   (`outcome: "grounding-denied"`, `preflight: null`, `command: null`) — a run that
   produced no decision is exactly the run a gate most needs to see. Path:
   `join(resolveDataDir("hark", env), "receipts", \`${runId.slice(4)}.json\`)`, created
   with `mkdir -p`. Bytes: canonical JSON (sorted keys, no whitespace) **+ `\n`**;
   written with `writeFileSync` and the `wx` flag (a run id collision is `HN008`, never
   an overwrite).
4. **Receipts are validated before they are written** by an arktype schema with
   unknown-field rejection, `enforcement` required and pinned to `"advisory"`. Failure is
   `HN007` and **nothing is written** (the r3 §1.3.4 pre-write discipline).
5. **`readReceipt` is permissive about nothing**: it re-validates with the same schema.
   `listReceipts` skips unparseable files and never throws; the count of skipped files
   surfaces as `malformed` in §5's report (honest degradation, r2 §2.5 precedent).

---

## 3. `products/harken/src/run.ts` — `hark run`, and the law that a deny is a real deny

### 3.1 Surface

```ts
export const RUN_SCHEMA: "hark-run/1";

export interface RunRequest {
  readonly specifier: string;
  readonly command: string;
  readonly args: readonly string[];
  readonly cwd: string;
  readonly workspace?: string;                        // --workspace
  readonly principal?: string;                        // --principal
  readonly agent?: boolean;                           // --agent
  readonly agentCommand?: string;                     // --agent-command
  readonly capture: boolean;                          // true under --json (stdio "pipe"), else "inherit"
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly db?: string;
}

export interface RunReport {
  readonly schema: "hark-run/1";
  readonly ok: boolean;                               // outcome !== "denied" && exitCode === 0
  readonly runId: string;
  readonly enforcement: "advisory";
  readonly shadow: boolean;
  readonly outcome: "ran" | "denied" | "shadow-ran" | "grounding-denied";
  readonly scope: { readonly name: string; readonly source: string; readonly sourceDigest: string };
  readonly policyDigest: string;
  readonly workspaceId: string;
  readonly groundingRevision: string;
  readonly planDigest: string;
  readonly command: string | null;
  readonly args: readonly string[];
  readonly preflight: { readonly allowed: boolean; readonly reason: string; readonly shadowed: boolean } | null;
  readonly exitCode: number | null;
  readonly stdout: string;                            // "" unless capture
  readonly stderr: string;
  readonly truncated: boolean;                        // either stream hit CAPTURE_LIMIT
  readonly receipt: string;                           // absolute path
  readonly records: number;
  readonly errors: readonly { readonly code: string; readonly message: string }[];
}

export const CAPTURE_LIMIT: 65_536;                   // bytes per stream, then truncate and flag

export interface ResolvedCommand { readonly path: string; readonly spelled: string; }
export type CommandOutcome =
  | { readonly ok: true; readonly command: ResolvedCommand }
  | { readonly ok: false; readonly code: "HN005"; readonly message: string };
export function resolveCommand(spelled: string, cwd: string, env: Readonly<Record<string, string | undefined>>): CommandOutcome;

export function runScoped(request: RunRequest): Promise<RunReport>;
```

### 3.2 Pins — command resolution (this is where the vacuous-deny class is closed)

1. **`resolveCommand` runs before grounding and before any decision.** It resolves the
   spelled command to an **absolute realpath**:
   - contains `/` → `resolve(cwd, spelled)`;
   - otherwise → the first entry of `env.PATH.split(path.delimiter)` (in order, empty
     segments skipped) for which `join(entry, spelled)` exists and is executable
     (`fs.accessSync(..., fs.constants.X_OK)`);
   - then `realpathSync` the winner.
2. **A command that cannot be resolved is `HN005` and exits 2 — never a denial.**
   Not-found, not-executable, and a directory are *environment* failures. Nothing in
   `run.ts` may produce a `preflight` whose `allowed` is false for a reason that is
   really "the program is not there": that is precisely the failure mode a deny test
   must not be satisfiable by, and §3.4 pins the discriminator.
3. **The decision names the resolved absolute path.** `spawnScoped` is called with
   `command = resolved.path`, so the `proc.exec` resource the scope decides on and the
   file the OS executes are the same path (m3 §1.3.3 admits an absolute `proc.exec`
   resource as an external command decided by the template rule — verified against the
   shipped `ground.ts`). The residual replace-between-decision-and-exec window is the
   §0.5.3 TOCTOU limit and is stated in the CLI help.
4. **`--agent`** routes through harkness-run's `superviseAgent` (m3 §2.4.5 — the single
   seam through which "an agent ran" becomes an audited event), with
   `agentCommand = resolveCommand(<the §0.6.1 interlock resolution>)` and
   `agentArgs = ["-p", <the argv after `--` joined with " ">]`. `--agent` with an empty
   argv tail is exit 2.
5. **`HK102`** (m3 §4: exec failure *after* an allowed preflight) is caught and reported
   as `HN005`, exit 2. It is never rendered as a denial and never sets `outcome:
   "denied"`.

### 3.3 Pins — the run itself

1. Sequence: `resolveScope` → `resolveCommand` → workspace precedence (`--workspace` ›
   `book.workspace` › **exit 2**, §0.7 item 4) → `openSession` → `spawnScoped` /
   `superviseAgent` with `stdio = capture ? "pipe" : "inherit"` → build `RunReport` →
   `writeReceipt` → `session.close()`. Every stage's failure still writes a receipt.
2. **Outcome mapping (pinned, total):**

   | Condition | `outcome` | `exitCode` | process exit |
   |---|---|---|---|
   | grounding failed | `"grounding-denied"` | `null` | 1 |
   | preflight denied, shadow off | `"denied"` | `null` | 1 |
   | preflight denied, shadow on, child ran | `"shadow-ran"` | child's | child's |
   | preflight allowed, child ran | `"ran"` | child's | child's |

   `exitCode: null` on a denial is contractual: **no child existed**.
3. **Shadow (m3 §2.4.3, consumed unchanged).** Under `HARK_SHADOW=1` a denied preflight
   is audited once as `spawn-denied` with `shadowed: true` and the spawn **proceeds**;
   `preflight.allowed` stays `false`. Pinned consequence, verified against the shipped
   `spawn.ts`: the shadow arm's records contain **exactly one `spawn-denied` with
   `shadowed: true` and no `spawn` record** — `spawnScoped` writes the success record
   only when `effective.allowed` is true.
4. **Capture.** `capture` is true iff `--json`. Streams are cut at `CAPTURE_LIMIT` bytes
   each with `truncated: true`; `stdout`/`stderr` are `""` when `capture` is false.

### 3.4 The deny-is-real law (binding on every M7 suite, demo step, and future change)

> A denial is a *decision that stopped a launch*. A demonstration that does not
> distinguish it from an absent capability demonstrates nothing.

Every place M7 shows a denial, it must show **three arms over one identical argv**:

| Arm | Setup | Pinned observations |
|---|---|---|
| **A — positive control** | scope `probe-allow`, command `C`, args `V` | `outcome === "ran"`, `exitCode === 0`, stdout contains the probe token, **the probe's side-effect file exists**, records contain one `spawn` |
| **B — the denial** | scope `probe-deny` (= `probe-allow` minus the exec clause; identical read grants), command `C`, args `V` | `outcome === "denied"`, `preflight.allowed === false`, **`preflight.reason === "rule-deny"`**, `exitCode === null`, stdout does **not** contain the token, **the side-effect file does not exist**, records contain one `spawn-denied` with `shadowed === false` |
| **C — the mutation arm** | scope `probe-deny`, command `C`, args `V`, `HARK_SHADOW=1` | `outcome === "shadow-ran"`, `preflight.allowed === false`, `preflight.shadowed === true`, **the token appears and the side-effect file exists**, records contain exactly one `spawn-denied` with `shadowed === true` and **no** `spawn` |

Plus two cross-arm pins that make B non-vacuous rather than merely green:

- **P-identity:** `A.command === B.command === C.command` and `A.args` deep-equals
  `B.args` deep-equals `C.args`, read **out of the three `hark-run/1` envelopes**, not
  out of the test's own variables.
- **P-freshness:** the side-effect file is deleted before each arm and its
  existence/absence is asserted after each arm, so B's "absent" cannot be inherited.

**What single edit falsifies what** (the mutation-testability register every pin in this
contract owes, per the R4 gate finding):

| Pin | The single edit that must turn something red |
|---|---|
| A's side-effect exists | remove the `proc.exec` atom from `probe-allow` → A red |
| B's reason is `rule-deny` | misspell the probe path in the fixture → resolution fails first → `HN005`/exit 2, **B red** (it can no longer pass as a denial) |
| B's side-effect absent | make `runScoped` spawn before consulting the preflight → B red |
| C runs | make `isShadow` ignore the env, or make `runScoped` return early on a denial without honoring shadow → C red, **and C going red retroactively invalidates B** |
| P-identity | let any arm resolve a different command → P-identity red |

**Arm C is the permanently wired mutation test for arm B.** A wave that keeps B and
drops C has re-created the R4 vacuous-pass class and the merge gate must reject it.

---

## 4. `products/harken/src/cli.ts` (+ `src/index.ts`) — the `hark` bin

`node:util.parseArgs`, strict, `allowPositionals: true`. Exit codes per §6.2. Every
human-readable stdout **and** stderr document opens with the §0.5.2 banner.

### 4.1 argv splitting (pinned, and the reason it is pinned)

`hark run` takes a command tail. `parseArgs` strips `--` and folds the remainder into
positionals, which makes `hark run s -- --json` ambiguous. Therefore:

> `process.argv.slice(2)` is split at the **first** literal `"--"`. The left side goes to
> `parseArgs`; the right side is `[command, ...args]` **verbatim and never re-parsed**.

`run` without a `--` → exit 2, `hark: run needs a -- before the command`. `run` with an
empty tail → exit 2, `hark: run needs a command after --`. Verbs other than `run` reject
a `--` tail with exit 2.

### 4.2 The verb table (argv is exact; each block marked NORMATIVE or ILLUSTRATIVE)

| Verb | argv |
|---|---|
| run | `hark run <scope> [--workspace <path>] [--principal <id>] [--agent] [--agent-command <path>] [--json] -- <cmd> [args...]` |
| ground | `hark ground <scope> --workspace <path> [--principal <id>] [--json]` |
| explain | `hark explain <scope> --workspace <path> --operation <op> --resource <path> [--json]` |
| audit tail | `hark audit tail [-n <count>] [--json]` |
| audit export | `hark audit export --run <runId> [--json]` |
| shadow-report | `hark shadow-report [--since <iso>] [--json]` |
| scopes | `hark scopes [--catalog <path>] [--json]` |

**NORMATIVE** — asserted byte-for-byte by §7.2 and by `checkpoints/m7-demo.sh`:

```sh
hark ground scopes/dev/builder.ts --workspace "$WS" --principal demo
hark explain scopes/dev/builder.ts --workspace "$WS" --operation fs.read --resource src/app.ts
hark audit tail -n 40
hark run "$FIX/probe-allow.scope.json" --workspace "$WS" --principal demo --json -- "$NODE" "$WS/tools/probe.mjs"
hark run "$FIX/probe-deny.scope.json"  --workspace "$WS" --principal demo --json -- "$NODE" "$WS/tools/probe.mjs"
HARK_SHADOW=1 hark run "$FIX/probe-deny.scope.json" --workspace "$WS" --principal demo --json -- "$NODE" "$WS/tools/probe.mjs"
hark audit export --run "$RUN_ID" --json
hark shadow-report --since 1970-01-01T00:00:00Z --json
```

(`$NODE` is an absolute path — `command -v node` in the demo, `process.execPath` in
suites. The three `run` lines are byte-identical apart from the scope operand and the
leading env assignment: that identity **is** §3.4's P-identity, visible in the source.)

**ILLUSTRATIVE** — shape only, not asserted anywhere:

```sh
hark run builder --workspace ~/project -- npm test        # named scope from .hark/scopes/
hark run agent-scope --agent --agent-command "$(command -v claude)" -- review this diff
```

### 4.3 Verb pins

1. **`ground` / `explain` / `audit tail` are the m3 §2.5 verbs, byte-compatible** (§0.3
   law 2). Their only extension is that `<scope>` now also accepts a book or a named
   scope (§1.2) — a module path behaves exactly as before.
2. **`explain --json` is the cooperative-check API** (§0.7 item 3). Its output is the
   m3 `ScopeExplanation` verbatim. Honest limits, stated in `hark explain --help`:
   it answers only when something asks; it grounds the workspace on every call (cost
   grows with workspace size); and a tool that ignores the answer is not stopped by it.
3. **`audit export --run <runId>`** reads the **receipt** (never the database — §0.7
   item 6) and emits `hark-audit-export/1`:
   `{ schema, runId, enforcement, outcome, counts: { grounding, groundingDenied,
   decision, spawn, spawnDenied, shadowed }, records }`. Unknown run id → exit 1 with
   `{ ok: false, errors: [HN006] }` on stdout (a report, not a mishap).
4. **`shadow-report`** — §5.
5. **`scopes`** lists the catalog (`listScopes`) as `hark-scopes/1`
   `{ schema, enforcement, catalog, scopes: [{ name, path, kind }] }`, sorted by name.
   An absent catalog directory is `scopes: []`, exit 0 — not an error.
6. **`src/index.ts`** (task #4, `[ADR-0012]`) exports, flat and named: `runCli`,
   `runScoped`, `openSession`, `teeSink`, `resolveScope`, `parseScopeBook`,
   `foldScopeBook`, `scopeBookDigest`, `resolveCommand`, `readReceipt`, `listReceipts`,
   `shadowReport`, `d2Predicate`, `HarkenError`, `BANNER`, the four schema constants,
   and the public types — **and nothing else**. No `allows`, no `ground`, no `grant`,
   no re-export of a harkness surface: consumers import harkness from harkness.
   `runCli(argv, env): Promise<number>` is the testable entry; `src/cli.ts` is the bin
   and is **not** exported.

---

## 5. D2 gate mechanics — what Harken must expose for the ratchet to be checkable

DEVELOPMENT_PLAN D2: *"after M7 + 1wk clean `HARK_SHADOW`: dispatch spawns executors via
`hark run` with per-task scopes; audit attached to TaskReports."* Mechanically:

```ts
export interface ShadowReport {
  readonly schema: "hark-shadow-report/1";
  readonly enforcement: "advisory";
  readonly since: string;
  readonly receiptsRead: number;
  readonly malformed: number;
  readonly runs: number;
  readonly spawns: number;              // receipts whose outcome is "ran" or "shadow-ran"
  readonly denials: number;             // outcome "denied"
  readonly shadowedDenials: number;     // outcome "shadow-ran"
  readonly byReason: Readonly<Record<string, number>>;   // preflight.reason → count, keys sorted
}
export function shadowReport(since: string, env: Readonly<Record<string, string | undefined>>): ShadowReport;

export interface D2Verdict { readonly pass: boolean; readonly reasons: readonly string[]; }
export function d2Predicate(report: ShadowReport): D2Verdict;
```

**The D2 predicate (pinned, and pinned this way on purpose):**

```
pass  ⇔  report.runs > 0
      ∧  report.spawns > 0
      ∧  report.shadowedDenials === 0
      ∧  report.malformed === 0
```

The first two clauses are not decoration. `shadowedDenials === 0` is **satisfied by its
own failure mode**: a week in which nothing ran at all has zero shadowed denials and
would sail through a naive gate. That is exactly the R4 defect class (a pin satisfiable
by the emptiness it exists to exclude), and it is closed here by requiring the window to
be non-empty in both senses — runs happened, and processes actually launched.
`d2Predicate` returns every failing clause in `reasons`, so a gate file records *why*.

**Conformance obligations (§7.2):** (a) an empty receipts home yields `runs: 0` and
`d2Predicate(...).pass === false` with `reasons` naming the emptiness — the anti-vacuity
test; (b) one shadowed denial in the window flips `pass` to false; (c) a run window with
runs, spawns, no shadowed denials and no malformed files passes; (d) a corrupt receipt
file increments `malformed` and fails the predicate without throwing.

**Attaching audit to a TaskReport** is then one command per task —
`hark audit export --run <runId> --json` (§4.3.3) — whose output is a self-contained
envelope carrying the records, so the orchestrator never has to correlate anything.

---

## 6. Error and exit-code law

### 6.1 `HarkenError` / `HnCode` (reserved prefix **HN**; unused elsewhere in the repo)

| Code | Meaning |
|---|---|
| HN001 | scope specifier does not resolve (no book, module, or catalog entry) |
| HN002 | malformed scope book (schema, shape, or unknown field) |
| HN003 | scope atom rejected by `parseScopeTemplate` (carries the lifted `HkIssue`s) |
| HN004 | scope module loaded but its default export is not a `ScopeTemplate` |
| HN005 | command unresolvable, not executable, or failed to exec after an allowed preflight (wraps HK102) — **never a denial** |
| HN006 | receipt not found or unreadable for the requested run id |
| HN007 | receipt failed pre-write validation (a bug surfaced before any byte lands) |
| HN008 | receipt path already exists (run-id collision) |
| HN009 | workspace not supplied by `--workspace` or by the scope book |
| HN010 | internal invariant violation |

Harkness `HK*` codes pass through **unwrapped** in envelope `errors` arrays: a grounding
denial reports `HK003`/`HK005`/`HK006` as harkness spelled them. Harken never renames a
stack error, and never converts a fail-closed *denial* into a thrown code
(authority-model §4.1).

### 6.2 Exit codes

`0` ok · `1` reported finding (denial, grounding denial, failed D2 predicate, unknown
run id) · `2` usage or environment (bad flags, HN001–HN005, HN008–HN009, unopenable
audit store). **Exception, and the only one:** once a child process has started,
`hark run` exits with the **child's** status verbatim (§0.7 item 5). Machine callers
read `hark-run/1.outcome`; human callers read the pinned stderr line
`hark: denied — <operation> <resource> (<reason>)`. **No suite may assert a denial by
exit code alone** (§3.4).

---

## 7. Fixtures, conformance, and per-task test counts

### 7.1 Pre-committed fixtures (`[ADR-0012]`, architect-authored, json/md only)

| File | Content |
|---|---|
| `conformance/fixtures/harken/probe-allow.scope.json` | `hark-scope/1`, name `probe-allow`, `compose: "any"`, atoms: (i) read+list everywhere (`{op:"always"}`), (ii) create/write/delete under `out/**` (a subtree glob — representable), (iii) **`proc.exec` on `{op:"prefix",field:"resource",value:"/"}`** — the exec clause, deliberately isolated so arm B can subtract exactly it |
| `conformance/fixtures/harken/probe-deny.scope.json` | byte-identical to `probe-allow` **minus atom (iii)** and nothing else; a comment-free diff of one array element |
| `conformance/fixtures/harken/lockout.scope.json` | the `exclude` vector: read+list everywhere ∨ write everywhere, `exclude` = one write-class atom over `{op:"in",field:"resource",values:[…sorted…]}` — the shape `written scope` emits (m8 §4.4). Pins that `exclude` books ground successfully and that the excluded paths come back `rule-deny` on `fs.write` and `rule-allow` on `fs.read` |
| `conformance/fixtures/harken/malformed-books.json` | `{ "cases": [ { "name", "book", "expect": { "code", "path" } } ] }` — unknown field, wrong `schema`, empty `atoms`, an atom rule over `"process"`, an atom rule containing a string that must not be coerced into a function, a bad compound noun, `compose: "either"` |
| `conformance/fixtures/harken/workspace-skeleton.json` | `harken/workspace-skeleton@1`: `tools/` (holds the probe), `out/` (the side-effect target), `src/app.ts`, `docs/readme.md` — materialized into a temp dir by the suites and by the demo. The **probe script itself is tdd-authored** (`.mjs` is source, not an architect artifact — the r3 §5.1 precedent): it writes `HARK-PROBE-OK` to stdout, creates `out/probe.touch`, and exits 0, in that order, with no arguments, no stdin read, and no network |

### 7.2 Conformance suites

**Package suites** (`products/harken/test/`, ride their own task):
`scopes.test.ts` (§1 — resolution order, book parsing against `malformed-books.json`,
fold determinism, `sourceDigest` byte-stability under key reordering and under a
`workspace` change, the no-authority import sweep), `session.test.ts` (§2 — tee ordering
and durability, receipt round-trip, pre-write validation refusal, grounding-denied
receipt, run-id shape and uniqueness), `run.test.ts` (§3 — `resolveCommand` including
the not-found → HN005 → exit 2 path, the outcome table, capture and truncation,
`--agent` through `superviseAgent` with an injected command).

**`conformance/harken/deny-is-real.test.ts`** (the fan-in, task #5) owns:
1. **the §3.4 three-arm law**, driven through the **CLI** with `Bun.spawn` per §0.6.4,
   including P-identity and P-freshness;
2. **the §0.5 advisory sweep**: `enforcement` present and `"advisory"` on every envelope
   the whole suite produced; the mutation check (schema with the field removed rejects a
   valid envelope); the §0.5.4 word grep over `products/harken/src/**` and the demo;
3. **the §0.6.1 interlock check**: no receipt produced by this suite or the demo has a
   `command` whose basename is `claude`;
4. **the §0.3 law-2 parity legs**: `ground`/`explain` byte-equality between
   `products/harken/src/cli.ts` and `packages/harkness-run/src/cli.ts`;
5. **the §5 D2 legs**, all four, the empty-window anti-vacuity case first;
6. **the m3-demo leg**: `bash checkpoints/m3-demo.sh` exits 0 unchanged;
7. `checkpoints/m7-demo.sh` and `conformance/node-smoke-m7.mjs`.

### 7.3 `checkpoints/m7-demo.sh` (the dev_plan M7 demo line, end to end)

Temp `SOVERAIN_HOME`, temp workspace, `mktemp -d`, `trap cleanup EXIT`, read-only over
the repo except `dist/`. Steps: (0) wiring + `bunx tsc -b`; (1) build the skeleton
workspace and the probe; (**1.5 the independent control**: run the probe directly with
`node` and grep the token — proving the probe is runnable *without* hark, so a later
absence is attributable to a decision and to nothing else); (2) arm A; (3) arm B, greps
`"outcome":"denied"`, `"reason":"rule-deny"`, and asserts `out/probe.touch` is **absent**
and the token is **absent**; (4) arm C under `HARK_SHADOW=1`, asserts the token and the
file are **back**; (5) `hark audit export --run` on arm B's run id shows one
`spawn-denied`; (6) `hark shadow-report --since 1970-01-01T00:00:00Z --json` and the D2
predicate — `pass:false` here, with `shadowedDenials: 1` naming the reason (the demo
deliberately *fails* the gate it just made measurable, and says so); (7)
`bash checkpoints/m3-demo.sh`; (8) `node conformance/node-smoke-m7.mjs`. Prints
`M7 CHECK-IN: PASS`.

`conformance/node-smoke-m7.mjs`: `bunx tsc -b products/harken`, import the `dist/` root
under stock Node, and run two pure ops — `parseScopeBook(<pinned valid book>).ok === true`
and `d2Predicate({ …runs: 0… }).pass === false`.

### 7.4 Per-task test counts (tdd-developer finalizes; `number_of_tests` must equal the mechanically verified suite total — standing rule)

| Task | Suite | Tests |
|---|---|---|
| #1 | `products/harken/test/scopes.test.ts` | 13 |
| #2 | `products/harken/test/session.test.ts` | 12 |
| #3 | `products/harken/test/run.test.ts` | 14 |
| #4 | `products/harken/test/cli.test.ts` | 15 |
| #5 | `conformance/harken/deny-is-real.test.ts` | 14 |
| | **total** | **68** |

## 8. Freeze list (freezes at M7 close)

New and frozen by this contract `[ADR-0012]`: **`hark-scope/1`** (the scope-book format —
*also consumed by M8*, m8 §4.4), `hark-receipt/1`, `hark-run/1`,
`hark-audit-export/1`, `hark-shadow-report/1`, `hark-scopes/1`,
`harken/workspace-skeleton@1`; the §4.2 verb/argv table; the §6.1 HN code table and the
§6.2 exit law; the D2 predicate of §5; the receipts layout
`$SOVERAIN_HOME/hark/receipts/<hex>.json`. Consumed frozen and unchanged: the entire m3
surface, the m3 §2.4.4 banner literal, the harkness-grounding-1.0 rejection string.

## 9. Task → contract-section map (5 tasks, one module boundary each)

| # | task.file | Contract § | Sub­tasks | Tests | Depends on |
|---|---|---|---|---|---|
| 1 | `products/harken/src/scopes.ts` | §1, §0.1 | 2 (book format + parse/validate; resolution order + fold + digest + catalog) | 13 | — (manifest owner) |
| 2 | `products/harken/src/session.ts` | §2, §0.5 | 2 (tee + session/grounding; receipt write/read/list) | 12 | #1 |
| 3 | `products/harken/src/run.ts` | §3, §0.6 | 2 (`resolveCommand` + outcome table; shadow + capture + agent seam) | 14 | #2 |
| 4 | `products/harken/src/cli.ts` (+ `src/index.ts` `[ADR-0012]`, root `hark` script) | §4, §5, §6 | 3 (argv split + run/ground/explain; audit export + shadow-report + scopes; renderers + m3 byte-compat) | 15 | #3 |
| 5 | `conformance/harken/deny-is-real.test.ts` | §3.4, §7.2, §7.3 | 2 (the three-arm law + sweeps; D2 legs + demo + node-smoke) | 14 | #4 |

Tasks are strictly sequential (`depends_on_tasks` = the predecessor): `1→2→3→4→5`.
**On subtask sizing:** DEVELOPMENT_PLAN's "Task shape" rule says 3–7 subtasks, but the
later standing rule — *"one commit per subtask, and prefer single-subtask tasks"*,
learned from six M1 executor deaths — and shipped R3/R4 practice (1–2 subtasks per task)
supersede it in force. This map follows the later rule at 2–3. **Raised, not silently
resolved:** if the orchestrator wants the 3–7 band, split #1 into format/resolution/fold
and #4 into one task per verb group; the section boundaries above already cut that way.

Each task's `subagent_context` = its contract sections plus **only** the normative
sections named there (products-1.0 harkness row; authority-model-1.0 §3/§4/§6;
harkness-grounding-1.0 amendments 1–2) plus the m3 sections it consumes — never the
whole repository, never the whole of m3.

**Merge dependencies.** M7 merges independently of M5, M6, and M8. Two Wave-C-gate
obligations touch M8 without creating a build dependency in either direction: (i) the
`hark-scope/1` envelope is frozen **by this contract**, so both streams implement against
text, not against each other; (ii) at the Wave-C gate the orchestrator runs the
round-trip leg — `written scope --root <scratch> --json > s.scope.json && hark ground
s.scope.json --workspace <scratch> --json` must exit 0 with `enforcement: "advisory"` —
which is listed identically in m8 §7.3 and is owned by neither stream's tasks.
