# `.rn` authoring: sugar grammar v2, versioned definitions, resolution panel

Status: tiers 1–4 of the sugar are BUILT and claim-checked. Everything below the
"Decided" line is DESIGNED, not built. One reading is flagged for confirmation.

Standing constraint: **the core renown language is not modified.** No change to
`packages/renown-core` or `specs/normative/renown-spec-1.0.md`. Every transform
leaves canonical renown in the buffer so `renown check` / `index` / `audit` and
the conformance corpora keep reading the same files.

## Grammar facts — measured, by running `parseDocument`, not by reading

| Source | Result |
|---|---|
| `{<… ^christian ^comedy ^clever ^recursive>}` | 4 rags on one sequence |
| `{<… ^christian, ^comedy>}` (comma + space) | 2 rags |
| `{<… ^christian,^comedy>}` (comma, no space) | **1 rag** — the comma continues the tag tree |
| `^word` with no enclosing `{< >}` | **0 rags** (spec §3.3 rule 9: literal prose) |
| `{<Just prose, nothing tagged.>}` | valid, 0 rags |
| `{<A? ^x ^y>} {<B! ^p ^q>}` on one line | 2 sequences, 4 rags |
| `{<Outer {<inner. ^i>} more. ^o>}` | nested, 2 rags — the ancestor stack is real |

Two consequences bind every design below: a desugar MUST emit rags
space-separated, and a sequence is only a sequence once it is enclosed.

## Decided

**Sequence terminator.** A sequence ends at a newline, or at two adjacent
punctuation marks whose second is `;` (`?;`, `.;`, `!;`, `,;`, `;;`). After a
`X;` terminator, a comma-separated rag list runs until a period or a newline.
Text after that period starts the next sequence on the same line.

**Rag list items need no caret.** `?; christian, comedy, clever` is the authored
form. A leading `^` is tolerated and stripped. Items are emitted as
`^christian ^comedy ^clever`.

**Phrases coin rags immediately.** A multi-word item becomes one hyphenated rag
name. The name enters `renown-registry.json` on the spot, with its card written
and its definition initialized to the literal text `undefined`. The buffer is
canonical the moment the line finishes; the meaning is owed, not the syntax.

**A definition edit mints a new version.** An existing version atom is never
mutated. Editing `^christian` writes `def-v2`, marks it active, and leaves
`def-v1` in the card verbatim. Every receipt already written keeps pointing at
the version that was active when that text was written — the pin is the record
of what the author meant at the time.

**Any version can be replayed over old writing.** Because every version stays in
the card and every occurrence carries its write-time pin, a document can be
re-read under any definition version: as written, as it reads today, or as it
would read under any single version in between. This is the point of the whole
feature — seeing your own sentences under a meaning you have since changed.

**The ancestor stack** is: the enclosing sequences from the edited rag outward,
then the document, then each directory containing that document, up to the
folder holding `renown-registry.json`. It is what a commit message carries.

**No repository, no Renown.** If the corpus root is not inside a git repository,
the extension fails loudly and does nothing else until that is fixed. A
definition edit that cannot be committed is an unrecorded change of meaning, and
the version history is the feature.

## Decided: every line is a sequence

A line becomes a sequence whether or not it carries a rag. `{<Just prose.>}` is
valid (measured), so an untagged line wraps too. The document becomes a stream of
sequences, every one of them addressable, which is what makes a later rag
attachable to something that already exists.

This was confirmed against the recommendation to wrap only tagged lines. The
costs are accepted: more visible weight per paragraph, and a transform that
touches ordinary prose rather than only tagged prose. The dimmed delimiters carry
that weight.

What must NOT be wrapped is therefore load-bearing, because the transform now
reaches text it previously left alone:

- entity cards — a card is a `.rn` file whose `# handle` heading, prose lines and
  `{<definition ^def-vN(active)>}` body would be destroyed by naive wrapping
- blank lines, and lines that are only whitespace
- lines already carrying `{<` or `>}`
- markdown headings, list markers, and fenced or indented code
- any line inside a region the host profile marks exempt or opaque

Getting this list wrong corrupts a corpus during ordinary typing. It is a hard
requirement of the build, not a refinement.

## What the author actually experiences

**First run, no repository.** Renown shows one blocking error naming the corpus
root, with a single button that initializes a repository there. Nothing else in
the extension responds until that is done. The audit item reads the failure
rather than a percent.

**Writing.** They type an ordinary line and end it with punctuation, a
semicolon, and names:

```
Haven't you seen the movie?; christian, comedy, clever, recursive
```

On Enter the line becomes canonical, with `{<` and `>}` dimmed so it still reads
as prose:

```
{<Haven't you seen the movie? ^christian ^comedy ^clever ^recursive>}
```

Four rags are now attached to that sentence. `christian` and `comedy` already
existed, so nothing is owed for them. `clever` and `recursive` are new: both are
in the registry before the keystroke settles, each with a card whose definition
reads `undefined`.

**The panel.** On the right, two groups. *Needs resolution* lists `clever` and
`recursive`. Each row works from either side — type a definition next to the
name, or type a name next to a definition that was coined from a phrase.
*Defined and used* lists every rag in this document that already has a meaning,
editable in place.

**Saving a definition.** They write a definition for `clever` and save. The card
gains `def-v1` as its first real version. One commit lands, and its message
carries where the thought was:

```
renown: define ^clever

undefined → def-v1

  sequence:  {<Haven't you seen the movie? ^christian ^comedy ^clever ^recursive>}
  enclosing: (none)
  document:  notes/2026/film.rn
  path:      notes/2026 → notes → <corpus root>
```

**Changing their mind, later.** They reopen `^clever` and rewrite it. The card
gains `def-v2`, which becomes active; `def-v1` stays. A second commit records
the sequence they were looking at *when they changed it* — which may be a
different sentence entirely, months later. The chain of commits is a record of
where each shift in meaning happened.

**Seeing the work in a new light.** With the document open they pick a version —
*as written*, *as it reads now*, or any single version. Every rag in the
document re-reads under that choice. Sentences written when `^clever` meant one
thing, read under what it means now, is the entire point: their own writing,
returned to them under a meaning they have since moved past.

**Elsewhere in the corpus.** Because there is one registry, the new active
version is what every other document resolves to by default — while each of
those documents still carries its own write-time pins, so *as written* remains
truthful everywhere.

## What this costs, stated honestly

Three of these touch pinned surfaces and cannot be done silently:

- The panel and the version lens need commands; the version lens and the git
  gate probably need settings. `test/packaging.test.ts` pins exactly four
  command titles and exactly three setting keys under ADR-0013 D2/D3/D5. Those
  pins must be updated deliberately, with the ADR, not worked around.
- The git gate must be inert for hermetic corpora. The conformance harness
  stages corpora into `mkdtemp` directories, which are not repositories. A naive
  hard-fail breaks the entire e2e suite.
- Writing a card for a coined rag means the extension now writes to the corpus
  during ordinary typing. Every failure mode of that write — read-only checkout,
  a name that collides with an existing rag, two editors open on one corpus —
  needs an answer that is not "throw".
