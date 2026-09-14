# reckon

**Status:** beta — survey suite 431 pass / 0 fail / 10 skip; 2 gates; 0 consumers; README present in survey, measured 2026-09-14T08:11:12.580Z at fd29d2450a96abc68a6fc98b1effeb649a35f818.

A to-do tool, and a place for the decisions you owe yourself, built as a strict
consumer of the Soverain stack. Reckon adds no primitive: a task is a renown
document, a change is a Writ version, and every query you can ask of a renown
corpus you can ask of your task list.

Purpose: turn private commitments and owed decisions into queryable, versioned Renown work.

Start reading at `src/model.ts`; run `bun test products/reckon/test/model.test.ts` from repository root. Its nineteen passes and zero failures prove task-model behavior.

```bash
bun run reckon add "Pay September rent" --due 2026-09-01 --prio 0.9 --tag home
bun run reckon set pay-september-rent --completion 0.5 --note "transfer scheduled"
bun run reckon log pay-september-rent
```

## The REPL

Bare `reckon` opens a terminal app rather than printing usage. Type a title —
saying the due date, the context and the priority **in the line** with `@` and
`!` — and press **Enter** to open the task: one record in `tasks/`, one Writ
version. **Tab** steps into the rags for anything the line does not say.

```bash
bun run reckon
```

```
────────────────────────────────────────────────────────────────────────────
  due 2026-09-01
   1. [ ]     rent      pay September rent
  due 2026-09-04
   2. [/] !!  compiler  port the parser  (work)
   3. [>]     deck      prime it  after sand-the-deck
  no due date
   4. [~]     admin     renew passport  until 2026-12-01
  2 shown of 4 · 2 waiting · done hidden · /help
▸ get eye appointment @health !! @in 2 weeks
  due @2026-09-12 │ prio !0.8 │ project · │ context @health │ until · │ after ·
  @home · @tomorrow · #project · !! priority   ⇥ rags   ↑↓ list   ^f filter
```

The line reads `[state] priority  project  title  due  (contexts)`.

The box is the state, and every state a task can be in is one glyph in it:
`[ ]` not started, `[/]` under way, `[x]` done, `[~]` asleep until a date, `[>]`
waiting on the task in front of it.

The **project** stands in its own column, unprefixed — a column needs no sigil
to say what it is — padded to the widest project on screen. The **contexts**
sit in parentheses rather than wearing `^`, because in renown `^name` means a
rag follows, and a reader who sees `^garage` on a reckon line and `^garage` in
a renown document is entitled to think they are the same construct. `@garage`
is still how you type one, and the record still keeps plain rags: this is a
reading, not a re-encoding.

The **completion number is not on the line**. The box beside it already answers
"what state is this in", which is the only thing the number was scanned for. A
laddered task at 0.25 and one at 0.75 both draw `[/]`, so the rung is now a
number you *check* rather than one you scan: `s` on the row and `reckon show`
both name it in full, and it is on the record, in `reckon log` and in `--json`
exactly as before.

When the list is sorted by a **due date** — `due`, and the default
`due-then-priority` — the date becomes a heading and leaves the rows it was
repeated on; undated tasks group under a final `no due date`. Sorted by
priority the dates interleave, so a heading could not be true of the run
beneath it, and the date stays on each row.

The **id** is off by default, because `slugify` derives it from the title and a
list drawing both prints the same words twice on every short task; `/ids`, or
`reckon list --ids`, turns the column on.

### Saying it in the line

`@` and `!` resolve as you type, and the strip shows what each one became — a
cell marked with the sigil it was typed with is a cell the *line* filled.

| you type | it means |
|---|---|
| `@home` `@ally-home` `@DC` | a **context** — the word becomes a rag on the record, lowercased |
| `@tomorrow` `@fri` `@next week` `@in 2 weeks` `@sep 1` `@2026-09-01` | a **due date**, resolved to an exact day |
| `!` `!!` `!!!` | a **priority** — 0.5, 0.8, 0.95, the same three runs the list draws back |
| `!high` `!urgent` `!0.8` | the same, said in words or as a number |
| `#juneau-apartment` | the **project** — one per task, hyphen-separated words |
| `^buy` | a **kind** of work — the word stays in the sentence and is coloured; many per task |
| `@^tom` | force the **context** reading of a word the date grammar would otherwise take |

One `@`, two readings, and the text decides: `@` followed by something the date
grammar can read is a due date, anything else is a context. `!` is its own
sigil because priority is its own question — and `!!!` is both the value and
the picture of it. `#` is the third and last: a **context** is a set a task can
join several of, a **project** is the one thing it belongs to, and asking
"which one" twice in a line is a complaint rather than a union.

`^` is the odd one out, and deliberately so. `@fri` and `#deck` are facts
*about* a task and belong in columns; `^buy` is a fact about a *word in* the
task — the verb "buy" is itself the thing being assigned — so lifting it out
would destroy the sentence it modifies. The caret stays where you typed it, on
screen and on the record.

Three things it deliberately will **not** do:

- `dave@example.com` keeps its `@` — a sigil has to open a word.
- `@3pm` is refused by name. Reckon's due date is a **day** (`^due<epochDay>` is
  what every query sorts on), so a time of day is never quietly rounded away.
- A due date given both in the line and in the rag, *differently*, is an error
  naming both values — never a silent precedence rule.


| key | what it does |
|---|---|
| `Ctrl-F` | the filters, from anywhere |
| `Tab` / `Shift-Tab` | step into the rags, then cycle forward / back; wraps through the title |
| `Enter` on a rag | finish that rag and return to the title — it never opens the task from inside the strip |
| `Enter` on the title | open the task, or run the `/command` you typed |
| `Esc` | back to the title, keeping what you typed |
| `↑` / `↓` | step into the list — the arrows move the tasks, not a shell history |
| `Ctrl-C` | clear what you are composing; again on an empty line, quit |
| `Ctrl-D` | quit |

Rag values are lenient and resolve at save, so the record on disk keeps exactly
one canonical form:

| rag | takes |
|---|---|
| `due` | `2026-09-01`, `today`, `tomorrow`, `yesterday`, `+3d`, `+2w`, `+1m`, `fri`, `next friday`, `next week`, `in 2 weeks`, `sep 1`, `1 sep`, `eom`, `eoy` |
| `prio` | `0`..`1`, or `low` / `med` / `high` / `urgent` |
| `kind` | `task` or `decision` |
| `project` | one project — `juneau-apartment`; `#juneau-apartment` in the line says the same |
| `context` | free rags, comma or space separated — `health, eyes` |
| `until` | defer — the day the task wakes up, in the same words `due` takes |
| `after` | the task this one waits behind — an id or a unique prefix |
| `rungs` | this task's ladder — `0, 0.5, 1` |
| `note` | free prose kept on the record |

There is **one** date grammar: `due: next friday` typed in the rag and
`@next friday` typed in the line resolve through the same code to the same day.
The same leniency works on the flags — `reckon add "…" --due fri --prio high` —
and `reckon add "fix the sink @home !! @fri"` reads the line exactly as the
REPL does.

### `^kind` — assigning the work

`^buy a kettlebell` marks `buy` as a **kind** of work. Many per task, anywhere
in the title, and the word stays in the sentence:

```
   1. [ ] !!  wellness   ^buy a kettlebell  due 2026-09-04
   2. [ ]     deck       sand the ^deck and then ^paint it
```

The first time reckon sees a kind it asks one question, once:

```
────────────────────────────────────────────────────────
  new kind ^buy — what should be worked out for it?
  (enter on an empty line leaves it a plain marker)
✎ which kettlebell, what it costs, what it opens up
```

**Enter** with text writes `assignments/kind/buy.rn` and takes a Writ version of
it; **Enter** on an empty line writes nothing and the caret stays a plain
marker; **Esc** abandons the whole task. The ask fires on the *kind*, so the
second `^buy` task never asks again — that is what makes the caret cheap enough
to type.

The brief is a renown document, not a JSON string, so `renown query '^buy'`
reaches the task and the brief with one word:

```
{<record: assignment
schema: soverain/reckon-assignment@1
id: buy
facet: kind
runner: llm-cli
agents: gemini, codex
created: 2026-08-29

^assignment ^kind(buy)>}

{<which kettlebell, what it costs, what it opens up
^brief ^kind(buy)>}
```

On the task's own record the caret is kept in the title, escaped, with the kinds
projected onto a header and two rags — `^buy` for the corpus-wide question and
`^kind(buy)` for "what is assigned":

```
title: \^buy a kettlebell
kinds: buy
...
^reckon ^completion0 ^buy ^kind(buy) ^project(wellness)
```

**A caret means ASSIGNED, not "an LLM ran."** The document says `runner:`, never
`model:`, because assignment could mean an email to a person, a message, a
script, a purchase on a date — or another person using this same tool. Six
runners are registered (`llm-cli`, `person`, `email`, `message`, `script`,
`purchase`) and **all six are stubs**: each reports itself unavailable with a
sentence saying why. **Nothing executes yet.** A kind is a marker with a brief
behind it.

`assignments/context/<name>.rn` and `assignments/project/<name>.rn` are read by
the same loader and covered by the same tests, and nothing in the terminal app
creates, shows or fires them yet.

`design-assignment.rn` records why the caret stays in the sentence, why the
kinds are derived from the title rather than stored beside it, and why a brief
is resolved when a run is dispatched and never when it is queued.

### Long titles

The **title is never truncated**; it goes onto the record whole. What is capped
is the **id**, because a Writ commit subject is pinned at 72 characters (§2 pin
2) and the id is the part of it that varies. `src/subject.ts` derives the
budget from the longest subject reckon can write rather than guessing it, and
cuts the slug on a word boundary:

```
get eye appointment and photo-sensitive lens tint glasses
→ tasks/get-eye-appointment-and-photo-sensitive.rn
```

When a subject still will not fit, the **decoration** gives way and the name
stays: `reckon: <id> [0,0.5) -> 1 (note)` becomes `reckon: <id> set` before it
ever shortens the id. What was dropped is on the record, and `reckon log` reads
it back off the versions.

### Into the list

`↑` and `↓` step out of the prompt and into the tasks themselves. The arrows
belong to the list because the list is the thing on screen; recalling what you
typed a minute ago is the shell's job, and in reckon it is a record in `tasks/`
a keystroke after you typed it.

| key | on the selected task |
|---|---|
| `↑` / `↓` | move; `↑` past the top puts you back in the prompt |
| `Enter` | **advance it** |
| `x` or `Space` | the same, for hands that already know `x` |
| `e` | edit it — the record loads back into the prompt and its rags |
| `a` | open a new task that waits for this one |
| `d` | drop it — asks first; the removal is a Writ version like any other |
| `s` | show the whole record |
| `⇧a` | stage it — add it to the batch `⇧s` will name and save |
| `⇧s` | name and save whatever is staged, as a new filter |
| `Ctrl-F` | the filters |
| `Esc` | back to typing |

What **advance** means is read off the record rather than off a mode. A plain
task flips `[ ]` ⇄ `[x]`. A task with `rungs` climbs to its next rung, shows it
as `[/]`, and wraps round to the bottom past the top:

```
[ ]     draft the ADR          ⏎     (0)
[/]     draft the ADR          ⏎     (0.25)
[/]     draft the ADR          ⏎     (0.5)
[x]     draft the ADR          ⏎     (1)
[ ]     draft the ADR                (0)
```

That is what `[/]` is for: on a laddered task, a box that stayed `[ ]` until the
work was finished would read as a key that did nothing. The rung itself is in
brackets here for the sake of the example — the line does not carry it. `s`
does, and so does `reckon show`.

### Filters, and the order

**`Ctrl-F` opens the filters from anywhere** — the prompt, the list, or an
empty screen, which is exactly when you most need them and when a list-mode key
could not reach them. `/filter` does the same. The menu is built **from the
tasks on hand**: the projects that exist, the contexts that exist, and each one carrying
the count it would keep. `↑`/`↓` move, `Enter` or `Space` toggles, and `Esc` puts you back
in the list it just narrowed — with the cursor on it, ready to work. Contexts
accumulate; project, due window, priority floor and sort are radios.

So the loop is: `Ctrl-F`, narrow to what you care about, `Esc`, then `↑`/`↓` and
`Enter` down the tasks that are left.

```
    project
      #juneau-apartment      1
    due
  ▸   overdue                0
      due today or sooner    0
      due within 7 days      3
      has a due date         3
      no due date            0
    priority
      !   marked at all      1
      !!  high and up        1
      !!! urgent             1
    waiting
      show deferred and chained tasks
    sort
    ✓ due date, then priority within it
      due date only
      priority only
```

### Staging a batch, and saving it as a filter

The facets above narrow the whole list at once. Sometimes what you want is
smaller and more particular: a handful of tasks, picked one at a time, that
happen to matter together — a grocery run, a triage pass — regardless of what
filter is active when you find each one.

`⇧a` on any task, in any view, adds it to that session's staged batch — it
does not matter whether the list is filtered or not, or whether the filters
change between one `⇧a` and the next. Once something is staged, a line above
the prompt says so:

```
                                     staged 2 of 6 shown · 5 total · home 3 · errands 2
```

The first count is how many of the tasks **on screen right now** are already
staged; the second is the **session total**, across every view visited; the
rag tally is summed over the whole staged batch, not just what is on screen.

`⇧s` names the batch and files it away — a new `saved` option in the filter
menu (`Ctrl-F`) that narrows to exactly those tasks, from now on, in every
future session. It is a **snapshot of the ids**, not a rule: editing tags on
those tasks later, or other tasks acquiring the same tags, does not change
what the saved list matches. Saving clears the staged batch; a name already in
use is refused rather than overwritten.

Sort lives in the same menu, because "which of these do I see" and "in what
order" are one question asked twice. The default buckets by **due date** and
ranks by **priority inside the bucket**; either half can be taken alone. Done
sinks in every order, and an unset priority sorts in the middle rather than the
bottom — "sort by priority" must not mean "hide everything untriaged".

Whatever is active is named on the line under the list, so a narrowed list is
never mistaken for a short one.

### A task inherits the filter it was born in

Open a task while a filter is active and it carries whatever makes it a member
of that set. Under `#deck` and `^garage`, `sand it` opens as a deck task tagged
garage — no retyping, and nothing that leaves the list it was born in the
moment it is written.

You can see it before you press Enter. The rag strip pre-fills the inherited
cells and marks them `+`, which is a third provenance beside the two it already
had: `project #deck` is a project you typed into the title, `project deck` is
one you typed into the cell, and **`project +deck` is one the filter gave you**.

```
  due · │ prio · │ project +deck │ context +garage │ until · │ after · │ …
```

**What you typed beats what you inherited**, in a slot that holds one answer.
`sand it #kitchen` under a `#deck` filter opens a kitchen task, silently — the
typing is the more recent and more specific act. A *set* unions instead:
`sand it @errands` under `^garage` carries both, because a second context is
not a correction of the first.

And a filter that cannot honestly claim anything **says so** rather than
guessing. A due window inherits no date: "due within 7 days" is a window and a
task needs a date, and stamping `today + 7` would put on the record a promise
nobody made. A priority floor inherits no priority, for the same reason — `!!`
and up is a band. So do `waiting` and `sort`, which are a view switch and an
order, not facts about a task at all.

This is a property of the filter *mechanism*, not a list of special cases.
Every dimension of the filter — context, project, due window, priority floor,
waiting, sort — is a **facet** that declares how it narrows a list and whether
it can imprint on a new task; a facet added later participates in the
inheritance without anyone remembering to wire it up.

### Deferring, and chains

`until` is the day a task **wakes up**; `due` is the day it is **wanted by**.
They are different promises, so they are different fields. A deferred task is
marked `[~]` and kept out of the list until its day; a task with an `after` is
marked `[>]` and kept out until the task in front of it is done.

Neither state is stored. Both are worked out on every read, because the
calendar moves and tasks get finished without anyone touching the record — a
stored `blocked` flag would be stale exactly when it mattered.

A chain is that link repeated. There is no list object:

```bash
reckon chain 'sand the deck @2026-09-02 #deck || prime it @2026-09-04 || paint it @2026-09-06 !!'
```

```
1. sand-the-deck  (ready)
2. prime-it  after sand-the-deck
3. paint-it  after prime-it
```

Each link is an ordinary reckon line, so `@dates`, `!priority` and `#project`
all work inside a segment, and **each numbered item carries its own due date**.
Only the first is awake. Finish it and the next one wakes — and if the app is
open when that happens, it says so, once, on a line above the block:

```
  → ready now  prime it  (was waiting on sand-the-deck)
```

No bell, no banner to dismiss. A defer date arriving while nobody is typing is
noticed by a quiet minute-long tick that redraws only when it has something to
say. `/after <ref>` does the same thing one link at a time, and `a` in the list
is that key.

Commands take a **list number or an id prefix**:

```
/list [all|open|done|decisions]   /show <ref>   /log <ref>
/done <ref>                       /set <ref> <0..1 | [lo,hi]>
/edit <ref>                       /drop <ref>   /filter    /ids
/after <ref>                      /chain <link> || <link> || …
/rule <ref> yes|no|<words>        /help         /quit
```

The REPL never enters the alternate screen buffer, so everything it prints
stays in your scrollback.

```
2026-08-29T01:42:01-04:00  0    a9ed8e3360  reckon: open pay-september-rent
2026-08-29T01:42:08-04:00  0.5  63c79cc75c  reckon: pay-september-rent 0 -> 0.5 (transfer scheduled)
```

## Assigned work: what a caret actually does

A `^kind` with a brief behind it **fires when you press Enter**. The run is
detached — the prompt comes straight back, because a to-do prompt that blocks
thirty seconds on a model is a prompt you stop typing into. The task is saved
and versioned first; the run is a separate thing that happens to a record that
already exists, so a refusal or a model that never answers costs the run and
never the task.

Both CLIs answer — `agy` (Antigravity) and `codex` — one after the other, and
each answer is filed as its own renown document under `notes/<task-id>/`:

```
  ⋯ ^buy queued
  → 2 notes  buy an adjustable kettlebell
      agy: 5 rags, 1 novel — notes/buy-an-adjustable-kettlebell/…-agy.rn
      codex: 3 rags — notes/buy-an-adjustable-kettlebell/…-codex.rn
```

The count line says how many runs are in flight (`2 queued`), and a finished
run announces itself on one line above the block — the same surface a deferred
task uses when it wakes. No bell. `/work <ref>` re-runs a kind whose brief has
changed, or one for a task opened before its kind had a brief.

### It spends a subscription, never API credit

This is pinned, and the pin is a literal in [`src/billing.ts`](src/billing.ts):

```ts
export const BILLING: "subscription" = "subscription";
```

Deliberately **not** an environment variable, a flag, or a config file — every
one of those can be set by a process, which means every one of them can be set
by an agent, and spending real credit should be a decision a person makes in a
diff another person can read. Flipping it turns `test/billing.test.ts` red on
purpose: that test is not checking the constant, it is making the flip
impossible to do quietly.

Underneath the pin, three things enforce it rather than merely intending it:

- every credential-shaped variable is **stripped** from the agent's
  environment — the named ones, plus anything matching `*_API_KEY`, `*_SECRET`,
  `*_CREDENTIALS`, and the Vertex path (`GOOGLE_GENAI_USE_VERTEXAI`,
  `GOOGLE_CLOUD_PROJECT`), which bills a cloud project rather than a key;
- the check runs on the environment **about to be handed over**, not on the
  intention to scrub it, because the scrub and the spawn are two lines of code
  and the failure mode is a third line appearing between them;
- the command line is checked too, since `--api-key` reaches the same paid
  endpoint with a perfectly clean environment.

Each note records which variables were stripped, by name and never by value.

### The queue compounds

Runs queue **per runner**, and not to control cost. The runners are often
building the system they run inside, so a run that starts after another has
finished can read what that one wrote. That makes one law load-bearing, and it
is the thing a naive queue gets wrong: a queued run resolves its brief, its
vocabulary and its corpus context **at dispatch, never at enqueue**.
Snapshotting the inputs when the task was opened would preserve the ordering
and throw the benefit away — every run would go out with identical context and
the queue would be pure latency.

Each note therefore carries a `saw:` line naming the notes that already existed
when it ran. Two answers to one brief with identical `saw:` lines changed their
minds; a longer `saw:` line was told more.

### Nothing unparseable enters the corpus

Output is parsed before it is filed. A body that is not renown is written
beside the note as `.raw` — the bytes are never thrown away — and the note says
why, ragged `^quarantined`. A note also inherits the task's project and
contexts, so a query for `#wellness` finds the research and the task together.

The rags an agent is asked to use live in `assignments/vocabulary.rn`, injected
into every brief and **checked, never enforced**: a rag the agent invented is
kept and flagged `^novel-rag`, because a novel rag is the signal that the
vocabulary needs a word.

Agents run with their working directory in a **fresh temp directory**, not in
the corpus. Both of these CLIs will happily edit the tree they are started in,
and the tree they could damage is the one holding the very task records they
were asked about.

## reckon declares no public API

reckon is consumed as a **bin** — `bun run reckon`, and the REPL inside it.
There is no `src/index.ts` and `package.json` names no `exports`.

That is a decision, not an omission, and it is [ADR-0046](../../adr/0046-reckon-is-a-strict-consumer-with-no-public-api.rn).
ADR-0003 makes every package public entry an ADR-bearing surface, because
declaring a public API is meant to be deliberate. Nothing in the repository
imports `@soverain/reckon`, so the most deliberate thing available is to
decline a surface no consumer has asked for. The modules are ordinary ESM and
deep-import fine from a test or a sibling meanwhile.

When something does want to import reckon, that consumer is the concrete
question an ADR can answer — which modules, at what stability, for whom — and
the barrel comes back under it.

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

The number does not appear on the list line — `[/]` says a laddered task has
moved, not how far. It is still the record, so it is still everywhere a record
is read in full:

```bash
bun run reckon show draft-the-adr            # `complete  0.25`, and `s` in the REPL
bun run reckon log draft-the-adr             # every rung it has stood on
bun run reckon list --json                   # `completion` on every task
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

Every narrowing the REPL menu offers is a flag too, because they are the same
product seen twice:

```bash
bun run reckon list --project juneau-apartment --min-prio 0.7
bun run reckon list --due-by 2026-09-05 --sort priority
bun run reckon list --waiting                # only what is deferred or chained
bun run reckon list --no-due --ids
```

`list` shows **ready** tasks by default, the same as the REPL. What is held
back is never held back silently: the count line says how many are waiting, and
`--waiting` / `--ready` name both halves.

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

Working, tested (86 tests), typechecks clean. Not yet wired into the fleet or
the merge gate. `reckon` writes into `tasks/` under `--root` (default: the
current directory) and takes a Writ version per save; in a directory that is not
a Writ library it still saves, and says so rather than pretending it has history.

## Documentation contract

Reckon exports a private CLI and REPL for task records, decisions, and agent-loop controls. It adds no primitive and exposes no public library API.

With installed dependencies, run the entry command; expect 19 passes and 0 failures. A nonzero exit marks a task-model regression.

Owner: unknown; no product authority names an accountable maintainer or contact. Changes use repository review records under `reviews/gates/`.

This project has no child projects.
