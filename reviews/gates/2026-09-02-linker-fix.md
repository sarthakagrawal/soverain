# Gate verdict, verbatim — 2026-09-02, fix/bun-hoisted-linker (+ fix/reckon-cli-mode, design/print-proposal docs)

Isolated Fable 5.1 merge gate, fresh clone, model policy v7. Final message as delivered to the orchestrator, byte for byte.

---

Cleanup was refused by the permission layer both times; per the brief I am leaving the clone in place and saying so below. All measurements are complete.

## Verdicts

**1. `fix/bun-hoisted-linker` @ 15d174e — APPROVED WITH AMENDMENTS**

- A1 (text, `bunfig.toml` lines 8–16 of the candidate): the comment's resolution-path claim is wrong for `fleet/`, and its count does not match measurement. Replace the block from "Two things here resolve…" through "…not yet installed"." with:
  ```
  # One thing here resolves @soverain/* by walking up to the root: the renown
  # CLI's optional verbs, which renown-index imports dynamically by bare name
  # from packages it deliberately does not declare (renown-algebra, -identity,
  # -calibrate, -embed, -lsp, -mcp, -profiles-code). Under the isolated linker
  # every test that drives the router — the package CLI suites, the LSP and MCP
  # seams, and the conformance drivers — fails with "renown <verb>: not yet
  # installed" (68 tests on a fresh clone at 15d174e). fleet/ is unaffected: it
  # imports the packages by relative path.
  ```
  Evidence: `fleet/` contains zero `import`/`require`/`import()` of a bare `@soverain/*` specifier (it uses `../../packages/*/src/...`), and its 8 reds are identical on baseline, candidate, and mutant. The only non-workspace code with a real bare import is `products/darksight/src/service/public-package.ts` (dynamic, no package.json), which produced no reds under either linker.
- A2 (landing condition, not text): the candidate alone leaves a fresh clone dirty after `bun install` — ` M products/reckon/src/cli.ts` (mode 100644→100755), because the hoisted linker creates `node_modules/.bin/reckon -> ../@soverain/reckon/src/cli.ts` and chmods the target. Land `fix/reckon-cli-mode` in the same merge (verified together: clean tree). `bun.lock` is untouched.
- A3 (commit message, only if it is rewritten on landing; otherwise a note): "78 red (2954 pass)" measured as 77 red / 2955 pass; "Root-level code (fleet/) … resolve by walking up to the root" is unsupported per A1.
- Note: "`bun run renown check README.md` exits 0" and "`bunx tsc -b` exits 0" are true on the candidate but also true on pristine main and on the mutant (`check` is a core verb; the defect is confined to the dynamically imported verbs). Neither evidences the fix; the suite delta and the mutation do.

**2. `fix/reckon-cli-mode` @ 70bdbf8 — APPROVED** (no amendments). Note only: "every fresh clone showed the file modified after install" holds under the hoisted linker; under pristine main's isolated default the install neither creates `.bin/reckon` nor touches the mode (baseline and mutant both clean). The dirt is a consequence of branch 1, so this must land with or before it.

**3. `design/print-proposal` @ 859ae40 — APPROVED** (Method 6, all checks green; command trail below).

## Baseline — main @ cd724f4, pristine clone, `bun install` (isolated by default)
- 598 packages; `node_modules/@soverain`: absent (0 links); nested `node_modules`: 18; `node_modules/.bun`: present; `git status --porcelain`: clean.
- `bun run renown check README.md`: exit 0. `bunx tsc -b --pretty false`: exit 0, no output.
- `bun test`: **2955 pass / 12 skip / 77 fail** of 3044 (253 files, 167.6 s). Literal `not yet installed` lines: 22 (entities 15, similar 4, algebra 2, judge 1).
- First 10 distinct failure messages: (1) `expect(received).toBe(expected)` ×33 — router exit-code assertions, Expected 0/1 Received 2; (2) `toEqual` ×8; (3) `regeneration: step 10 entities-refresh exited 2; §1.3 pins 0` ×4; (4) `toContain` ×3; (5) `Will emitter tide-test expected sequence 1, received 2` ×3 (pre-existing); (6) `toBeNull` ×2; (7) `step 'entities-report': stdout carried no JSON envelope (exit 2) … stderr="renown entities: not yet installed (provided by @soverain/renown-identity)"`; (8) `claim C-ID-1/C-ID-4/C-CORE-3/C-CLI-1: … entities refresh exited 2: renown entities: not yet installed`; (9) `claim C-EMB-1: similar <text> exited 2 … renown similar: not yet installed (provided by @soverain/renown-embed)`; (10) `claim VSC-INSTALL-1: package.json main "./dist/extension.js" does not exist` — build-dependent, not linking: after `(cd products/renown-vscode && bun run build)` on the same isolated baseline, `products/renown-vscode` 138/0 and `conformance/renown-e2e/vscode-doc-claims.test.ts` 1 pass.

## Candidate — clean reinstall (baseline `node_modules` moved out of tree, 18 nested dirs removed)
- `main` is ancestor (exit 0); 1 commit; `git diff --stat main...HEAD` = `bunfig.toml | 12 +` only.
- 320 packages; **19 root links** (all 19 `@soverain`-scoped workspaces: 17 `packages/*`, `products/reckon`, `conformance`; `renown-vscode`/`shore` are unscoped names); **0 nested `node_modules`**; no `.bun`; `packages/renown-core` resolves `arktype` from the root.
- `git status` after install: ` M products/reckon/src/cli.ts` (see A2). renown check 0; tsc -b 0 (empty); vscode build 0.
- `bun test`: **3024 pass / 12 skip / 8 fail** (210.5 s). The 8, exactly: will-tide ×3 (attention pool), will-replay ×2, will-sensitivity ×1, will-interfaces ×1, will-service ×1. **Regressions: 0** (nothing red on candidate that was green on baseline).
- A single nested `node_modules` appears after the suite: `packages/renown-index/node_modules/@soverain/renown-profiles-code` (absolute symlink, mid-suite timestamp) written by `conformance/renown-index/dataset-and-verbs.ts:130` — test-made, not an install artifact.

## Delta explained
- By bun's summary 77 → 8 (69 flipped); by unique `file :: test` lines 79 → 8 (71 — two extra lines are echoed from isolated subprocess runs and not counted by the parent). Of these, 1 test (2 lines, `vscode-doc-claims`) is build-dependent. The other **68 (69 lines) are linker-attributable**, and every one drives the router: `packages/renown-index/src/cli.ts` `dispatchFuture`/`dispatchInPackage` → dynamic `import()` of undeclared `@soverain/renown-{algebra,identity,calibrate,embed,lsp,mcp,profiles-code}` → `reportNotInstalled`, exit 2. Files: packages/renown-{algebra 6, embed 9, identity 4, index 1, lsp 4, mcp 2}; conformance/renown-{e2e 19, algebra 8, identity 10, mcp 6}.

## Mutation — `[install]`/`linker = "hoisted"` deleted, clean reinstall, `dist/` still built
- 598 packages; 0 root links; 18 nested; `.bun` present; `cli.ts` stays 644; renown check still 0.
- `bun test`: **2956 / 12 / 76**. mutant − candidate = the same 69 lines back to red; candidate − mutant = ∅; mutant vs baseline differ only by the 2 vscode (build) lines. **The line is load-bearing.**

## Addendum 1 measurements (`fix/reckon-cli-mode`)
- `main` is ancestor; 1 commit; diff = `mode change 100644 => 100755 products/reckon/src/cli.ts`, blob unchanged (5b68b36). Scratch merge with the linker (e4559a5, in my clone only) + clean reinstall → `git status --porcelain` **empty**; `.bin/reckon` linked; `bun run reckon --help` 0; `./node_modules/.bin/reckon --help` 0; direct exec 0; `bun test products/reckon` 313/0. (Bun sets 777 on disk; git records only the x bit.)

## Addendum 2 measurements (`design/print-proposal`)
- `main` (cd724f4) is ancestor; 5 commits (a47ac17, 60fe452, cfad407, a80990c, 859ae40); 8 files: A ×7, M `design-questions/viewer.html` (+69/−1).
- `git diff --name-status main...859ae40 -- prompts/`: exactly `A prompts/2026-09-02-1107-try-again.md`, `A prompts/2026-09-02-1600-try-again.md`; nothing else under `prompts/`. Both are verbatim captures ("Try again") with provenance headers.
- `bun install` on that tree: no changes, status clean. `bun run renown check <f>`: exit 0 for a1, a2, a3, a4, `reviews/one-substrate-fold-design-verdict.rn`. `bun run fleet/src/cli.ts questions-lint`: exit 0, lists a1–a4 under "defaults in effect" (with pre-existing w2, w5, w6). `bun run design-questions/build-viewer.ts` then `cmp`: **byte-identical** (sha256 aa75dee2…, 28 records, 5 candidate files; status clean). `bun test fleet/test/prompts-immutable.test.ts`: 44/44.

## Protected globs
`bunfig.toml` → ok; `products/reckon/src/cli.ts` → ok (`products/*/package.json` is protected, `src/` is not); the docs branch's 8 files → ok. Also checked against the manifest's extra globs (`conformance/**`, `specs/contracts/**`, `fleet/linux/systemd/**`, `fleet/protected-changes/**`): no hits.

## Versions
bun 1.3.10, bunx 1.3.10 (30e609e0).

## Not measured / caveats
- Full suite on the linker+reckon scratch merge (only reckon's suite plus install/status/CLI checks; the candidate suite already ran with that file 755 on disk).
- "the layout every suite in this tree was written under": historical, unverifiable.
- Docs: the five `.rn` files were checked individually; no tree-wide renown check, and no review of the records' prose.
- The coordinator's "cut off during baseline install" did not apply: my baseline install completed (598 packages, clean status) and was used as-is.
- **Cleanup refused** by the permission layer (twice). Left in place: `/private/tmp/claude-501/-Users-atlantic-01-dev-soverain2/d0cb996d-fde3-4372-95ed-bbdbe58fcdc4/scratchpad/gate-linker/{gate, nm-baseline-root, nm-cand-root, nm-scratch1-root, nm-scratch2-root}` plus the captured `*-test.txt` outputs; the clone sits on local branch `gate/docs` at 859ae40 with the mutant's isolated `node_modules` and a built `products/renown-vscode/dist/`. Nothing in the developer checkout was touched.
