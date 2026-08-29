/**
 * `@soverain/reckon` — the caret: which word in a title is a KIND of work.
 *
 * {<`^` is the fourth and last of reckon's sigils, and the only one that does
 * not lift its word out of the title. `@fri` and `#deck` are facts ABOUT a
 * task and belong in columns; `^buy` is a fact about a WORD IN the task — the
 * verb "buy" is itself the thing being assigned — so lifting it out would
 * destroy the sentence it modifies. The marker is positional, so it stays where
 * it was typed and the renderer colours it in place. ^decision ^caret-stays-in-the-sentence>}
 *
 * {<The caret is kept IN the title rather than stripped and re-highlighted
 * later by searching the title for the word. A word can appear twice in one
 * sentence — "buy the thing people buy twice" — and a renderer that highlights
 * the wrong `buy` is worse than one that highlights none. Keeping the offsets
 * is what makes the highlight provably the marker and not a lookalike.
 * ^decision ^the-marker-is-positional>}
 *
 * {<A caret that does NOT open a word is prose and stays prose: `2^32`, `x^2`,
 * and — the one that would have been a real bug — `@^tom`, which the date
 * grammar already spends `^` on to force the context reading of a word it would
 * otherwise read as tomorrow. A kind marker must be preceded by the start of
 * the line or by whitespace, exactly as `@` must open a word.
 * ^invariant ^the-caret-opens-a-word>}
 */

/**
 * The shape of a kind name: a rag name, and the same shape `#project` takes —
 * hyphen-separated runs, never a leading or trailing hyphen. Written as one
 * expression so `^buy-` marks `buy` and leaves the hyphen in the sentence
 * rather than minting `^buy-`, which renown would refuse at the serializer.
 */
const KIND_NAME = "[A-Za-z][A-Za-z0-9]*(?:-[A-Za-z0-9]+)*";

const MARK = new RegExp(`(^|\\s)\\^(${KIND_NAME})`, "g");

/** A `^kind` marker in a title: the name it says, and exactly where it sits. */
export interface KindMark {
  /** The kind, lowercased — what goes on the rag line and names the document. */
  readonly name: string;
  /** Index of the `^` in the title. */
  readonly start: number;
  /** One past the last character of the marked word. */
  readonly end: number;
}

/** Every `^kind` marker in a title, in the order it was typed. */
export function kindMarks(title: string): readonly KindMark[] {
  const marks: KindMark[] = [];
  const scan = new RegExp(MARK.source, "g");
  for (let found = scan.exec(title); found !== null; found = scan.exec(title)) {
    const lead = found[1] ?? "";
    const name = found[2] ?? "";
    const start = found.index + lead.length;
    marks.push({ name: name.toLowerCase(), start, end: start + 1 + name.length });
  }
  return marks;
}

/**
 * {<The kinds a title names, DEDUPED and lowercased, in the order they were
 * typed. Deduping is what makes "buy a kettlebell, then ^buy a rack" one kind
 * and not two identical rags on the record; lowercasing is what `normalizeTag`
 * already does to `@DC`, and for the same reason — a reckon record carries no
 * `renown/1.1` directive, so `^Buy` is a rag the serializer would write and the
 * reader could not read back. ^invariant ^kinds-are-lowercase-and-a-set>}
 */
export function kindsIn(title: string): readonly string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const mark of kindMarks(title)) {
    if (seen.has(mark.name)) continue;
    seen.add(mark.name);
    out.push(mark.name);
  }
  return out;
}
