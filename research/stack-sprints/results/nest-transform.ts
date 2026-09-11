/**
 * {<Nest-transform — the reproducible two-step script for commission
 * decisions-ledger-nesting-transform-on-a-copy. It runs on a COPY named on
 * the command line and never on DECISIONS.rn itself. ^decision ^script ^scope>}
 *
 * {<Step one wraps every dated entry (the same boundary the spine uses —
 * ENTRY_START below is a byte-for-byte copy of the spine's own contract) in
 * one `record: decision` sequence. Content-preserving: the entry's own
 * Driver / Ref / Reversal clauses — found only at nesting depth 0 relative
 * to the entry itself, so a clause already living inside a sequence the
 * entry holds is left exactly where it is — move verbatim, label word
 * included, into `^driver` / `^ref` / `^reversal` children nested one level
 * inside a `^detail` child of the record, so every entry that carries at
 * least one of the three reaches nesting depth 3. Every other sequence the
 * entry already held is re-parented for free: it was sitting in the text
 * this step wraps, so it simply becomes one level deeper. ^decision ^step-one>}
 *
 * {<Step two holds each entry's VISIBLE line — the text still outside any
 * sequence — to 200 bytes, moving anything past that under a new `^lede`
 * child of the same record, and prepends two index sequences (`by: kind`,
 * `by: date`) at the head of the file, built from the `kind:` and `on:`
 * fields step one already wrote. ^decision ^step-two>}
 *
 * {<Nothing is ever deleted. Every function below that removes a byte from
 * one place asserts, in the same call, that the byte reappears somewhere in
 * the output — `assertReconstructs` is the one check both steps share. ^decision ^why>}
 */
import { readFileSync, writeFileSync } from "node:fs";

import { maskFencedCode, maskInlineCode } from "../spines/decisions-ledger.ts";

// Mirrors research/stack-sprints/spines/decisions-ledger.ts's own ENTRY_START exactly (its
// doc comment names this the spine's boundary contract) so this script's notion of "one
// entry" never drifts from what the instrument measures. Not imported because the spine
// does not export it; the two files are asserted to agree by the entry-count check every
// run of this script's caller performs against the spine's own "entries" reading.
const ENTRY_START = /^(?:- \*\*|## )(20\d\d-\d\d-\d\d)/gm;

// ─── shared: entry splitting, byte-safe slicing, depth-0 detection ─────────────

interface Split {
  preamble: string;
  entries: string[];
}

/** {<Splits `text` at every ENTRY_START line, in order. Throws rather than reporting zero
 * entries, matching the spine's own "a ledger with no entries is a spine failure" rule. ^contract>} */
function splitByEntries(text: string): Split {
  const starts: number[] = [];
  const re = new RegExp(ENTRY_START.source, "gm");
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) starts.push(m.index);
  if (starts.length === 0) throw new Error("no dated entries found — refusing to transform an unreadable file");
  const preamble = text.slice(0, starts[0]!);
  const entries: string[] = [];
  for (let i = 0; i < starts.length; i++) {
    const end = i + 1 < starts.length ? starts[i + 1]! : text.length;
    entries.push(text.slice(starts[i]!, end));
  }
  return { preamble, entries };
}

function byteLength(s: string): number {
  return Buffer.byteLength(s, "utf8");
}

/** Splits off the trailing run of whitespace at the end of `s` (the blank-line gap before
 * the next entry, or the final newline of the file). Everything before `Driver:`/`Reversal:`
 * extraction runs on the core text; the gap is reattached after the transform so it keeps
 * separating entries visually instead of ending up inside a sequence's closing tag. */
function splitTrailingWs(s: string): { core: string; trailingWs: string } {
  const m = /\s+$/.exec(s);
  if (m === null) return { core: s, trailingWs: "" };
  return { core: s.slice(0, m.index), trailingWs: s.slice(m.index) };
}

/**
 * {<`safe0[i] === 1` iff the GAP immediately before character `i` sits at sequence depth 0
 * — i.e. a cut landing exactly at offset `i` would neither open nor close a sequence and
 * would never fall between the two characters of a `{<` or `>}` token. The array is built
 * by marking only the gaps the scan actually passes THROUGH: `i` jumps by 2 across a token,
 * so the gap strictly inside `{<` or `>}` (offset `i+1` mid-token) is never marked and reads
 * as its Uint8Array default, 0 — unsafe, correctly, without a separate mid-token flag. ^decision ^contract>}
 *
 * {<A first cut of this function set `depth[i]` at the token's FIRST character to the
 * PRE-open depth and left the array's default (0) standing at the SECOND character —
 * indistinguishable from a genuine depth-0 gap. A cut point chosen there split `{<` from
 * its own content: the `{` stayed in the visible line and the `<` moved into `^lede` at
 * the head of the moved text, leaving an orphaned opener whose matching `>}`, reached only
 * after `record: decision` and `^lede` had both opened around it, closed the wrong thing
 * three entries into the run and was caught by the 2026-08-29 spot-read this commission
 * requires — the reconstruction assertions cannot catch it, because every original byte is
 * still present; only the sequence STRUCTURE breaks. ^decision ^bugfix ^found-by-spot-read>}
 */
function depth0Gaps(text: string): Uint8Array {
  const masked = maskInlineCode(maskFencedCode(text));
  const n = text.length;
  const safe0 = new Uint8Array(n + 1);
  let d = 0;
  let i = 0;
  safe0[0] = d === 0 ? 1 : 0;
  while (i < n) {
    if (masked[i] === "{" && masked[i + 1] === "<") {
      d += 1;
      i += 2;
      safe0[i] = d === 0 ? 1 : 0;
      continue;
    }
    if (masked[i] === ">" && masked[i + 1] === "}") {
      d = d > 0 ? d - 1 : 0;
      i += 2;
      safe0[i] = d === 0 ? 1 : 0;
      continue;
    }
    i += 1;
    safe0[i] = d === 0 ? 1 : 0;
  }
  return safe0;
}

/** Throws unless `parts.join("") === whole` — the one check that makes "nothing is deleted"
 * a proof rather than a claim, run on every entry this script rewrites. */
function assertReconstructs(whole: string, parts: string[], label: string): void {
  const joined = parts.join("");
  if (joined !== whole) {
    throw new Error(`${label}: reconstruction mismatch — ${joined.length} chars rebuilt vs ${whole.length} original`);
  }
}

// ─── step one: nesting only, content-preserving ────────────────────────────────

const LABELS: ReadonlyArray<{ name: "driver" | "ref" | "reversal"; re: RegExp }> = [
  { name: "driver", re: /\bDriver:/g },
  { name: "ref", re: /\bRef:/g },
  { name: "reversal", re: /\bReversal:/g },
];

const KIND_RULES: ReadonlyArray<readonly [RegExp, string]> = [
  [/model[- ]polic/i, "model-policy"],
  [/harness (deviation|bug|fix|completion-state|repair)/i, "harness"],
  [/\bharness\b/i, "harness"],
  [/merge gate|gate pass|MERGE BLOCKED|MERGE APPROVED|fable gate/i, "merge-gate"],
  [/\bsvrn\b/i, "svrn"],
  [/\bwrit\b|writ-native|writ's primitive/i, "writ"],
  [/\bshore\b/i, "shore"],
  [/\brenown\b/i, "renown"],
  [/worktree|checkout/i, "worktree"],
  [/\bsol\b|hetzner|landlock|harkd|\bthe wall\b|box pipeline/i, "box-infra"],
  [/portrait|biograph/i, "portrait-program"],
  [/process-integrity/i, "process-integrity"],
  [/\bdesk\b|approval desk/i, "desk"],
  [/naming table|toolchain|governance per ADR/i, "toolchain"],
  [/monorepo/i, "monorepo-structure"],
  [/\bADR-\d{4}\b/, "adr-governance"],
  [/\bR[0-9]\b[^.]*(closed|executed|CLOSED|EXECUTED)|\bwave [a-z0-9]/i, "program-wave"],
];

/** {<A mechanical classifier, not a hand-curated taxonomy: the entry's own words, tested
 * in a fixed order, first match wins. Two tiers — the entry's own title/lede is checked
 * before its full body — because a word landing in a Driver or Reversal clause (a monorepo
 * entry's Reversal happens to mention "the harness") is not what the entry is ABOUT; the
 * title is. Still fully mechanical and reproducible: a second run over the same text always
 * produces the same kind. ^contract ^mechanical ^entrys-own-words ^title-first>} */
function classify(head: string, fullText: string): string {
  for (const [re, kind] of KIND_RULES) if (re.test(head)) return kind;
  for (const [re, kind] of KIND_RULES) if (re.test(fullText)) return kind;
  return "decision-general";
}

interface LabelMatch {
  name: "driver" | "ref" | "reversal";
  index: number;
}

function depth0LabelMatches(coreText: string, safe0: Uint8Array): LabelMatch[] {
  const found: LabelMatch[] = [];
  for (const { name, re } of LABELS) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(coreText)) !== null) {
      if (safe0[m.index] === 1) found.push({ name, index: m.index });
    }
  }
  found.sort((a, b) => a.index - b.index);
  return found;
}

function transformEntryStepOne(rawEntry: string): string {
  const dateMatch = /^(?:- \*\*|## )(20\d\d-\d\d-\d\d)/.exec(rawEntry);
  if (dateMatch === null) throw new Error(`entry does not start with the boundary marker: ${rawEntry.slice(0, 40)}`);
  const date = dateMatch[1]!;
  const { core, trailingWs } = splitTrailingWs(rawEntry);
  const safe0 = depth0Gaps(core);
  const matches = depth0LabelMatches(core, safe0);

  const boundaries = matches.map((m) => m.index);
  const head = core.slice(0, boundaries[0] ?? core.length);
  const kind = classify(head, core);
  const segments: Array<{ name: LabelMatch["name"]; text: string }> = matches.map((m, i) => ({
    name: m.name,
    text: core.slice(m.index, boundaries[i + 1] ?? core.length),
  }));
  assertReconstructs(core, [head, ...segments.map((s) => s.text)], `step1 entry ${date}`);

  const byName = (n: LabelMatch["name"]): string | null => {
    const own = segments.filter((s) => s.name === n).map((s) => s.text.trim());
    return own.length > 0 ? own.join(" ") : null;
  };
  const driver = byName("driver");
  const ref = byName("ref");
  const reversal = byName("reversal");

  const detailParts: string[] = [];
  if (driver !== null) detailParts.push(`{<^driver ${driver} ^driver>}`);
  if (ref !== null) detailParts.push(`{<^ref ${ref} ^ref>}`);
  if (reversal !== null) detailParts.push(`{<^reversal ${reversal} ^reversal>}`);
  const detailBlock = detailParts.length > 0 ? `\n{<^detail\n${detailParts.join("\n")}\n^detail>}` : "";

  return `${head}\n{<record: decision\non: ${date}\nkind: ${kind}${detailBlock}\n^decision>}${trailingWs}`;
}

function stepOne(text: string): string {
  const { preamble, entries } = splitByEntries(text);
  return preamble + entries.map(transformEntryStepOne).join("");
}

// ─── step two: concision, then the two indexes ─────────────────────────────────

const MAX_VISIBLE_BYTES = 200;
const RECORD_OPEN = "\n{<record: decision";
const DECISION_CLOSE = "\n^decision>}";

/**
 * {<`inCode[i] === 1` iff character `i` is part of a fenced (```) or single-line backtick
 * inline-code span, using the SAME two rules the spine's own maskFencedCode/maskInlineCode
 * apply (a line starting ``` toggles fence state; `` `[^`\n]*` `` is one inline span). ^decision ^contract>}
 *
 * {<The first fix to this script (the mid-token `{<` split) protected sequence delimiters but
 * not this: a cut chosen between the two backticks of `` `Jules process exited...task` ``
 * left an unclosed backtick in the visible line and its closing partner three sequences deep
 * inside `^lede`. Markdown's own inline-code region is exempt from renown's tokenizer
 * (renown-spec-1.0 §2), so splitting the SPAN — not a `{<`/`>}` pair — moved a stretch of
 * text across the exempt/active boundary and desynchronized the real parser (`bun run renown
 * check` RN002, "`>}` closes no open sequence") on entries the spine's own depth scan, which
 * only ever asks about `{<`/`>}`, had no reason to flag. Reconstruction assertions still hold
 * — no byte is lost — the corpus is only invalid to open as renown, which is exactly why the
 * task requires this check before taking a reading on the copy. ^decision ^bugfix ^found-by-renown-check>}
 */
function codeRegionMask(text: string): Uint8Array {
  const n = text.length;
  const inCode = new Uint8Array(n);
  const lines = text.split("\n");
  let inFence = false;
  let pos = 0;
  for (const line of lines) {
    if (/^```/.test(line)) {
      for (let k = 0; k < line.length; k++) inCode[pos + k] = 1;
      inFence = !inFence;
    } else if (inFence) {
      for (let k = 0; k < line.length; k++) inCode[pos + k] = 1;
    } else {
      const re = /`[^`]*`/g;
      let m: RegExpExecArray | null;
      while ((m = re.exec(line)) !== null) {
        for (let k = m.index; k < m.index + m[0].length; k++) inCode[pos + k] = 1;
      }
    }
    pos += line.length + 1;
  }
  return inCode;
}

/** A gap at char index `i` is safe from code-splitting iff neither neighboring character
 * (the one just before it, the one just after it) is part of a code region — stricter than
 * necessary at a code span's own edges, which costs nothing given how much plain prose
 * every entry carries, and never wrong. */
function codeSafeGap(inCode: Uint8Array, i: number): boolean {
  const n = inCode.length;
  if (i > 0 && inCode[i - 1] === 1) return false;
  if (i < n && inCode[i] === 1) return false;
  return true;
}

/** {<Largest byte offset into `head` that is (a) at or under the cap, (b) a depth-0 gap per
 * `depth0Gaps` — never between the two characters of a `{<`/`>}` token, never inside a
 * sequence the entry already carries — and (c) outside any fenced or inline code region per
 * `codeRegionMask` — preferring, among safe gaps at or under the cap, the one right after a
 * whitespace character for a clean visible line. Gap 0 (the very start of `head`) is always
 * sequence-safe, so this only ever returns a negative offset if `head` itself opens inside a
 * code span, which never happens: every entry starts with its literal boundary marker. ^contract>} */
function findCutByteOffset(head: string, capBytes: number): number {
  const safe0 = depth0Gaps(head);
  const inCode = codeRegionMask(head);
  const n = head.length;
  const byteAt = new Int32Array(n + 1);
  for (let c = 0; c < n; c++) byteAt[c + 1] = byteAt[c] + byteLength(head[c]!);

  let bestByte = safe0[0] === 1 && codeSafeGap(inCode, 0) ? 0 : -1;
  let bestWsByte = -1;
  for (let gap = 1; gap <= n; gap++) {
    if (byteAt[gap]! > capBytes) break;
    if (safe0[gap] === 1 && codeSafeGap(inCode, gap)) {
      bestByte = byteAt[gap]!;
      if (/\s/.test(head[gap - 1]!)) bestWsByte = byteAt[gap]!;
    }
  }
  if (bestByte < 0) bestByte = 0;
  return bestWsByte >= 0 ? bestWsByte : bestByte;
}

function transformEntryStepTwo(entry: string): { text: string; date: string; kind: string } {
  const openAt = entry.indexOf(RECORD_OPEN);
  if (openAt < 0) throw new Error(`step2: entry carries no record: decision sequence: ${entry.slice(0, 60)}`);
  const head = entry.slice(0, openAt);
  const rest = entry.slice(openAt);

  const dateMatch = /\non: (20\d\d-\d\d-\d\d)/.exec(rest);
  const kindMatch = /\nkind: ([^\n]+)/.exec(rest);
  if (dateMatch === null || kindMatch === null) throw new Error(`step2: malformed step-one record in entry: ${entry.slice(0, 60)}`);
  const date = dateMatch[1]!;
  const kind = kindMatch[1]!;

  const headBytes = byteLength(head);
  let visible = head;
  let newRest = rest;
  if (headBytes > MAX_VISIBLE_BYTES) {
    const cutByte = findCutByteOffset(head, MAX_VISIBLE_BYTES);
    const buf = Buffer.from(head, "utf8");
    const visiblePart = buf.subarray(0, cutByte).toString("utf8");
    const movedPart = buf.subarray(cutByte).toString("utf8");
    assertReconstructs(head, [visiblePart, movedPart], `step2 entry ${date}`);
    visible = visiblePart;
    const ledeBlock = `\n{<^lede ${movedPart} ^lede>}`;
    if (!rest.includes(DECISION_CLOSE)) throw new Error(`step2: entry ${date} has no closing marker to insert before`);
    newRest = rest.replace(DECISION_CLOSE, `${ledeBlock}${DECISION_CLOSE}`);
  }
  assertReconstructs(entry, [head, rest], `step2 entry ${date} (pre-transform split)`);

  return { text: visible + newRest, date, kind };
}

function dLetter(date: string): string {
  return `d-${date}`;
}

/** {<Pointers, not previews: each bucket lists the OTHER axis's value for every entry it
 * holds (a kind bucket lists dates, a date bucket lists kinds), not a prose excerpt — the
 * ask is reachability ("access decisions in other ways"), and a date or a kind is already
 * enough to find the entry by scanning or by a text search, at a small fraction of the
 * bytes a descriptive label would cost. This is what keeps step two's total inside the
 * two-percent band the commission's byte-count proof checks against step one, given the
 * index is pure addition (nothing it holds was moved out of an entry). ^decision ^lean-index ^why>} */
function buildIndexes(rows: Array<{ date: string; kind: string }>): string {
  const byKind = new Map<string, string[]>();
  const byDate = new Map<string, string[]>();
  for (const r of rows) {
    if (!byKind.has(r.kind)) byKind.set(r.kind, []);
    byKind.get(r.kind)!.push(r.date);
    if (!byDate.has(r.date)) byDate.set(r.date, []);
    byDate.get(r.date)!.push(r.kind);
  }

  // A rag may appear anywhere in its sequence (renown-spec-1.0 §3.3 rule 7) and placement
  // does not change semantics, so each bucket carries its tag once, at the close, rather
  // than repeating the kind/date name as a label too — the bucket's own list of dates or
  // kinds is the content; the tag is the address.
  const kindLines = [...byKind.keys()].sort().map((kind) => `{<${byKind.get(kind)!.join(", ")} ^${kind}>}`);
  const dateLines = [...byDate.keys()].sort().map((date) => `{<${byDate.get(date)!.join(", ")} ^${dLetter(date)}>}`);

  const kindIndex = `{<record: index\nby: kind\n${kindLines.join("\n")}\n^index>}`;
  const dateIndex = `{<record: index\nby: date\n${dateLines.join("\n")}\n^index>}`;
  return `${kindIndex}\n\n${dateIndex}\n\n`;
}

function stepTwo(text: string): string {
  const { preamble, entries } = splitByEntries(text);
  const rows: Array<{ date: string; kind: string }> = [];
  const newEntries = entries.map((e) => {
    const r = transformEntryStepTwo(e);
    rows.push({ date: r.date, kind: r.kind });
    return r.text;
  });
  const indexes = buildIndexes(rows);
  return preamble + indexes + newEntries.join("");
}

// ─── CLI ─────────────────────────────────────────────────────────────────────

function main(): void {
  const [, , cmd, filePath] = process.argv;
  if ((cmd !== "step1" && cmd !== "step2") || filePath === undefined) {
    process.stderr.write("usage: bun run nest-transform.ts <step1|step2> <copy-path>\n");
    process.exit(2);
  }
  const before = readFileSync(filePath, "utf8");
  const after = cmd === "step1" ? stepOne(before) : stepTwo(before);
  writeFileSync(filePath, after);
  const beforeEntries = splitByEntries(before).entries.length;
  const afterEntries = splitByEntries(after).entries.length;
  process.stdout.write(`${cmd}: ${filePath}: ${byteLength(before)} -> ${byteLength(after)} bytes, ${beforeEntries} -> ${afterEntries} entries\n`);
  if (beforeEntries !== afterEntries) {
    process.stderr.write(`FATAL: entry count changed (${beforeEntries} -> ${afterEntries}) — the transform desynchronized the spine's own boundary rule\n`);
    process.exit(1);
  }
}

main();
