# Shore

**Status:** alpha — survey suite 25 pass / 0 fail / 0 skip; 3 gates; 0 consumers; README present in survey, measured 2026-09-16T16:07:07.865Z at 414bf737c6e80bffc435996b8af7adbbec266a0f.

Shore is a local, contestable model of a person. It turns an explicitly granted
Writ corpus into a sealed set of evidence-backed claims, asks the person (or a
trusted reader) to resolve them, and preserves every correction without
rewriting the original reading.

Purpose: let a person contest model readings while preserving their evidence and corrections.

Start reading at `src/contracts.ts`; run `bun products/shore/demos/all.ts` from repository root. Success prints five build PASS lines and the final acceptance marker.

Shore is a boundary, not a memory store and not an authority. It never promotes
an observation into Memore, Harkness, or execution.

> Status: locally verified implementation draft. Fleet activation is blocked on
> the human-only protected-surface review described in
> `fleet/type-change-proposals/shore-stack-boundaries.rn`.

## Run locally

From the SOVERAIN repository root, with Node 24+ and dependencies installed:

```sh
bun run products/shore/src/cli.ts serve
```

Then open `http://127.0.0.1:4317`. The server refuses non-loopback bindings. Its
default state is a dedicated Writ library at `~/.shore`; override it with
`SHORE_HOME` or `--data-root`.

Import the original single-file artifact without starting the UI:

```sh
bun run products/shore/src/cli.ts import-legacy /path/to/shore.html
```

Import an old exported-answer file after the reading exists:

```sh
bun run products/shore/src/cli.ts import-answers answers.json --reading <seal>
```

## The five end-to-end boundaries

1. **Shoreline** freezes named Writ desk snapshots into an append-only corpus
   grant. Packet materialization occurs in a mode-0600 temporary directory and
   is disposed after extraction. Grant revocation prevents future readings but
   does not pretend to erase Writ history. A separate cache-clear action deletes
   derived packets and Sprint workspaces while retaining source history and
   sealed records. One grant may name desks from multiple Writ libraries.
2. **Soundings** records exact UTF-8 byte spans and pinned blob identities.
   Excerpts are resolved and digest-checked on disclosure and again before any
   cited claim can be published. Re-reading an identical span is idempotent and
   preserves its first observation time. Contradictory and
   limiting evidence already visible in a claim's domain cannot be omitted by
   regeneration. Local exact-span search operates only over the selected
   grant's evidence ledger.
3. **Sealed Reading** deterministically scores support, converts it to a
   `[0.05, 0.95]` agreement bet, selects three anchors, and runs a pinned Sprint
   spine that independently recomputes the reading seal before publication. An
   optional command judge is gated by a grant-level egress policy, an exact
   packet preview, a matching approval digest, and an environment interlock;
   its structured output is recorded before it can be sealed.
4. **Hearing** writes resolver-specific, append-only resolutions immediately.
   In-progress corrections and notes are Writ-backed drafts rather than browser
   storage. Corrections become successor Renown proposition versions.
   Evidence challenges are restricted to the claim's cited spans. Claims-only
   self-contained review HTML exports a digested response bundle; the subject
   may separately opt specific verified excerpts into an evidence-bearing pack.
   Duplicate imports are idempotent and tampering is rejected.
5. **Tide Table** segments calibration by scorer version, domain, coverage, and
   resolver role; excludes partly/unclear outcomes; hides undersampled bins;
   discloses accessible reliability rows only after the configured floor;
   computes a review queue on open for unresolved claims, distinct evidence,
   interpretation and meaning changes, possible user change, and poor
   historical calibration rather than using a hidden scheduler; and
   keeps every prior reading selectable against its pinned proposition version.

Split and merge are deliberately disabled in this unactivated draft. Renown
requires explicit source and target handles for those structural transitions;
the one-successor Shore resolution record cannot represent them honestly. The
human-owned schema and Renown writer decision is isolated in the protected
surface proposal rather than hidden behind a product-local approximation.

## Security and privacy posture

- No account, hosted backend, telemetry, or implicit model egress.
- Source libraries are read through public Writ surfaces and are never modified
  during a reading.
- The browser receives no source root in evidence records. Exact excerpts are
  fetched only when their disclosure is opened.
- Ordinary review export contains neither quotations nor paths. Evidence is
  included only when the subject explicitly selects it.
- macOS enforcement is labeled **advisory**. This process makes no native
  containment claim on Linux either; the future broker is a separate gate.
- A model is optional. The default judge manifest is `none`, and CI uses only
  recorded judgment fixtures.

To enable an explicitly reviewed command judge, create the grant with the
`review-required` policy in the UI and start Shore with both interlocks:

```sh
SHORE_JUDGE=command \
SHORE_JUDGE_COMMAND=/absolute/path/to/pinned-adapter \
bun run products/shore/src/cli.ts serve
```

The adapter receives one argument: the path to the exact JSON request shown in
the approval dialog. It must print only the documented closed candidates JSON
to stdout. Shore gives it an empty environment and a temporary packet directory
as its working directory. This is process hygiene, not native containment.

## Verification

```sh
bunx tsc -b packages/writ-core packages/sprint-core products/shore --pretty false
bun test packages/writ-core/test packages/sprint-core/test products/shore/test
node products/shore/dist/cli.js state --data-root /tmp/shore-node-smoke
```

The HTTP suite binds a temporary loopback port and may require local sandbox
permission. Tests cover canary exclusion through packet, evidence, search,
fake-model transmission, reading, and export boundaries; exact span joins;
source read-only behavior; seal mutation; unavailable evidence rejection;
contradiction retention; property-tested resolver isolation and proposition
preservation; Writ-backed drafts; real timestamps; proposition succession;
calibration segmentation; review-pack privacy and tamper rejection; duplicate
bundle import; legacy normalization; loopback refusal; cache deletion; and
accessibility affordances.

The clean-checkout verification matrix maps directly to the five builds:

| Build | Executable evidence |
|---|---|
| Shoreline | `corpus-evidence.test.ts`, `judge-clean-room.test.ts` |
| Soundings | `corpus-evidence.test.ts`, including exact-span search and join invalidation |
| Sealed Reading | `reading-resolution.test.ts`, `judge-clean-room.test.ts`, Sprint package tests |
| Hearing | `reading-resolution.test.ts`, `legacy-server-ui.test.ts` |
| Tide Table | longitudinal and calibration cases in `reading-resolution.test.ts`, plus live browser acceptance |

A single deterministic demo also exercises all five boundaries in order:

```sh
bun products/shore/demos/all.ts
```

It prints `SHORE BUILD 1` through `SHORE BUILD 5` acceptance lines and ends
with `SHORE END-TO-END DEMO: PASS`. See `products/shore/demos/README.rn`.

## Documentation contract

Shore exposes a package API and CLI for grants, readings, resolutions, calibration, and exports. It promises local contestability, not memory authority or native containment.

With installed dependencies, run the entry command; expect five build PASS lines and the final marker. A nonzero exit or missing marker is a boundary regression.

Owner: unknown; no product authority names an accountable maintainer or contact. Changes use repository review records under `reviews/gates/`.

Child project: `demos/README.rn`.
