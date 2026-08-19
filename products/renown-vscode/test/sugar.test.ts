/**
 * `test/sugar.test.ts` — the write-time typing sugar for `.rn` documents.
 *
 * The decision is a pure function, so these cases drive `sugarEditFor`
 * directly. `src/sugar.ts` imports `vscode` at module scope for its host
 * layer, so the specifier is mocked before the dynamic import — the same
 * guarded-import idiom the R4 suites use.
 */
import { describe, test, expect, mock } from "bun:test";

mock.module("vscode", () => ({
  workspace: {},
  window: {},
  Range: class {},
  Selection: class {},
}));

const {
  sugarEditFor,
  insideSequence,
  delimiterRanges,
  desugarListLine,
  isEntityCardSource,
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
