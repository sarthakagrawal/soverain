/**
 * `@soverain/reckon` — what a version is CALLED, and the budget that follows
 * from it.
 *
 * {<Writ pins a commit subject at 72 characters (§2 pin 2, `parseMessage ∘
 * renderMessage = identity`), and reckon is a strict consumer of that pin: it
 * does not argue with the number, it BUDGETS against it. Every subject reckon
 * can write is built here, so the longest one is a fact this module can
 * compute rather than a thing someone remembers — and the id budget is
 * derived from that fact instead of guessed. Before this, `reckon: open <id>`
 * with a 60-character slug came to 73 characters, Writ refused the version,
 * and the record was written anyway: a task on disk with no history behind it,
 * which is the one outcome reckon exists to prevent. ^decision ^budget-not-guess>}
 */

/** Writ §2 pin 2. Reckon does not own this number — it fits inside it. */
export const SUBJECT_LIMIT = 72;

/**
 * The widest frame any template puts around an id. `rule` is the worst:
 * `reckon: rule ` + the id + ` — ` + the longest verdict word.
 */
const WIDEST_FRAME = [..."reckon: rule  — alternative"].length;

/** The longest id every subject template can carry and still fit the pin. */
export const ID_BUDGET = SUBJECT_LIMIT - WIDEST_FRAME;

/**
 * {<A slug is capped SHORTER than an id, because `uniqueId` may still have to
 * append `-2` — or `-1000` — to it, and a uniqueness suffix that pushed the id
 * past the budget would put the second task named `fix the sink` back exactly
 * where the first one started. Five characters is room for a four-digit
 * collision, which is more collisions than one title will ever have.
 * ^invariant ^slug-leaves-room-for-the-suffix>}
 */
export const SLUG_BUDGET = ID_BUDGET - 5;

const width = (text: string): number => [...text].length;

/** An id too long for `room`, shortened from the MIDDLE so both ends survive. */
function elide(id: string, room: number): string {
  if (width(id) <= room) return id;
  if (room <= 1) return "…";
  const chars = [...id];
  const head = Math.ceil((room - 1) / 2);
  const tail = room - 1 - head;
  return `${chars.slice(0, head).join("")}…${tail === 0 ? "" : chars.slice(-tail).join("")}`;
}

/**
 * {<When a subject will not fit, the DECORATION goes and the identity stays.
 * `reckon: <id> [0,0.5) -> 1 (note)` gives up the note, then the completions,
 * and only ever becomes `reckon: <id> set` — never `reckon: <clipped id>
 * [0,0.5) -> 1`, because the id is the one part of a subject anybody reads it
 * for. What was dropped is not lost: the record holds the claim and `reckon
 * log` reads it back off the versions. Only a legacy id — one minted before
 * the budget existed, longer than even the plain form allows — is elided, from
 * the middle so both ends survive, and `Writ-Meta` still carries it exactly.
 * ^decision ^drop-the-ornament-keep-the-name>}
 */
function fit(id: string, forms: readonly ((shown: string) => string)[]): string {
  const plainest = forms.at(-1) ?? ((shown: string): string => shown);
  for (const form of forms) {
    const text = form(id);
    if (width(text) <= SUBJECT_LIMIT) return text;
  }
  const bare = plainest(id);
  return plainest(elide(id, width(id) - (width(bare) - SUBJECT_LIMIT)));
}

/** A subject is one line: whatever a human typed into a note becomes one too. */
function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

export function openSubject(id: string): string {
  return fit(id, [(shown) => `reckon: open ${shown}`]);
}

/**
 * {<A deletion is a VERSION, not an erasure. `reckon: drop <id>` removes the
 * file and commits the removal, so the record's whole life — opened, worked,
 * dropped — stays readable in `git log` and `reckon as-of` still reconstructs
 * the list as it stood. A to-do tool that could make a task never have existed
 * would be a tool whose history you cannot trust. ^invariant ^drop-is-a-version>}
 */
export function dropSubject(id: string): string {
  return fit(id, [(shown) => `reckon: drop ${shown}`]);
}

export function editSubject(id: string, what: readonly string[] = []): string {
  const said = oneLine(what.join(", "));
  return fit(id, [
    ...(said === "" ? [] : [(shown: string): string => `reckon: ${shown} edit — ${said}`]),
    (shown) => `reckon: ${shown} edit`,
  ]);
}

export function doneSubject(id: string): string {
  return fit(id, [(shown) => `reckon: ${shown} done`]);
}

export function setSubject(id: string, from: string, to: string, note = ""): string {
  const said = oneLine(note);
  return fit(id, [
    ...(said === "" ? [] : [(shown: string): string => `reckon: ${shown} ${from} -> ${to} (${said})`]),
    (shown) => `reckon: ${shown} ${from} -> ${to}`,
    (shown) => `reckon: ${shown} set`,
  ]);
}

/**
 * {<An assignment's subject names the FACET as well as the name — `reckon:
 * assign kind/buy` — because `buy` the kind and `buy` the project are two
 * assignable things that may both exist, and a history line that could not tell
 * them apart would be a history of the wrong document. The widest frame this
 * adds is `reckon: assign context/` at 23 characters, which is inside
 * `WIDEST_FRAME` above, so `ID_BUDGET` does not move — checked rather than
 * assumed, because a budget that quietly stopped holding is exactly what
 * `^budget-not-guess` exists to prevent. ^decision ^an-assignment-names-its-facet>}
 */
export function assignSubject(facet: string, id: string): string {
  return fit(id, [(shown) => `reckon: assign ${facet}/${shown}`]);
}

/**
 * A saved list's subject names how many tasks it holds, because that is the
 * fact that changes if the same name is ever saved over — the count is what a
 * human scanning `git log` would want to know without opening the file.
 */
export function saveListSubject(name: string, count: number): string {
  return fit(name, [
    (shown) => `reckon: save list ${shown} (${String(count)} tasks)`,
    (shown) => `reckon: save list ${shown}`,
  ]);
}

export function ruleSubject(id: string, verdict: string): string {
  return fit(id, [
    (shown) => `reckon: rule ${shown} — ${oneLine(verdict)}`,
    (shown) => `reckon: rule ${shown}`,
  ]);
}
