/**
 * The caret: which word in a title is a kind, and — the harder half — which is
 * not.
 */
import { describe, expect, test } from "bun:test";

import { kindMarks, kindsIn } from "../src/kinds.ts";
import { parseInline } from "../src/compose.ts";

const TODAY = "2026-08-29";

describe("^word marks a kind, anywhere in the title", () => {
  test("a caret at the head of the line", () => {
    expect(kindsIn("^buy a kettlebell")).toEqual(["buy"]);
  });

  test("a caret in the middle, and many per task", () => {
    expect(kindsIn("^research and then ^buy a kettlebell")).toEqual(["research", "buy"]);
  });

  test("hyphenated names are one kind", () => {
    expect(kindsIn("^cost-saving on the ^phone-plan")).toEqual(["cost-saving", "phone-plan"]);
  });

  test("a name is lowercased, the way @DC already is", () => {
    expect(kindsIn("^Buy a kettlebell")).toEqual(["buy"]);
  });

  /** {<Twice-typed is one kind, not two rags. ^regression ^kinds-are-lowercase-and-a-set>} */
  test("the same kind twice in one sentence is one kind", () => {
    expect(kindsIn("^buy a rack, then ^buy the plates")).toEqual(["buy"]);
  });

  test("the marker keeps its offsets, caret included", () => {
    expect(kindMarks("sand the ^deck")).toEqual([{ name: "deck", start: 9, end: 14 }]);
  });

  test("a trailing hyphen is punctuation, not part of the name", () => {
    expect(kindMarks("^buy- a thing")).toEqual([{ name: "buy", start: 0, end: 4 }]);
  });
});

describe("a caret that does not open a word is prose", () => {
  /**
   * {<`@^tom` is the date grammar's escape for the context reading of a word it
   * would otherwise read as tomorrow. It predates the kind sigil and must keep
   * working: a kind scanner that matched the caret inside it would mint a kind
   * called `tom` on every task that names a person whose name is also a date.
   * ^regression ^the-caret-opens-a-word>}
   */
  test("@^tom is a context, and never a kind", () => {
    expect(kindsIn("call @^tom about the deck")).toEqual([]);
    expect(parseInline("call @^tom about the deck", TODAY).tags).toEqual(["tom"]);
  });

  test("an exponent is arithmetic", () => {
    expect(kindsIn("work out 2^32 and x^2")).toEqual([]);
  });

  test("a bare caret marks nothing", () => {
    expect(kindsIn("mind the ^ and the ^^")).toEqual([]);
  });

  test("a caret opening a digit is not a rag name", () => {
    expect(kindsIn("^3 of them")).toEqual([]);
  });
});

describe("the caret survives the rest of the line's grammar", () => {
  /**
   * {<`parseInline` lifts `@`, `#` and `!` out of the title and must leave `^`
   * exactly where it found it — the marker is positional, so a title that came
   * back with the caret moved would highlight the wrong word.
   * ^regression ^the-marker-is-positional>}
   */
  test("lifting the other sigils leaves the caret in place", () => {
    const inline = parseInline("^buy a kettlebell @fri !! #wellness @garage", TODAY);
    expect(inline.title).toBe("^buy a kettlebell");
    expect(kindsIn(inline.title)).toEqual(["buy"]);
    expect(inline.due).toBe("2026-09-04");
    expect(inline.project).toBe("wellness");
    expect(inline.tags).toEqual(["garage"]);
  });
});
