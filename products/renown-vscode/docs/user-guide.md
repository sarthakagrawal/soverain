# Renown for VS Code — the user guide

This guide covers Renown for VS Code end to end: install, set up, and use it
without a terminal beyond one copy-paste step. Chapters 1 through 7 use only
the words defined in `ste-controlled-vocabulary.md`, checked by
`_tools/ste-lint.mjs`. Chapters 8 and 9 are optional and covered separately at
the end. Every sentence below that ends with a `(claim VSC-…)` marker is checked
against the shipped extension by `conformance/renown-e2e/vscode-doc-claims.ts`;
the Claims appendix indexes every one of them.

## 1. What Renown does

![Renown regions inside the VS Code window](diagrams/window-regions.svg)

Renown is an extension that helps you write with tags. A tag is a short
label you type next to a word or phrase, for example `^customer-name`. A
registry file lists the tags your project folder allows and gives each one
a plain-text definition.

The extension adds three things to the editor. First, a completion list
appears while you type a tag, and it shows the tag's current definition.
Second, an entity card shows the full definition for the tag under your
cursor. Third, an audit status item in the bottom bar shows what percent of
your tagged text used a checked, current tag. The extension activates for
markdown files, plain text files, files with the `.rn` extension, and the
writable view of a `.rnd/` note package; it does not claim other file types
(claim VSC-REACH-1).

Renown never guesses a tag's meaning for you. A registry file states each
tag's definition in plain text, and you write it.

## 2. Install the extension

VS Code installs the extension from one file, `renown-vscode.vsix`. Follow
these steps in VS Code:

1. Open the command palette (`Ctrl+Shift+P` on Windows and Linux,
   `Cmd+Shift+P` on macOS).
2. Type "Extensions: Install from VSIX..." and select it.
3. Select the `renown-vscode.vsix` file in the file picker.
4. Wait for VS Code to show "Renown" in the extensions view.
5. Restart VS Code if it asks you to.

You now have the extension installed (claim VSC-INSTALL-1).

## 3. Set up your project folder

![A project folder Renown can read](diagrams/project-folder-layout.svg)
![Five steps from a bare folder to a working setup](diagrams/setup-sequence.svg)

Renown needs two things in your project folder: an open folder, and a
registry file named `renown-registry.json`. Follow these steps:

1. Open your project folder in VS Code (File menu, then "Open Folder...").
2. Create a file at the top of that folder named `renown-registry.json`.
3. Copy the starting content below into that file.
4. Save the file.
5. Reload the window (command palette, then "Developer: Reload Window").

```json
{
  "schemaVersion": "renown/registry@2",
  "dimensions": {
    "confidence": {
      "scale": "probability",
      "encoding": "unit",
      "integersOnly": false,
      "domain": { "lo": "0", "hi": "1", "loClosed": true, "hiClosed": true },
      "pool": "none"
    }
  },
  "tags": {
    "confidence": { "dimension": "confidence", "modifierKinds": ["scalar"] }
  },
  "entities": {
    "e_customer-name": { "card": "entities/e_customer-name.rn", "kind": "field" }
  }
}
```

The registry file needs a `dimensions` block and a `tags` block. Renown
rejects a registry file without both. An empty file also fails.

Each name under `entities` is a tag name. Each `card` value names a second
file. That second file holds the tag's definition. Create it now at
`entities/e_customer-name.rn`, with this content:

```
# e_customer-name

Current definition:

{<The legal name of the buying organization on the contract. ^def-v1(active)>}
```

When your project folder is open and it has no `renown-registry.json` file,
the extension shows exactly one warning: `Renown: no renown-registry.json
found under "<your folder path>". Point renown.corpusRoot at an indexed
corpus.` (claim VSC-REGISTRY-1). The extension still starts, but every
completion list stays empty and every entity card stays blank until you add
the file.

By default, Renown reads and writes inside the first folder VS Code has
open (claim VSC-CORPUS-1). Chapter 7 covers the corpus root setting, which
lets you point Renown at a different folder.

## 4. Write tags in your text

Renown reads a tag only inside a marked sentence. A marked sentence opens
with `{<` and closes with `>}`. A caret and a tag name go at the end of it,
after your own words:

```
{<Acme signed the renewal this quarter. ^e_acme-corp>}
```

A caret and a tag name in plain text, outside a marked sentence, is not a
tag. Renown ignores it.

Every tag name starts with `e_` for a thing, or `prop_` for a claim. The
name must match an entry in your registry file.

1. Type `{<` where you want a marked sentence.
2. Type your own words.
3. Type a space, then a caret.
4. Type the start of a tag name.
5. Select a name from the completion list (chapter 5 covers this list).
6. Type `>}` to close the marked sentence.

Renown reads marked sentences in markdown files, plain text files, and
`.rn` files.

### Shortcuts in `.rn` files

In a `.rn` file the extension types the marked-sentence characters for you.
Three shortcuts do this. Each one leaves the exact text a marked sentence
needs, so every other Renown tool still reads your file.

- Type a caret straight after a word. The extension wraps that one word
  (claim VSC-SUGAR-1).
- Type a comma, then a caret, at the end of a line. The extension wraps the
  whole line (claim VSC-SUGAR-2).
- Type a square bracket. The extension opens a marked sentence. A closing
  square bracket steps past the end of it (claim VSC-SUGAR-3).
- End a line with punctuation, then a semicolon, then names separated by
  commas. The extension wraps the line and attaches every name to it
  (claim VSC-SUGAR-4). A name of several words becomes one hyphenated name.

Inside a marked sentence the extension changes nothing you type. A square
bracket there stays a value bracket, as in `confidence[0.8]`.

## 5. Use completion and the entity card

While you type a tag name, VS Code shows a completion list with the
matching tag names from your registry file, each one with its current
definition text.

To read a tag's full definition at any time:

1. Place your cursor inside a tag anywhere in an open file.
2. Open the command palette.
3. Type "Renown: Show Entity Card" and select it.
4. Read the definition in the panel that opens beside your file.

The panel shows the tag's name, its current version, whether it is frozen,
and its full definition text (claim VSC-CMD-SHOWCARD-1). If your cursor is
not inside a tag, VS Code shows the message "No entity card at cursor"
instead of a panel (claim VSC-CMD-SHOWCARD-2). If no file is open in the
editor, VS Code shows a message that names the missing editor instead of a
panel (claim VSC-CMD-SHOWCARD-3).

## 6. Check the audit status item

![The three audit status item states](diagrams/audit-status-states.svg)

The audit status item lives in the bottom status bar. It shows one of three
messages (claim VSC-AUDIT-1):

- `Renown: N% informed` — N percent of the tags you used trace to a
  definition you saw.
- `Renown: no receipts` — Renown has not yet recorded any accepted tag.
- `Renown: audit unavailable` — Renown could not compute the percent this
  time; chapter 7 lists common causes.

Point your mouse at the status item to read a tooltip with three counts:
receipts, raw uses, and findings (claim VSC-AUDIT-2).

To see the full report:

1. Open the command palette.
2. Type "Renown: Show Audit Report" and select it.
3. Read the "Renown" panel that opens in the Output view.

The panel lists the percent, the receipt count, the raw-use count, and
every finding, one per line (claim VSC-CMD-SHOWAUDIT-1). When Renown
cannot compute the percent, the panel instead lists every error code and
message it received, so you can see why (claim VSC-CMD-SHOWAUDIT-2).

To force a fresh check without waiting:

1. Open the command palette.
2. Type "Renown: Refresh Audit Status" and select it.

## 7. Settings and troubleshooting

Open VS Code Settings (`Ctrl+,` / `Cmd+,`) and search "renown" to find the
eight settings used in chapters 1 through 8. Version 0.5 keeps their earlier
types and defaults and adds three optional settings listed in chapter 9
(claim VSC-SETTINGS-V4-1).

| Setting | Default | What it does |
|---|---|---|
| `renown.corpusRoot` | empty | Points Renown at a project folder. Empty uses the folder VS Code has open. Renown uses a path you type exactly as you typed it, if it exists (claim VSC-CORPUS-2). |
| `renown.receipts.enabled` | on | Records which tags you accepted from the completion list. Turn this off to stop that recording; every other feature keeps working (claim VSC-RECEIPTS-1). |
| `renown.serverPath` | empty | For development only. Most readers never need to set this. |
| `renown.authoring.enabled` | on | Enables write-time wrapping, completed-rag registration, and generated definition pins. |
| `renown.saveCommits.enabled` | on | Creates one factual saved-history record for each changed Renown source file in a manual save batch. |
| `renown.saveCommits.includeAutoSaves` | off | Includes Auto Save events when turned on. |
| `renown.saveCommits.metadata` | `{}` | Adds validated string metadata to saved history. |
| `renown.saveCommits.validators` | `[]` | Runs trusted validators as argument arrays, without a shell, before recording saved history. |

If you set `renown.corpusRoot` to a path that does not exist, VS Code shows
one warning that names the path, and Renown falls back to the folder VS
Code has open (claim VSC-CORPUS-3).

To restart Renown's background helper without restarting VS Code:

1. Open the command palette.
2. Type "Renown: Restart Language Server" and select it.

Renown stops its background helper, then starts it again, in that order
(claim VSC-CMD-RESTART-1).

**Common problems**

- The audit status item reads "Renown: audit unavailable." Restart the
  language server (above). If the message stays, your computer may be
  missing a required background program; ask your project's technical
  contact for help.
- The completion list stays empty. Check that `renown-registry.json`
  exists in your project folder and that it lists the tag you are typing.
- A setting you changed does not seem to apply. Restart the language
  server (above).

## 8. (Optional) Author rags directly and resolve their meaning

This chapter is optional and does not use the controlled vocabulary from
chapters 1 through 7.

Write-time changes below run only in a `.rn` file or the editable projection of
a `.rnd/` package, and only when `renown.authoring.enabled` is on (the default).
Markdown and plain text keep completion, hover, checks, and navigation without
writing to the corpus (claim VSC-AUTHOR-SCOPE-1).

**Finishing a line writes a marked sentence.** Type an ordinary line and
press Enter. Renown rewrites it as a marked sentence, tagged or not
(claim VSC-AUTHOR-1). End the line with punctuation, a semicolon, and a list of
names separated by commas, and every name in that list attaches to the
sentence right before the semicolon (claim VSC-AUTHOR-2):

```
Haven't you seen the movie?; christian, comedy, clever, recursive
```

becomes

```
{<Haven't you seen the movie? ^christian ^comedy ^clever ^recursive>}
```

A name of several words becomes one combined name and is written into your
project folder's tag list right away, with its meaning marked as owed
(claim VSC-AUTHOR-3). Renown never rewrites a heading, a list line, a
fenced or indented code block, an already-marked sentence, or the small
file that holds one tag's full meaning (claim VSC-AUTHOR-4). Running the
same rewrite over an already-marked file changes nothing
(claim VSC-AUTHOR-5).

**Completed names and source pins.** Renown waits until the parser recognizes a
whole rag and you close the token; typing the letters of a longer name never
registers its prefixes. A completed undeclared name receives an `undefined`
card, while a completed use of a defined name receives a direct `def-vN` child
without losing its existing modifiers or meta-rags (claim VSC-AUTHOR-PIN-1).

**The definition viewer.** Open the command palette and select "Renown: Show
Definition Viewer". Its searchable right-side panel groups Pending/Blocked,
Needs Definition Here, Defined Here, Corpus Backlog, Frozen/Invalid, and All
Rags; a first definition can be entered in place, while a defined row opens its
card (claim VSC-VIEWER-1). The older "Show Resolution Panel" command opens this
same viewer. The needs-definition and defined groups are derived from the rags
used in the open document (claim VSC-PANEL-1). Saving a meaning writes and
records the definition transaction together, never one without the other
(claim VSC-PANEL-2).

**Changing a meaning keeps every earlier one.** Renown never erases an
earlier meaning; a changed meaning becomes a new, separate entry, and the
earlier one stays exactly as it was written (claim VSC-VERSION-1).

**The definition lens.** Open the command palette and select "Renown: Select
Definition Lens". As Composed follows an occurrence's explicit pin (then
labels any legacy inference), Latest selects each rag's active version, and
Custom can choose a version independently for each rag. Hover and definition
navigation use the selected lens without changing source text
(claim VSC-VERSIONLENS-1).

**Reknown note packages.** A `.rnd` note is a directory, never a regular file.
Its `reknown/package@1` manifest points to an immutable
`reknown/generation@1` generation whose ordered `.rn` members have stable
UUIDs and SHA-256 digests. Saving an unchanged projection creates nothing;
changed sequences create a complete new generation while matched sequences
keep their member IDs (claim VSC-RND-1).

Use the Reknown Notes view or the Create, Open, Adopt, and Preview Reknown Note
commands. The v0.4 command surface also includes pin migration, save-commit
retry, split and merge definition operations, and the definition viewer/lens
commands (claim VSC-SURFACE-V4-1).

**Save history.** A manual save collects changed Renown sources for 250 ms,
derives one shared content ID, and queues one deterministic, parser-validated
commit per changed `.rn` source. Auto Save is excluded by default, unrelated
working-tree/index changes are not included, and a failed validator leaves the
file saved with a retry item instead of discarding work (claim VSC-SAVE-1).

**Renown needs a saved-history folder.** If your project folder is not one,
Renown shows one message naming the folder, with a button that turns it
into one; nothing else in this chapter works until that button is used
(claim VSC-GITGATE-1).

## 9. (Optional) Use local AI without changing human text

This chapter is optional. It covers artificial intelligence and does not use
the controlled vocabulary from chapters 1 through 7.

**Start from off.** `renown.ai.mode` defaults to `off`. In that mode, normal
activation does not create an AI client, contact a broker or model, open an AI
output channel, or create an AI artifact. The five AI commands and passive
Renown AI view are additive; completion, authoring, definitions, `.rnd`
packages, save history, and the existing audit keep their v0.4 behavior even
when AI is unavailable (claim VSC-AI-1).

The three optional settings are `renown.ai.mode`,
`renown.ai.insertionPolicy`, and `renown.ai.vocabularyRetries`. Their defaults
are `off`, `machine-zones`, and `2` respectively. The Settings editor describes
the insertion-policy choices and the zero-to-two retry bound.

**Use local preview on the Mac.** LM Studio must expose its authenticated
OpenAI-compatible server only at `http://127.0.0.1:1234/v1`, with exact model
aliases `local-math` and `local-writer`. Start the external broker with
`LM_STUDIO_API_KEY` in its process environment, then select `local-preview`.
The extension sends the prompt you enter and includes an editor selection only
after you choose that disclosure. Before each inference the broker checks
`/v1/models` for both aliases, uses the authenticated streaming chat endpoint,
and has no cloud, redirect, alternate-model, or non-loopback fallback. The
result opens as a read-only `renown-ai-preview:` document and cannot be applied
to the corpus. Formal work uses `local-math`, language work uses
`local-writer`, and mixed work gives the writer only validated math conclusions
and immutable placeholders. A corpus-vocabulary-only request is checked and
retried by code rather than trusted to the model (claim VSC-AI-2).

**Treat certified Linux as a conditional guarantee.** `certified-linux` never
downgrades to preview. It stays unavailable unless native Harkness, session
revocation, Writ selection, Written authority, audit v2, identity checkpoints,
and witnessed audit are all current. Workspace Trust is required before a
machine zone can be added or a certified publication can begin. A session
binds exact, clean, committed `.rn` paths and an optional bounded rag query.
Writ selects ranges from the
committed Git objects; the broker independently verifies every object, range,
content digest, and receipt before Harkness can authorize release. The durable
access receipt records paths, byte ranges, and digests, never plaintext.

A model can return only complete Renown sequences, never a patch or filesystem
operation. Trusted apply code injects `^machine-provenance1` into every new
sequence, binds a one-use approval to the original bytes and authority state,
and proves `after = prefix || insertion || suffix` with prefix and suffix
byte-identical to the human file. It publishes only the target and its
provenance sidecar after parser, registry, lock, editor, save-queue, and Git
checks pass (claim VSC-AI-3).

The native Linux worker is a byte-release relay, not the language model. LM
Studio remains on the Mac, and the trusted base includes the broker, parser,
Git transaction code, operating systems, LM Studio, keys, and witnesses. The
guarantee covers actions that pass through those trusted services. It does not
erase information already disclosed, constrain facts learned during model
training, detect every act of a compromised kernel or administrator, or repair
a compromised trusted base.

Before each new disclosure, certified mode checkpoints the configured identity
inventory. That list may include a `soul.md`, but Renown does not require one.
After scope narrowing, the session is revoked and only the newest checkpoint
whose receipt dependencies remain allowed can be restored. Accepted Git,
provenance, and audit history remain. Suspected bypass requires quarantine, key
rotation, new session genesis, and reimaging when the host cannot be trusted.

## 10. Claims appendix

Every machine-checked claim this guide makes, in the order it appears above.

| ID | Section | Claim |
|---|---|---|
| VSC-REACH-1 | §1 | the extension activates only for markdown, plain text, and `.rn` files |
| VSC-INSTALL-1 | §2 | "Extensions: Install from VSIX..." installs the shipped `renown-vscode.vsix` and VS Code lists "Renown" afterward |
| VSC-REGISTRY-1 | §3 | a project folder with no `renown-registry.json` produces exactly one warning naming the folder and the corpus root setting |
| VSC-CORPUS-1 | §3 | an unset corpus root setting resolves to the first open workspace folder |
| VSC-CMD-SHOWCARD-1 | §5 | Show Entity Card opens a panel naming the tag, its version, frozen state, and definition text |
| VSC-CMD-SHOWCARD-2 | §5 | Show Entity Card with no tag at the cursor shows "No entity card at cursor" instead of a panel |
| VSC-CMD-SHOWCARD-3 | §5 | Show Entity Card with no open editor shows a message naming the missing editor, never a silent no-op |
| VSC-AUDIT-1 | §6 | the audit status item shows exactly one of three fixed messages |
| VSC-AUDIT-2 | §6 | the audit status item's tooltip carries receipts, raw-use, and finding counts |
| VSC-CMD-SHOWAUDIT-1 | §6 | Show Audit Report writes the percent, receipt count, raw-use count, and every finding to the Renown output panel |
| VSC-CMD-SHOWAUDIT-2 | §6 | Show Audit Report on a failed check lists every error code and message instead of throwing |
| VSC-CORPUS-2 | §7 | Renown uses an absolute corpus root path exactly as typed, when that path exists |
| VSC-RECEIPTS-1 | §7 | turning off the receipts setting stops receipt recording without disabling completion, hover, or the entity card |
| VSC-CORPUS-3 | §7 | a corpus root path that does not exist produces one warning naming the path and falls back to the open folder |
| VSC-CMD-RESTART-1 | §7 | Restart Language Server stops then starts the same running helper, in that order |
| VSC-SUGAR-1 | §4 | a caret typed straight after a word wraps that one word as a marked sentence |
| VSC-SUGAR-2 | §4 | a comma then a caret wraps the whole current line as a marked sentence |
| VSC-SUGAR-3 | §4 | a square bracket opens a marked sentence outside one and stays a value bracket inside one |
| VSC-SUGAR-4 | §4 | punctuation then a semicolon turns a comma-separated list at the end of a line into names attached to that line |
| VSC-AI-1 | §9 | AI defaults off and remains additive to every frozen v0.4 feature |
| VSC-AI-2 | §9 | local preview uses only authenticated loopback LM Studio, exact model routes, explicit text, and a read-only result |
| VSC-AI-3 | §9 | certified mode fails closed and only publishes receipt-bound, provenance-tagged byte insertions |
| VSC-AUTHOR-1 | §8 | finishing a line rewrites it as a marked sentence, tagged or not |
| VSC-AUTHOR-2 | §8 | punctuation, a semicolon, and a comma list attaches every name in the list to the sentence right before the semicolon |
| VSC-AUTHOR-3 | §8 | a several-word name is combined into one name and written into the tag list immediately, meaning marked as owed |
| VSC-AUTHOR-4 | §8 | a heading, a list line, a code block, an already-marked sentence, and a tag's own meaning file are never rewritten |
| VSC-AUTHOR-5 | §8 | running the rewrite again over an already-marked file changes nothing |
| VSC-AUTHOR-SCOPE-1 | §8 | corpus writes are limited to `.rn` files and editable `.rnd/` projections while Markdown and plain text stay read-only |
| VSC-AUTHOR-PIN-1 | §8 | completed parser-recognized names avoid partial prefixes and defined uses receive explicit pins without losing existing meta-rags |
| VSC-VIEWER-1 | §8 | the searchable definition viewer renders the six required status sections and safe inline/open controls |
| VSC-PANEL-1 | §8 | the definition viewer identifies names owing a meaning and names already used with one |
| VSC-PANEL-2 | §8 | saving a meaning from the viewer writes it and records the change together, never one without the other |
| VSC-VERSION-1 | §8 | changing a meaning keeps every earlier one exactly as written and adds a new, separate entry |
| VSC-VERSIONLENS-1 | §8 | As Composed, Latest, and per-rag Custom lenses select hover and navigation definitions without rewriting source |
| VSC-RND-1 | §8 | `.rnd/` uses immutable public-schema generations, stable member IDs, and no-op identical saves |
| VSC-SURFACE-V4-1 | §8 | v0.5 preserves the v0.4 definition, migration, save retry, split/merge, Reknown Note commands, Notes view, and `.rnd/` context action |
| VSC-SAVE-1 | §8 | manual save commits default on, Auto Save defaults out, and deterministic batches use factual structural summaries |
| VSC-SETTINGS-V4-1 | §7 | the eight v0.4 settings retain pinned types and defaults and v0.5 adds exactly three AI settings |
| VSC-GITGATE-1 | §8 | outside a saved-history folder, Renown shows one message naming the folder with a button that fixes it, and nothing else in the chapter works until then |
