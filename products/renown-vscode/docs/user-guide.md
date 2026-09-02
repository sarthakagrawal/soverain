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
markdown files, plain text files, files with the `.rn` extension, TypeScript,
JavaScript, Python, and the writable view of a regular saved-history `.rnd`
document. In code files Renown reads only comments and Python docstrings; the
host language keeps program text, strings, and its own editor tools (claim VSC-REACH-1).

Direct tags, meta-tags, modifiers, escapes, directives, and punctuation have
different syntax highlighting. The roles stay visible when you leave a marked
sentence unfinished or stop the background helper. You can use any VS Code
theme, or select the optional Renown Obsidian or Renown Paper theme.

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

When a native `.rn` file is open and its project folder has no
`renown-registry.json` file, the extension shows exactly one warning: `Renown: no renown-registry.json
found under "<your folder path>". Point renown.corpusRoot at an indexed
corpus.` An ordinary Markdown or code project with no registry stays silent and
starts no Renown background helper (claim VSC-REGISTRY-1).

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

Action rags declared by a registered effects adapter appear purple so you can see which tags can trigger SVRN work.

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

Open VS Code Settings (`Ctrl+,` / `Cmd+,`) and search "renown" to find all
eleven settings (claim VSC-SETTINGS-V4-1).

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
| `renown.inlineDiagnostics.enabled` | on | Shows the most important Renown diagnostic at the end of each affected line without changing Problems or squiggles. |
| `renown.inlineDiagnostics.maxLength` | `120` | Limits each inline diagnostic to 40–240 characters. |
| `renown.multimodal.codesignIdentity` | `-` | Only matters if you use Voice + ASL input. Sets the macOS code-signing identity for that feature's background helper. The default `-` is an ad-hoc signature; if you use Voice + ASL input, set this to a stable Apple Development or Developer ID identity so your camera and microphone permissions survive helper rebuilds. |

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
a `.rnd` document, and only when `renown.authoring.enabled` is on (the default).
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

A name of several words becomes one combined name and is reported as a new rag
whose meaning is owed
(claim VSC-AUTHOR-3). Renown never rewrites a heading, a list line, a
fenced or indented code block, an already-marked sentence, or the small
file that holds one tag's full meaning (claim VSC-AUTHOR-4). Running the
same rewrite over an already-marked file changes nothing
(claim VSC-AUTHOR-5).

**Completed names and source pins.** Renown waits until the parser recognizes a
whole rag tree and you close the token; typing the letters of a longer name
never registers its prefixes. Every user-written direct rag and nested meta-rag
in that completed tree receives exactly one canonical card. A declaration in
`tags` constrains modifiers and dimensions but does not define the rag, so a
used typed rag also receives an entity or proposition card. New cards contain
literal `undefined`; a completed use of a defined rag receives a direct
`def-vN` child without losing its other modifiers or meta-rags. Newly completed
trees are repaired when you explicitly save, so abandoning a buffer creates no
files or commits. For an existing document, use the viewer's
single batch action (claim VSC-AUTHOR-PIN-1).

**The `renown` sidecar.** The lowercase `renown` view stays in the Secondary
Side Bar and follows the latest `.rn` source or editable `.rnd` projection.
Markdown, plain text, view focus, temporary missing-editor events, and an
opened definition card do not replace that source. The quiet path inside the
view names the followed source. Each current rag appears once, in first-use
order; nested meta-rags indent beneath their parent and repeated uses show a
small count. Meanings appear as literal `{<… ^def-vN(active)>}` sequences, and
the searchable corpus archive stays collapsed below them. Missing meanings are
empty red rules, and blocked meanings show their exact reason. There are no
cards, text boxes, or status-section duplicates (claim VSC-VIEWER-1).

Select an empty rule or an active meaning to edit it. Enter records the change,
Shift+Enter adds a line break, and Escape restores the prior meaning. A chosen
historical lens and a frozen identity remain read-only. Drafts stay with the
source and rag when you switch files, and a failed write keeps its draft and
shows the exact failure beside that sequence. The small repair action still
creates literal-`undefined` cards for every missing rag in the followed source
(claim VSC-PANEL-1). Defining a rag with no card creates its registry entry,
`def-v1(active)` card, and lock update in one transaction and one recorded
change; later edits use the append-only revision path (claim VSC-PANEL-2).

"Renown: Show Definition Viewer" and the older "Show Resolution Panel"
command both reveal this same native view. Selecting a rag returns to its first
use in the followed source, never to its canonical card.

**Changing a meaning keeps every earlier one.** Renown never erases an
earlier meaning; a changed meaning becomes a new, separate entry, and the
earlier one stays exactly as it was written (claim VSC-VERSION-1).

**The definition lens.** Open the command palette and select "Renown: Select
Definition Lens". As Composed follows an occurrence's explicit pin (then
labels any legacy inference), Latest selects each rag's active version, and
Custom can choose a version independently for each rag. Hover and definition
navigation use the selected lens without changing source text
(claim VSC-VERSIONLENS-1).

**Reknown documents.** A current `.rnd` note is a small regular
`reknown/document@2` manifest. Its ordered stable sequence UUIDs pin immutable
Git blobs. The current editable heads are ordinary visible files under a
neighboring `<name>.rnd.parts/` folder, and `.renown/sequences.json` maps UUIDs
to those descriptive paths. Opening always shows the pinned blobs. A newer
direct `.rn` save gets a Compare/Apply badge and does not advance any document
until you choose it. Saving rejects unwrapped prose, stray headings, malformed
regions, stale repository/index/head state, and ambiguous split/merge identity
before changing files (claim VSC-RND-1).

Legacy `.rnd/` directories open read-only. Migration shows the mapping first,
preserves member UUIDs, and retains the old package under recoverable migration
storage. Converting a base `.rn` is also explicit and never deletes the source.
The transparent manifest, heads, and Git blobs are not encrypted and do not
enforce reader permissions.

Use the Reknown Notes view or the Create, Open, Compose, Preview, Convert,
Record, Compare, Apply, and Migrate commands. Workspace Trust is required for
every mutation, hook, and validator; an untrusted folder retains read-only
projection, hover, navigation, and inspection. The definition viewer/lens,
pin-migration, save retry, and split/merge definition commands remain available
in trusted workspaces (claim VSC-SURFACE-V4-1).

**Save history.** A manual save collects changed Renown sources for 250 ms,
derives one shared content ID, and queues one deterministic, parser-validated
Writ version per changed `.rn` source. Auto Save is excluded by default, Git
HEAD and unrelated working-tree/index changes are not moved or included, and a
failed validator leaves the file saved with a retry item instead of discarding
work (claim VSC-SAVE-1).

**Renown needs a saved-history folder.** If your project folder is not one,
Renown shows one message naming the folder, with a button that turns it
into one; nothing else in this chapter works until that button is used
(claim VSC-GITGATE-1).

## 9. (Optional) About connected AI features


This chapter is optional. It covers artificial intelligence and does not
use the controlled vocabulary from chapters 1 through 7.

Renown for VS Code has no connected AI feature today. The extension never
calls an external AI model, never sends your text to one, and never uses
machine learning to grade, generate, or judge anything you write. Every
feature in chapters 1 through 7 — completion, the entity card, and the
audit status item — runs entirely from your registry file and your own
text, with no model in the loop (claim VSC-AI-1).

Two seams elsewhere in the Renown program COULD carry a connected AI
feature into this extension later, and neither does today:

- **A tool surface for AI agents.** A separate program surface,
  `renown mcp`, exposes seven tools (`ast`, `check`, `compile`, `query`,
  `definition`, `entities`, `judge`) that an AI agent could call. No code
  in this extension calls that surface today (claim VSC-AI-2). **Not yet
  built:** a connection from this extension to that tool surface.
- **A pluggable similarity provider.** A separate package,
  `@soverain/renown-embed`, defines a provider interface for turning text
  into a comparable numeric form. Today it ships exactly one provider, a
  fixed, non-learning word-count method with no external model call
  (claim VSC-AI-3). **Not yet built:** a learned or hosted provider behind
  that interface, and any surface in this extension for similarity search.

Neither item above has a date. Nothing in this chapter is a promise; both
items are possibilities the program's design leaves room for, nothing more.

## 10. Claims appendix

Every machine-checked claim this guide makes, in the order it appears above.

| ID | Section | Claim |
|---|---|---|
| VSC-REACH-1 | §1 | the extension reaches native prose plus TypeScript, JavaScript, and Python prose regions without claiming program text |
| VSC-INSTALL-1 | §2 | "Extensions: Install from VSIX..." installs the shipped `renown-vscode.vsix` and VS Code lists "Renown" afterward |
| VSC-REGISTRY-1 | §3 | a native `.rn` file with no registry produces one actionable warning while an ordinary Markdown/code workspace stays silent |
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
| VSC-AI-1 | §9 | no code in this extension calls an external AI model, sends text to one, or uses machine learning |
| VSC-AI-2 | §9 | the named MCP tool surface exists in the program and is not called by this extension today |
| VSC-AI-3 | §9 | the named similarity-provider seam exists and today ships only a fixed, non-learning provider |
| VSC-AUTHOR-1 | §8 | finishing a line rewrites it as a marked sentence, tagged or not |
| VSC-AUTHOR-2 | §8 | punctuation, a semicolon, and a comma list attaches every name in the list to the sentence right before the semicolon |
| VSC-AUTHOR-3 | §8 | a several-word name is combined into one rag name and reported with its meaning owed |
| VSC-AUTHOR-4 | §8 | a heading, a list line, a code block, an already-marked sentence, and a tag's own meaning file are never rewritten |
| VSC-AUTHOR-5 | §8 | running the rewrite again over an already-marked file changes nothing |
| VSC-AUTHOR-SCOPE-1 | §8 | corpus writes are limited to `.rn` files and editable `.rnd/` projections while Markdown and plain text stay read-only |
| VSC-AUTHOR-PIN-1 | §8 | every completed direct/meta-rag owes a card despite `tags` declarations, while generated pins avoid obligations and preserve existing children |
| VSC-VIEWER-1 | §8 | the URI-keyed lowercase `renown` Secondary Side Bar view follows its source and renders unique ordered/nested literal sequences plus a collapsed searchable archive |
| VSC-PANEL-1 | §8 | missing meanings are inline red rules, blocked reasons are exact, active meanings are editable, and historical/frozen meanings are read-only |
| VSC-PANEL-2 | §8 | a first inline meaning creates registry, `def-v1(active)` card, lock, and one recorded change atomically; later meanings append versions |
| VSC-VERSION-1 | §8 | changing a meaning keeps every earlier one exactly as written and adds a new, separate entry |
| VSC-VERSIONLENS-1 | §8 | As Composed, Latest, and per-rag Custom lenses select hover and navigation definitions without rewriting source |
| VSC-RND-1 | §8 | regular `.rnd` manifests pin Git blobs for stable sequence UUIDs while visible `.rn` heads update only through CAS/reconciliation |
| VSC-SURFACE-V4-1 | §8 | the extension contributes definition, revision, conversion, migration, save retry, split/merge, Reknown document commands, Notes view, and `.rnd` custom opener |
| VSC-SAVE-1 | §8 | manual Writ save history defaults on, Auto Save defaults out, Git HEAD stays fixed, and deterministic batches use factual structural summaries |
| VSC-SETTINGS-V4-1 | §7 | the manifest contributes all ten settings with pinned types and defaults |
| VSC-GITGATE-1 | §8 | outside a saved-history folder, Renown shows one message naming the folder with a button that fixes it, and nothing else in the chapter works until then |
