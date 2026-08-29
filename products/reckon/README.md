# reckon

A to-do tool, and a place for the decisions you owe yourself, built as a strict
consumer of the Soverain stack. Reckon adds no primitive: a task is a renown
document, a change is a Writ version, and every query you can ask of a renown
corpus you can ask of your task list.

```bash
bun run reckon add "Pay September rent" --due 2026-09-01 --prio 0.9 --tag home
bun run reckon set pay-september-rent --completion 0.5 --note "transfer scheduled"
bun run reckon log pay-september-rent
```

```
2026-08-29T01:42:01-04:00  ----------  0    a9ed8e3360  reckon: open pay-september-rent
2026-08-29T01:42:08-04:00  #####-----  0.5  63c79cc75c  reckon: pay-september-rent 0 -> 0.5 (transfer scheduled)
```

## Completion is a number, not a status

`0` is not started, `1` is done, and anything between is exactly what it looks
like. Because completion is a renown modifier rather than an enum, it also
carries the two things an enum cannot:

```bash
# honest uncertainty — somewhere between a third and a half done
bun run reckon set port-the-parser --completion '[0.3,0.5]'

# a ladder that belongs to this task alone
bun run reckon add "Draft the ADR" --rungs 0,0.25,0.5,1
```

## Two questions, two mechanisms

Reckon answers "what is half-done now" from the renown index and "when did this
become half-done" from Writ versions, and it is explicit about the third
question — "what was half-done last Tuesday" — being the expensive one:

```bash
bun run reckon list --min 0.1 --max 0.9      # in flight, right now
bun run reckon log draft-the-adr             # this task's line through time
bun run reckon as-of HEAD~20                 # the whole list at a revision (reads every record)
```

`design.rn` explains why that boundary exists and why it was not papered over.

## Decisions live here too

A decision is a task whose completion is gated on a ruling rather than on work.
Its fields are `soverain/design-question@1`'s, unchanged, so a decision you file
here and a design question in `design-questions/` are the same record read two
ways.

```bash
bun run reckon add "Choose the storage shape" --kind decision \
  --question "Completion rag, writ version, or both?" \
  --options 'rag only -- cheap, no history || both -- the synthesis' \
  --recommend "both" --default "rag only"

bun run reckon list --kind decision --unanswered
bun run reckon decide choose-the-storage-shape --yes --decider sarthak
```

Ruling sets completion to `1`: the work the record names is the deciding, not
whatever the decision unblocks.

## It is a renown corpus, so use renown on it

Reckon ships no query language, because renown already has one. Copy
`renown-registry.json` beside your `tasks/` directory and the whole thing is
addressable:

```bash
bun run renown index .
bun run renown query --written '^completion0' .                  # not started
bun run renown query --written '^due[20000,20727]' --overlap .   # due before October
```

Free rags ride alongside the structural ones, so a project or person handle from
the rest of your corpus works on a task unchanged — which is the point of
putting tasks in renown rather than in a database of their own.

## What reckon depends on

| package | for |
|---|---|
| `@soverain/renown-core` | parsing records, reading tags and meta-tags |
| `@soverain/writ-core` | opening the library, committing, desk history, snapshots |
| `@soverain/renown-index` | nothing at runtime — you query with the `renown` CLI |

Every name reckon uses from Writ passes through `src/writ.ts`, which is the one
file to change if Writ's public surface moves.

## Status

Working, tested (24 tests), typechecks clean. Not yet wired into the fleet or
the merge gate. `reckon` writes into `tasks/` under `--root` (default: the
current directory) and takes a Writ version per save; in a directory that is not
a Writ library it still saves, and says so rather than pretending it has history.
