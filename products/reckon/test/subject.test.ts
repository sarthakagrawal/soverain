import { describe, expect, test } from "bun:test";

// {<The oracle is WRIT'S OWN validator, not a copy of the number 72. reckon
// asserts that every subject it can build is one `renderMessage` accepts, so
// if the pin ever moves this suite is what says so — a local `expect(len <=
// 72)` would keep passing against a rule that had changed underneath it.
// ^decision ^writ-is-the-oracle>}
import { renderMessage } from "@soverain/writ-core";

import { slugify } from "../src/format.ts";
import {
  ID_BUDGET,
  SLUG_BUDGET,
  SUBJECT_LIMIT,
  doneSubject,
  openSubject,
  ruleSubject,
  setSubject,
} from "../src/subject.ts";

/** What Writ says about a subject, or `null` when it accepts it. */
function writRefusal(subject: string): string | null {
  try {
    renderMessage({ verb: "track", subject, meta: { reckon: "x" } });
    return null;
  } catch (thrown) {
    return thrown instanceof Error ? thrown.message : String(thrown);
  }
}

const WORST_ID = "x".repeat(ID_BUDGET);
const WORST_COMPLETION = "[-0.9999,0.9999]";

describe("the subject budget", () => {
  test("the budget is derived from the pin, not chosen", () => {
    expect(SUBJECT_LIMIT).toBe(72);
    expect(ID_BUDGET).toBe(45);
    expect(SLUG_BUDGET).toBe(40);
  });

  test("every subject reckon can write, at the worst id, is one Writ accepts", () => {
    const subjects = [
      openSubject(WORST_ID),
      doneSubject(WORST_ID),
      setSubject(WORST_ID, "0", "1"),
      setSubject(WORST_ID, WORST_COMPLETION, WORST_COMPLETION),
      setSubject(WORST_ID, WORST_COMPLETION, WORST_COMPLETION, "a note of some considerable length"),
      ruleSubject(WORST_ID, "alternative"),
    ];
    for (const subject of subjects) expect(writRefusal(subject)).toBeNull();
  });

  test("the id survives whole in every one of them", () => {
    for (const subject of [
      openSubject(WORST_ID),
      doneSubject(WORST_ID),
      setSubject(WORST_ID, WORST_COMPLETION, WORST_COMPLETION),
      ruleSubject(WORST_ID, "alternative"),
    ]) {
      expect(subject).toContain(WORST_ID);
    }
  });

  /**
   * {<The ornament is what gives way, in order: the note, then the two
   * completions, and never the id. ^decision ^drop-the-ornament-keep-the-name>}
   */
  test("a subject that will not fit drops its decoration, not its name", () => {
    expect(setSubject(WORST_ID, "0", "1", "why I moved it")).toBe(`reckon: ${WORST_ID} 0 -> 1`);
    expect(setSubject(WORST_ID, WORST_COMPLETION, WORST_COMPLETION)).toBe(`reckon: ${WORST_ID} set`);
  });

  test("a note spanning lines is folded, never passed through as one", () => {
    const subject = setSubject("sink", "0", "1", "first\nsecond");
    expect(subject).toBe("reckon: sink 0 -> 1 (first second)");
    expect(writRefusal(subject)).toBeNull();
  });

  /**
   * {<Records minted before the budget existed keep their long ids, and their
   * subjects still have to be legal. The id is elided from the middle, and
   * `Writ-Meta` carries it exactly either way. ^invariant ^legacy-ids-still-save>}
   */
  test("a legacy id longer than the budget is elided, from the middle", () => {
    const legacy = "get-eye-appointment-and-photo-sensitive-lens-tint-glasses-and-a-case";
    for (const subject of [
      openSubject(legacy),
      doneSubject(legacy),
      setSubject(legacy, WORST_COMPLETION, WORST_COMPLETION),
      ruleSubject(legacy, "alternative"),
    ]) {
      expect(writRefusal(subject)).toBeNull();
      expect(subject).toContain("…");
      expect(subject).toContain("get-eye");
      expect(subject).toContain("case");
    }
  });

  test("an id inside the budget is never touched", () => {
    expect(openSubject("fix-bathroom-sink")).toBe("reckon: open fix-bathroom-sink");
    expect(doneSubject("fix-bathroom-sink")).toBe("reckon: fix-bathroom-sink done");
    expect(setSubject("fix-bathroom-sink", "0", "1")).toBe("reckon: fix-bathroom-sink 0 -> 1");
    expect(ruleSubject("which-desk", "yes")).toBe("reckon: rule which-desk — yes");
  });
});

describe("the slug the budget produces", () => {
  test("a long title is cut at a word boundary, and the record keeps the title", () => {
    const slug = slugify("get eye appointment and photo-sensitive lens tint glasses");
    expect(slug).toBe("get-eye-appointment-and-photo-sensitive");
    expect(slug.length).toBeLessThanOrEqual(SLUG_BUDGET);
    expect(slug.endsWith("-")).toBe(false);
  });

  test("a short title is left exactly as it slugs", () => {
    expect(slugify("fix bathroom sink")).toBe("fix-bathroom-sink");
  });

  test("one very long word is cut hard rather than thrown away", () => {
    const slug = slugify(`short ${"a".repeat(80)}`);
    expect(slug.length).toBe(SLUG_BUDGET);
    expect(slug.startsWith("short-aaa")).toBe(true);
  });

  test("no title reckon can slug outruns the budget", () => {
    for (const title of [
      "a".repeat(200),
      "many short words ".repeat(20),
      "trailing punctuation !!! ??? ...",
      "  spaced   out   words  ",
    ]) {
      expect(slugify(title).length).toBeLessThanOrEqual(SLUG_BUDGET);
      expect(writRefusal(openSubject(slugify(title)))).toBeNull();
    }
  });
});
