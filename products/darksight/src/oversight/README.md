# oversight

A local, high-level view over any project darksight can open.

`soverain/oversight@1` is a **declaration**: what the records are, which axes
classify them, which axis the folds descend on, which axis colours the bars,
and what may be counted. One project, one declaration. darksight renders every
declaration through the same folds, so a second project costs a JSON file.

## The rule worth knowing

A metric must name a field that exists on the records, **or** declare itself
`unmeasured` with a reason. There is no third option. This is why the D2F view
shows `written 0/36` beside the sentence "no field records it" instead of a
number that looks like a measurement — the honest zero is enforced by the
schema rather than remembered by whoever writes the page.

## The fold contract

Every fold: one ≤28-word sentence, one bar whose segments sum to its item
count, a what's-changed line, a call, ≤3 descents each with a preview. A
violation fails the render and writes nothing. Exceptions are declared with a
reason and printed in the page footer, never silently permitted.

## Files

- `declaration.ts` — the schema, its validator, and metric computation.
- `fold.ts` — root → spine → leaf fold tree.
- `lint.ts` — the contract as a gate.
- `render.ts` — one renderer, every declaration.
- `cli.ts` — `node --experimental-strip-types cli.ts <declaration.json> [--out x.html]`

## Why this is NOT in `src/capabilities.json` (a decision, not an omission)

`runtime.ts` computes `blocked = catalog.capabilities.filter(c => c.backend !== "shared").length`
and reports `compatibility: blocked === 0 ? "candidate" : "uncertified"`. That
catalog measures **Renown parity** against the `renown-vscode 0.6.0` baseline —
Fleet derives the baseline from the extension and fails on a missing command,
setting, registration, source classification, native adapter or browser story.

Oversight has no counterpart in the Renown extension. Listing it there would
either lie (`backend: "shared"` for something no public `@soverain` package
backs) or inflate `blocked` for a reason unrelated to Renown debt — and in both
cases the number stops meaning "Renown parity debt", which is the only thing it
is for.

So oversight needs its **own** declaration surface, parallel to the parity
catalog rather than inside it, before it ships as a product capability.
Deliberately left undone here rather than guessed: `fleet darksight inventory`
is the verifier and it needs bun, which is not available in the session that
wrote this. **Sarthak: run `bun run fleet/src/cli.ts darksight inventory`
before wiring oversight into the catalog.**

## Authoring

`document.open` now reports `writable` per document kind, and `document.save`
writes any non-`.rn` kind with a `versionToken` check. `.rn` still throws
`-32040` pending the ceremony. This is not a loosening of that boundary: the
prohibition names Renown semantics, and markdown has none.
