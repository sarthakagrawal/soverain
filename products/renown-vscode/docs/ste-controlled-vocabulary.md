# Renown for VS Code — controlled vocabulary

This document is the word list for `products/renown-vscode/docs/user-guide.md`
(chapters 1 through 7). It follows the ASD-STE100 method (Simplified Technical
English): one approved word per meaning, one meaning per word, plain verbs,
short sentences. `products/renown-vscode/docs/_tools/ste-lint.mjs` parses the
three tables and the word list below directly out of THIS file at run time --
there is no duplicated array to fall out of sync. Edit the lists here and the
next lint run picks them up automatically.

## 1. Technical Names (the product's own nouns)

A Technical Name refers to one specific thing in Renown for VS Code and to
nothing else. Use the exact form shown; do not invent a synonym for it.

| Technical Name | Refers to |
|---|---|
| Renown | the product name |
| the extension | Renown for VS Code, installed in the editor |
| project folder | the folder VS Code has open (a VS Code "workspace folder") |
| tag file | a file whose words the extension can tag and check |
| registry file | `renown-registry.json`, the file that lists the tags a project folder allows |
| tag | a short label attached to a marked sentence, e.g. `^e_acme-corp` |
| marked sentence | text that opens with `{<` and closes with `>}`, the only place a tag works |
| tag name | the name after the caret; starts with `e_` for a thing or `prop_` for a claim |
| definition | the current, approved meaning text for one tag |
| entity card | the small window that shows a tag's definition |
| audit status item | the item in the bottom status bar that shows a percent |
| corpus root setting | the `renown.corpusRoot` setting |
| receipts setting | the `renown.receipts.enabled` setting |
| server path setting | the `renown.serverPath` setting |
| completion list | the drop-down list VS Code shows while you type a tag |
| output channel | the "Renown" panel in the VS Code Output view |
| command palette | VS Code's own command search box (`Ctrl+Shift+P` / `Cmd+Shift+P`) |
| extensions view | VS Code's own panel for installed extensions |
| shortcut | a keystroke that makes the extension write the marked-sentence characters for you |
| VSIX file | the single installable file for the extension (`renown-vscode.vsix`) |

## 2. Technical Verbs (approved actions; use only these for procedure steps)

| Technical Verb | Meaning |
|---|---|
| open | make a window, view, or file visible on screen |
| select | click once on an item to choose it |
| type | enter characters with the keyboard |
| enter | press the Enter/Return key |
| save | write a file's current content to disk |
| set | give a setting a new value |
| enable | turn a setting on (true) |
| disable | turn a setting off (false) |
| install | add the extension to VS Code |
| restart | stop then start the extension's background helper |
| check | look at a value to confirm what it is |
| point | set a path-shaped setting to a specific folder or file |
| accept | select one item from a completion list |
| create | make a new file or folder that did not exist before |
| copy | put the same text into another place |
| reload | make VS Code start the extension again |
| ignore | read something and do nothing with it |
| reject | refuse a file because its content is not valid |
| close | end a marked sentence with `>}` |
| match | be the same as an entry in the registry file |
| hold | contain |
| fail | not work |
| wrap | put the marked-sentence characters around some text |
| step | move the cursor past something without changing it |

## 3. General Vocabulary (approved everyday words for prose)

Renown, VS Code, extension, project, folder, file, text, word, words, tag,
tags, definition, editor, window, panel, view, list, item, items, setting,
settings, value, name, names, percent, status, bar, message, warning, error,
step, steps, command, commands, cursor, line, click, type, enter, open,
close, save, set, use, uses, used, show, shows, shown, run, runs, start,
starts, stop, stops, need, needs, want, wants, find, finds, found, read,
reads, write, writes, written, new, old, current, first, next, last, one,
two, three, four, five, six, seven, empty, missing, present, absent, blank,
default, exact, correct, wrong, valid, ready, yes, no, and, or, not, if,
then, when, this, that, these, those, your, its, the, a, an, is, are, was,
were, does, do, did, can, must, will, before, after, until, from, to, in,
on, at, with, without, for, of, about, above, below, inside, outside, only,
also, each, every, any, some, none, all, always, never, still, so, because,
path, install, installed, disable, enable, restart, restarting,
percent, rate, receipt, receipts, unavailable, available, registry, drop,
down, drop-down, top, bottom, left, right, side, screen, box, search,
palette, output, channel, entity, card, tooltip, hover, mouse, keyboard,
key, keys, double-click, be, but, by, could, exist, follow, has, have,
into, it, may, menu, now, other, per, place, plain, program, second, see,
seem, short, state, third, time, trace, under, wait, what, where,
whether, which, while, why, windows, macos, linux, computer, technical,
contact, problem, guess, give, live, plan, order, object, entry, count,
finding, report, version, frozen, meaning, phrase, character, label,
hand, back, again, against, anywhere, ask, beside, cannot, change,
common, different, exactly, example, full, help, helper, instead,
match, name, raw, receive, record, refresh, require, select, stay,
thing, type, waiting, yet, help, contact, follow, activate, add, cover,
apply, force, fresh, force, plain-text, project, ctrl, cmd, shift,
n, tag, tags, allow, appear, background, caret, cause, chapter,
compute, content, fall, language, let, markdown, picker, plain-text,
raw-use, saw, tagged, you, server.

Prose outside procedure steps may also use ordinary connective words not
listed above (articles, prepositions, conjunctions) -- the lint script's
allowlist check is a proxy metric, not a full ASD-STE100 dictionary; see
`_work/step_3_vocabulary.json` for the scope note.

## 4. Jargon Substitution Table (banned concept to plain phrasing)

| Banned concept | Plain phrasing used instead in chapters 1-7 |
|---|---|
| git | (not needed -- chapters 1-7 never reference how a file's history is tracked) |
| version control | (not needed -- same reason) |
| commit | "save" |
| repository | "project folder" |
| composition | (not needed -- the query and combination features are CLI-only, out of scope for chapters 1-7) |
| recursion | (not needed -- no recursive concept is user-visible in the extension) |
| structural linguistics | (not needed -- no linguistic theory is user-visible in the extension) |
| machine learning | reserved for chapter 8 only |
| artificial intelligence / AI | reserved for chapter 8 only |
| LLM | reserved for chapter 8 only |
| model | reserved for chapter 8 only |
| embedding | reserved for chapter 8 only |

Chapters 1 through 7 describe only what a reader sees and does inside VS
Code: install, point at a project folder, create a registry file, type
tags, accept completions, read the entity card, read the audit status item,
and set the three settings. None of those actions requires git, version
control, composition, recursion, structural linguistics, or any of the five
AI-related terms, so the substitution table above mostly resolves to "not
needed" rather than a replacement word -- the safest form of avoidance is
never raising the concept at all.

## 5. STE Issue 8 mechanical rules (enforced by `_tools/ste-lint.mjs`)

1. Active voice only (no "is/was/were/been + past participle" construction
   outside quoted literal strings).
2. One instruction per sentence in a numbered procedure step.
3. Procedural sentences: 20 words or fewer.
4. Procedures: 6 steps or fewer.
5. No gerund-as-noun (a word ending "-ing" used as a sentence subject, e.g.
   "Installing the extension is easy" -- rewrite as "Install the extension.").
