# prompts/ — a dataset on user intent

{<This directory is a dataset of the user's prompts to working agents, captured
verbatim, one file per prompt, timestamped. It exists on the user's 2026-08-28
directive: "save all my prompts in the soverain2 repo as separate files,
timestamped, and have a readme that explains this is a dataset on user intent."
^dataset ^purpose ^user-directive>}

{<The unit of the dataset is INTENT, not instruction: each file preserves what
the user actually asked for, in the exact words and at the exact moment they
asked it, so that later analysis — of how intent evolves, how rulings arrive,
how directives compress across a program's life — has primary sources rather
than paraphrases. ^dataset ^rationale>}

## Format

{<One file per prompt: `YYYY-MM-DD-HHMM-<slug>.md`, where HHMM is the best-known
receipt time in local time (EDT as of the dataset's start). Each file opens with
a short metadata header — `received`, `session`, `context` (what the prompt
responded to) — then a `---` separator, then the prompt text VERBATIM: typos,
spacing, and punctuation preserved exactly as received, because the raw text is
the data. Where the exact submission time was not captured, the metadata says so
and gives the bounds that are known. ^format ^convention>}

{<The prompt files are deliberately NOT renown-annotated, as an explicit
exception to ADR-0030's every-prose-is-renown rule: annotation is authorship,
and these records must stay unauthored. This README carries the rags; the data
stays raw. ^format ^adr-0030-exception>}

## Collection discipline

{<Collection is ongoing from 2026-08-28. Agents receiving user prompts in this
repository append them here in the same format, in the same turn they act on
them. Backfilled entries (prompts recovered after the fact) must say so in
their metadata. Nothing here is ever edited after capture; a correction is a
new file, never a rewrite. ^discipline ^append-only>}
