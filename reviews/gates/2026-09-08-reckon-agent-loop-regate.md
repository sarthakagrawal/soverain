# Re-gate verdict, verbatim — 2026-09-08, build/reckon-agent-review @ 7c25552 against main @ 860afcc

Independent re-gate by Claude Opus 5, fresh clone, ADR-0044 discipline: the agent that accepts must not have produced. This session did not produce the amendments in 7c25552 and had no part in the branch's authorship, so it may gate them. The first gate's APPROVE WITH AMENDMENTS was never committed as a record — it survives only as prose in 7c25552's commit message — so this file is the first gate record the reckon cluster has. Nothing was merged, pushed, or deleted.

---

**VERDICT: APPROVE** — build/reckon-agent-review @ 7c25552 against main @ 860afcc. All six guards the first gate found untested are now non-vacuous under re-mutation, plus a seventh the amendment added. The honesty fix renders. The service-worker bypass was real and is closed — proved against a real Chromium, not read off a comment. Zero new test failures against main, tsc clean, 23 renown documents clean, merge is conflict-free. Six findings, none blocking.

## Method

Fresh `git clone --no-hardlinks` of the primary repo into
`/private/tmp/claude-501/-Users-atlantic-01-dev-soverain2/6acfd776-a404-4961-8f9c-f8455555ccea/scratchpad/gate-reckon-regate/clone`, `bun install --frozen-lockfile`, hoisted linker, 322 packages. A second clone at `860afcc` carries the main baseline. The 415/0 figure the orchestrator supplied was re-measured, not trusted; every guard the commit message names was re-deleted and the suite re-run.

## Numbers

- **Candidate `7c25552`, whole repo:** 3392 pass / 12 skip / 9 fail, 3413 tests across 278 files. (A first run in the same clone gave 3391/12/10 — see Finding 2.)
- **Main `860afcc`, whole repo:** 3280 pass / 12 skip / 10 fail, 3302 tests across 260 files. (First run: 3276/12/14.)
- **Delta:** +112 pass, +111 tests, +18 files, −1 fail.
- **`comm` on the sorted `(fail)` name sets: the candidate-only set is EMPTY.** Nine failures are common to both ends — the Fleet Will inbox CSP interface, G10 known-divergence fixtures, two Will deterministic-replay cases, Will policy-weight sensitivity, three attention-pool cases, and the stack-wide b&w-thinking census. One failure is main-only (`single-clone Linux bootstrap > copies only a validated ChatGPT account cache`), in a tree the branch does not touch.
- **Package suites, candidate:** reckon 415 pass / 0 fail over three consecutive runs; renown-vscode 144 pass / 0 fail on a settled tree.
- **Package suites, main:** reckon 313/0 across 14 files; renown-vscode 138/0 across 18 files. At the branch parent `7136768`: reckon 403/0. The commit message's "403 to 415" and "142 to 144" both reproduce.
- `bunx tsc -b --force` at the root: exit 0, no output.
- `bun run packages/renown-index/src/cli.ts check` over all 23 `.rn` files the branch adds or changes since `cdd3962`: 23 clean, 0 failures. The loop was verified non-vacuous against a deliberately malformed file (exit 1).

## The mutation battery

Each guard was deleted or weakened in the clone, the suite re-run, then the file restored and `git status` confirmed clean. Every one of the seven goes red, and in every case the killing test is the one the amendment added.

| # | Guard deleted | Suite | Killed by |
|---|---|---|---|
| 1 | `approval.ts` — the Ed25519 `verify(...)` call | 414/1 | `signed exact-payload approval receipts > rejects a tampered signature even when the key id and card match exactly` |
| 2 | `connector-grants.ts` — the standing-grant origin check | 414/1 | `encrypted standing connector grants > rejects a proposal naming an origin, or a request ceiling, the standing grant does not allow` |
| 3 | `connector-grants.ts` — the standing-grant request-ceiling check | 414/1 | the same test (it asserts both guards separately) |
| 4 | `inbox.ts` — the served `APP` reordered so the bound terms append AFTER the agent's description | 414/1 | `bound terms are shown mechanically… > the served app.js appends the bound-terms block to the DOM before the agent's description block` |
| 5 | `playwright-browser.ts` — `!matches(request, expected)` dropped from the commit-phase guard, leaving presence-only | 414/1 | `Playwright guarded browser port > refuses a commit-phase request whose shape does not match what was approved` |
| 6 | `playwright-browser.ts` — `serviceWorkers: "block"` reverted to the pre-amendment `newContext` call | 414/1 | `Playwright guarded browser port > blocks service workers so the request-shape guard cannot be bypassed by a service-worker fetch` |
| 7 | `multimodal-archive.ts` — the JSON-envelope `openBytes(...)` read replaced with a throw | 141/3 | `decryptMedia recovers plaintext written in the JSON private-envelope format (format 2)` |

All six the first gate named are confirmed non-vacuous, and the seventh — the service-worker guard the amendment itself introduced — is too.

## The honesty fix, checked by rendering rather than by grep

A grep for the corrected label would pass even if the browser path never rendered it. The served `/app.js` was instead executed verbatim against a minimal DOM shim, fed by the served `/api/cards` JSON from a running inbox server. What a human actually sees, in DOM order:

```
h3: Bound terms — see each row for what is enforced
dt: Adapter                                                    dd: guarded-browser/purchase@1
dt: Declared amount ceiling (agent-declared, not enforced …)   dd: GBP 1200.00
dt: Allowed origins                                            dd: https://not-the-pharmacy.example
dt: Request ceiling                                            dd: 3
dt: Connector scopes                                           dd: payments:card-1
dt: Re-checked before submit — origin                          dd: https://not-the-pharmacy.example
dt: Re-checked before submit — price                           dd: GBP 1200.00
h3: Agent's description (not verified)
li: Confirm a £12 prescription refill from the usual pharmacy.
```

The string `this is what will happen` appears in neither the served shell nor the served `app.js`. The bound-terms block precedes the agent's prose in real append order, not only in source-text order. The claim under the fix was also traced to source: `maxAmountMinor` is compared only against a standing grant's own declared ceiling (`connector-grants.ts:94`) and never against a price observed on a page, while `allowedOrigins` (`actions.ts:166,230`) and `maxRequests` (`actions.ts:171,287,305`) genuinely are enforced. The row is honest and the heading is defensible.

## The service worker, checked against a real browser

The branch's own test asserts that `serviceWorkers: "block"` is passed to `newContext` on a fake driver. That proves the option is passed; it proves neither that a service-worker request really escapes `page.route` nor that blocking really closes it. Both were measured against real Chromium 1234 with a page that registers a worker which issues its own `POST` on `postMessage`:

```
===== serviceWorkers: "allow" =====
page.route SAW      : ["GET /"]
server ACTUALLY got : ["GET /","GET /sw.js","POST /from-service-worker"]
>>> BYPASS DEMONSTRATED: a material POST left the browser WITHOUT passing the request-shape guard.

===== serviceWorkers: "block" =====
page.route SAW      : ["GET /"]
server ACTUALLY got : ["GET /"]
>>> NO service-worker-originated request escaped.
```

The hole the amendment claims to close was real, and closing it works.

## Merge

`git merge-base main HEAD` is `cdd3962`; main has moved nine commits since. `git merge-tree --write-tree main HEAD` produces tree `fb5714a` with exit 0 and no conflict messages. Main's nine commits touch `DECISIONS.rn`, `bootstrap/`, `conformance/`, `plans/`, `proposals/`, `portraits/observations/`, `prompts/` and `renown-agent-logs/`; the branch touches `products/reckon`, `products/renown-vscode` and its own dated observation and log files. No overlap. **Clean merge, no resolution required.**

## Findings

1. **amendment** — The first gate's APPROVE WITH AMENDMENTS was never written to `reviews/gates/`. The three other gates of the same night (`2026-09-07-clean-state.md`, `2026-09-07-visa-manifest-security.md`, `2026-09-08-open-rulings.md`) all recorded their verdicts verbatim; this cluster's exists only as narrated prose inside `7c25552`'s message, where it cannot be diffed against what was actually fixed. This file partly repairs that, but it is a re-gate, not the original.

2. **note** — "renown-vscode 142 to 144, all green over repeated runs" is true on repeated runs and misleading on the first. A fresh clone's first `bun test products/renown-vscode` shows 2 reds (`the bun CJS bundles (§2.4) > build:client emits dist/extension.js as CJS with vscode external` and `the vsix packaging smoke (§2.5) > the package script writes to a temporary path…`); both are green on every subsequent run. This is the same first-run build-artifact artefact `2026-09-07-clean-state.md` recorded for the vscode doc-claims suite. It is not a regression — it reproduces at the parent commit too — but a reader who runs the suite once in a clean tree will not see what the commit message promises.

3. **amendment** — The new Host pin refuses `localhost:<port>`. Measured against a running inbox: `Host: 127.0.0.1:<port>` → 200, and `localhost:<port>`, `127.0.0.1` (no port), `evil.example` and an empty Host all → 403 `Host header mismatch.` The URL handed to the human is the `127.0.0.1` form, so the intended path works; but a human who types `localhost:<port>` out of habit gets an opaque 403, and the obvious repair — loosening the comparison — would reopen exactly the rebinding read the check was added to close. The safe fix is an explicit allowlist of `127.0.0.1:<port>`, `[::1]:<port>` and `localhost:<port>`: RFC 6761 forbids `localhost` from resolving off-loopback and browsers enforce it, so admitting that one name costs nothing.

4. **note** — The service-worker test is a seam assertion: it checks that the option reaches `newContext` on a fake driver, not that a service-worker request is blocked. This is structural, not a defect of this commit — every test in `playwright-browser.test.ts` drives a fake driver, and the guarded browser has no real-browser test anywhere in the tree. The real effect was verified out-of-band above. A single real-Chromium smoke test behind an opt-in environment variable would convert the whole guarded-browser suite from a description of Playwright's contract into a check of it.

5. **amendment** — The UI-ordering test asserts `indexOf("article.append(bound)") < indexOf("article.append(description)")` in the served script's *source text*. That is a proxy for the property it means: a reorder achieved with `insertBefore` or `prepend` would leave the source order intact and the test green while the human saw the agent's prose first. Executing the served script against a DOM shim — as this gate did, in about forty lines — asserts the append order directly.

6. **note** — Of the two tests added for the JSON-envelope media path, only one kills the mutation they were written for. `JSON private-envelope media ciphertext stays bound to its archive-relative path (format 2)` asserts `rejects.toThrow()`, so it passes when `openBytes` is replaced by a bare throw. The pair works because its sibling fails; but that test alone is vacuous against precisely the mutation class this whole exercise exists to catch, which is worth naming in the file that catches it.

## Producer / accepter separation

This gate produced no fixes, so ADR-0044 is not strained: nothing in this record blesses work this session authored. Findings 1, 3 and 5 are amendments left for a producer other than this one.

Preamble files (validated, exit 0 each):
- `portraits/observations/2026-09-08-0130-opus-5-reckon-regate.rn`
- `renown-agent-logs/2026-09-08-0130-opus-5-reckon-regate.rn`
