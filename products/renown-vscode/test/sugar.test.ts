/**
 * `test/sugar.test.ts` — the write-time typing sugar for `.rn` documents.
 *
 * The decision is a pure function, so these cases drive `sugarEditFor`
 * directly. `src/sugar.ts` imports `vscode` at module scope for its host
 * layer, so the specifier is mocked before the dynamic import — the same
 * guarded-import idiom the R4 suites use.
 */
import { describe, test, expect, mock } from "bun:test";

const registeredTextEditorCommands = new Map<string, (...args: unknown[]) => unknown>();
const hostErrors: string[] = [];
let hostInput: string | undefined = "topic";
let hostInputHook: (() => void) | null = null;
let hostInputOptions: Record<string, unknown> | null = null;
let hostActiveEditor: FakeEditor | undefined;

class Position {
  constructor(readonly line: number, readonly character: number) {}
}

function comparePosition(left: Position, right: Position): number {
  return left.line - right.line || left.character - right.character;
}

class Selection {
  readonly start: Position;
  readonly end: Position;

  constructor(readonly anchor: Position, readonly active: Position) {
    if (comparePosition(anchor, active) <= 0) {
      this.start = anchor;
      this.end = active;
    } else {
      this.start = active;
      this.end = anchor;
    }
  }

  get isEmpty(): boolean {
    return comparePosition(this.start, this.end) === 0;
  }
}

class FakeDocument {
  version = 1;
  readonly languageId = "renown";
  readonly uri = { scheme: "file", toString: () => "file:///corpus/notes.rn" };

  constructor(public text: string) {}

  offsetAt(position: Position): number {
    const lines = this.text.split("\n");
    let offset = 0;
    for (let line = 0; line < position.line; line++) offset += (lines[line] ?? "").length + 1;
    return offset + position.character;
  }

  positionAt(offset: number): Position {
    const lines = this.text.slice(0, offset).split("\n");
    return new Position(lines.length - 1, (lines.at(-1) ?? "").length);
  }

  getText(range?: Selection): string {
    if (range === undefined) return this.text;
    return this.text.slice(this.offsetAt(range.start), this.offsetAt(range.end));
  }
}

class FakeEditor {
  selections: Selection[];
  applyEdits = true;
  editOptions: unknown = null;
  private currentSelection: Selection;

  constructor(readonly document: FakeDocument, selection: Selection) {
    this.currentSelection = selection;
    this.selections = [selection];
  }

  get selection(): Selection {
    return this.currentSelection;
  }

  set selection(value: Selection) {
    this.currentSelection = value;
  }

  async edit(
    callback: (builder: { replace(range: Selection, text: string): void }) => void,
    options: unknown,
  ): Promise<boolean> {
    this.editOptions = options;
    let replacement: { range: Selection; text: string } | null = null;
    callback({ replace: (range, text) => { replacement = { range, text }; } });
    if (!this.applyEdits || replacement === null) return false;
    const change = replacement as { range: Selection; text: string };
    const start = this.document.offsetAt(change.range.start);
    const end = this.document.offsetAt(change.range.end);
    this.document.text = this.document.text.slice(0, start) + change.text + this.document.text.slice(end);
    this.document.version++;
    return true;
  }
}

mock.module("vscode", () => ({
  workspace: { isTrusted: true },
  window: {
    get activeTextEditor() { return hostActiveEditor; },
    showInputBox: async (options: Record<string, unknown>) => {
      hostInputOptions = options;
      hostInputHook?.();
      return hostInput;
    },
    showErrorMessage: async (message: string) => { hostErrors.push(message); return undefined; },
  },
  commands: {
    registerTextEditorCommand: (id: string, handler: (...args: unknown[]) => unknown) => {
      registeredTextEditorCommands.set(id, handler);
      return { dispose() {} };
    },
  },
  Position,
  Range: class {},
  Selection,
}));

const {
  sugarEditFor,
  insideSequence,
  delimiterRanges,
  desugarListLine,
  CREATE_SEQUENCE_FROM_SELECTION,
  createSequenceFromSelection,
  installSugar,
  isEntityCardSource,
  parseSelectionRagInput,
  sequenceEditForSelection,
  wrapDocument,
} = await import("../src/sugar.js");

/** `before` carries a `|` cursor; returns the buffer after the keystroke, cursor re-marked. */
function type(before: string, typed: string): string {
  const at = before.indexOf("|");
  const clean = before.replace("|", "");
  const text = clean.slice(0, at) + typed + clean.slice(at);
  const edit = sugarEditFor(text, at, typed);
  if (edit === null) return text.slice(0, at + 1) + "|" + text.slice(at + 1);
  const out = text.slice(0, edit.start) + edit.newText + text.slice(edit.end);
  return out.slice(0, edit.cursor) + "|" + out.slice(edit.cursor);
}

describe("the three sugar scopes all leave canonical renown in the buffer", () => {
  test("`[` opens an explicit span", () => {
    expect(type("Notes. |", "[")).toBe("Notes. {<|>}");
    expect(type("Line one.\nLine two |", "[")).toBe("Line one.\nLine two {<|>}");
  });

  test("`word^` scopes the rag to that one word", () => {
    expect(type("The buyer| signed", "^")).toBe("The {<buyer ^|>} signed");
    expect(type("Acme|", "^")).toBe("{<Acme ^|>}");
  });

  test("`,^` scopes the rag to the whole line", () => {
    expect(type("Acme signed the renewal,|", "^")).toBe("{<Acme signed the renewal ^|>}");
    expect(type("  Indented line,|", "^")).toBe("  {<Indented line ^|>}");
    expect(type("Trailing space ,|", "^")).toBe("{<Trailing space ^|>}");
    expect(type("First line.\nSecond line,|", "^")).toBe("First line.\n{<Second line ^|>}");
  });

  test("a caret with nothing to scope is left alone", () => {
    expect(type("Notes. |", "^")).toBe("Notes. ^|");
    expect(type(",|", "^")).toBe(",^|");
  });
});

describe("canonical territory is never rewritten", () => {
  test("a caret inside a sequence stays a plain caret", () => {
    expect(type("{<Acme signed. |>}", "^")).toBe("{<Acme signed. ^|>}");
  });

  test("`[` inside a sequence opens a scalar modifier", () => {
    expect(type("{<Acme. ^prop_x,confidence|>}", "[")).toBe("{<Acme. ^prop_x,confidence[|>}");
  });

  test("`]` closes an open modifier rather than the sequence", () => {
    expect(type("{<Acme. ^prop_x,confidence[0.8|>}", "]")).toBe("{<Acme. ^prop_x,confidence[0.8]|>}");
  });

  test("`]` with no open modifier steps over the real close", () => {
    expect(type("{<Acme signed. ^e_acme-corp|>}", "]")).toBe("{<Acme signed. ^e_acme-corp>}|");
  });
});

describe("support surfaces", () => {
  test("insideSequence tracks the open/close pair", () => {
    const text = "before {<in>} after";
    expect(insideSequence(text, 2)).toBe(false);
    expect(insideSequence(text, 10)).toBe(true);
    expect(insideSequence(text, 16)).toBe(false);
  });

  test("delimiterRanges finds every {< and >} run", () => {
    expect(delimiterRanges("{<a>} {<b>}").length).toBe(4);
    expect(delimiterRanges("no sequences here").length).toBe(0);
  });
});

describe("the end-of-line rag list", () => {
  test("punctuation then a semicolon opens a comma-separated rag list", () => {
    expect(desugarListLine("Haven't you seen the movie?; christian, comedy, clever, recursive")?.text)
      .toBe("{<Haven't you seen the movie? ^christian ^comedy ^clever ^recursive>}");
  });

  test("the rags are emitted space-separated, because `^a,^b` parses as one rag", () => {
    const out = desugarListLine("Haven't you seen the movie?;christian,comedy");
    expect(out?.text).toBe("{<Haven't you seen the movie? ^christian ^comedy>}");
    expect(out?.text.includes("^christian,^comedy")).toBe(false);
  });

  test("a multi-word phrase is coined into a rag name and reported", () => {
    const out = desugarListLine("The deal closed.; e_acme-corp, high confidence in the outcome");
    expect(out?.text).toBe("{<The deal closed. ^e_acme-corp ^high-confidence-in-the-outcome>}");
    expect(out?.coined).toEqual(["high-confidence-in-the-outcome"]);
  });

  test("indentation survives and a double semicolon works", () => {
    expect(desugarListLine("  Indented thought;; one, two")?.text).toBe("  {<Indented thought; ^one ^two>}");
  });

  test("a line with no list, or already canonical, is left alone", () => {
    expect(desugarListLine("No list here.")).toBeNull();
    expect(desugarListLine("Plain prose with a ; semicolon but no punctuation before it")).toBeNull();
    expect(desugarListLine("{<Already canonical. ^e_acme-corp>}")).toBeNull();
  });

  test("explicit list names follow the document grammar version", () => {
    expect(desugarListLine("A note.; Sarthak")?.text).toBe("{<A note. ^sarthak>}");
    expect(desugarListLine("A note.; Sarthak", "renown/1.1")?.text).toBe("{<A note. ^Sarthak>}");
  });

  test("whole-document wrapping preserves the 1.1 directive and exact uppercase form", () => {
    const declared = "#!renown/1.1\nA note.; Sarthak\n";
    expect(wrapDocument(declared, "notes.rn")).toEqual({
      text: "#!renown/1.1\n{<A note. ^Sarthak>}\n",
      changed: true,
      coined: [],
    });
    expect(wrapDocument("A note.; Sarthak\n", "notes.rn").text).toBe("{<A note. ^sarthak>}\n");
  });

  test("a declared 1.1 entity card is recognized and never wrapped", () => {
    const card = "#!renown/1.1\n# e_acme-corp\n\nCurrent definition:\n\n{<Acme. ^def-v1(active)>}\n";
    expect(isEntityCardSource(card)).toBe(true);
    expect(wrapDocument(card, "entities/e_acme-corp.rn")).toEqual({
      text: card,
      changed: false,
      coined: [],
    });
  });
});

describe("selected-span sequence authoring", () => {
  test("depth-zero commas separate full rag lexemes and preserve their spelling", () => {
    const input = parseSelectionRagInput(
      "topic, confidence[0,1], likelihood(0,1], evidence{2,1}, tone(wry,subtle), ^source",
      "renown/1.0",
    );
    expect(input.ok).toBe(true);
    if (!input.ok) throw new Error(input.message);
    expect(input.rags.map((rag) => rag.source)).toEqual([
      "topic",
      "confidence[0,1]",
      "likelihood(0,1]",
      "evidence{2,1}",
      "tone(wry,subtle)",
      "source",
    ]);
  });

  test("the document grammar version controls exact rag names", () => {
    expect(parseSelectionRagInput("Sarthak", "renown/1.0").ok).toBe(false);
    expect(parseSelectionRagInput("Sarthak", "renown/1.1").ok).toBe(true);
  });

  test("empty, incomplete, residual-prose, and canonically duplicate items are rejected", () => {
    for (const input of ["", "a,", "a,,b", "a extra", "a[0,1", "^^a"]) {
      expect(parseSelectionRagInput(input, "renown/1.0").ok).toBe(false);
    }
    expect(parseSelectionRagInput("score5, score[5]", "renown/1.0").ok).toBe(false);
    expect(parseSelectionRagInput("tone(wry), tone(wry)", "renown/1.0").ok).toBe(false);
    expect(parseSelectionRagInput("tone(wry), tone(subtle)", "renown/1.0").ok).toBe(true);
  });

  test("one edit wraps an arbitrary multiline span and emits separate direct rags", () => {
    const text = "Before.\nFirst line.\nSecond line.\nAfter.";
    const start = text.indexOf("First");
    const end = text.indexOf("\nAfter");
    const edit = sequenceEditForSelection(
      text,
      start,
      end,
      "topic, confidence[0,1], tone(wry,subtle)",
      "notes.rn",
    );
    expect(edit).toEqual({
      ok: true,
      replacement: "{<First line.\nSecond line. ^topic ^confidence[0,1] ^tone(wry,subtle)>}",
      cursor: start + "{<First line.\nSecond line. ^topic ^confidence[0,1] ^tone(wry,subtle)>}".length,
    });
  });

  test("complete nesting is allowed and selected bytes stay unchanged", () => {
    const text = "Lead {<inner ^old>} tail";
    const start = text.indexOf("{<");
    const end = text.indexOf(" tail");
    const edit = sequenceEditForSelection(text, start, end, "outer", "notes.rn");
    expect(edit.ok).toBe(true);
    if (!edit.ok) throw new Error(edit.message);
    expect(edit.replacement).toBe("{<{<inner ^old>} ^outer>}");
  });

  test("partial syntax and newly activated literal carets are rejected", () => {
    const canonical = "Lead {<inner ^old>} tail";
    const crossing = sequenceEditForSelection(
      canonical,
      canonical.indexOf("inner"),
      canonical.indexOf(" tail") + 2,
      "outer",
      "notes.rn",
    );
    expect(crossing.ok).toBe(false);

    const literal = "A literal ^word outside a sequence.";
    const activated = sequenceEditForSelection(literal, 0, literal.length, "topic", "notes.rn");
    expect(activated.ok).toBe(false);
    if (!activated.ok) expect(activated.message).toContain("activate or reinterpret");
  });

  test("invalid documents and selections inside rag lexemes are rejected", () => {
    expect(sequenceEditForSelection("{<unclosed", 2, 10, "topic", "notes.rn").ok).toBe(false);
    const text = "{<hello ^topic>}";
    const start = text.indexOf("opi");
    expect(sequenceEditForSelection(text, start, start + 2, "new", "notes.rn").ok).toBe(false);
  });
});

function resetSelectionHost(): void {
  registeredTextEditorCommands.clear();
  hostErrors.length = 0;
  hostInput = "topic";
  hostInputHook = null;
  hostInputOptions = null;
  hostActiveEditor = undefined;
}

function selectedEditor(text = "Selected text."): FakeEditor {
  const document = new FakeDocument(text);
  const editor = new FakeEditor(document, new Selection(new Position(0, 0), document.positionAt(text.length)));
  hostActiveEditor = editor;
  return editor;
}

describe("the selected-span Tab host", () => {
  test("installSugar registers one keyboard-only text-editor command", () => {
    resetSelectionHost();
    const context = { subscriptions: [] as unknown[] };
    installSugar(context as never);
    expect([...registeredTextEditorCommands.keys()]).toEqual([CREATE_SEQUENCE_FROM_SELECTION]);
    expect(context.subscriptions).toHaveLength(1);
  });

  test("the input box validates first and applies one undoable edit", async () => {
    resetSelectionHost();
    hostInput = "topic, confidence[0,1]";
    const editor = selectedEditor();
    await createSequenceFromSelection(editor as never);

    expect(editor.document.text).toBe("{<Selected text. ^topic ^confidence[0,1]>}");
    expect(editor.editOptions).toEqual({ undoStopBefore: true, undoStopAfter: true });
    expect(hostInputOptions?.["title"]).toBe("Rags for selected sequence");
    const validate = hostInputOptions?.["validateInput"] as ((value: string) => string | null) | undefined;
    expect(validate?.("topic, topic")).toContain("duplicates");
    expect(validate?.("tone(wry,subtle), confidence[0,1]")).toBeNull();
  });

  test("Escape cancels and stale state aborts without editing", async () => {
    resetSelectionHost();
    hostInput = undefined;
    const cancelled = selectedEditor();
    await createSequenceFromSelection(cancelled as never);
    expect(cancelled.document.text).toBe("Selected text.");
    expect(cancelled.editOptions).toBeNull();

    resetSelectionHost();
    const stale = selectedEditor();
    hostInputHook = () => { stale.document.version++; };
    await createSequenceFromSelection(stale as never);
    expect(stale.document.text).toBe("Selected text.");
    expect(hostErrors.at(-1)).toContain("changed while rags were being entered");
  });

  test("an invalid accepted value or failed edit is visible and non-destructive", async () => {
    resetSelectionHost();
    hostInput = "topic, topic";
    const invalid = selectedEditor();
    await createSequenceFromSelection(invalid as never);
    expect(invalid.document.text).toBe("Selected text.");
    expect(hostErrors.at(-1)).toContain("duplicates");

    resetSelectionHost();
    const failed = selectedEditor();
    failed.applyEdits = false;
    await createSequenceFromSelection(failed as never);
    expect(failed.document.text).toBe("Selected text.");
    expect(hostErrors.at(-1)).toContain("was not applied");
  });
});
