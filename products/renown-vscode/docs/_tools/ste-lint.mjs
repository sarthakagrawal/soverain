#!/usr/bin/env node
/**
 * ste-lint.mjs -- deterministic STE (Simplified Technical English) linter for
 * products/renown-vscode/docs/user-guide.md, checked against
 * products/renown-vscode/docs/ste-controlled-vocabulary.md.
 *
 * Spine, not judgment (house determinism boundary): every check below is a
 * structural, mechanical rule over already-written text -- word lists,
 * regexes, counts. Nothing here asks a model to grade meaning. No network,
 * no dependencies beyond Node's stdlib.
 *
 * Usage:
 *   node ste-lint.mjs <path/to/user-guide.md> [--vocab <path>] [--json]
 *
 * Exit code: 0 if every count is zero (or every count is informational, see
 * below), 1 if any HARD violation (banned term, sentence-length overrun,
 * step-count overrun, gerund-as-noun, passive voice) is found. The
 * allowlist-adherence count is reported but does NOT by itself fail the
 * process -- it is the proxy metric goal_scorecards ask to be minimized, not
 * a hard gate (a handful of proper nouns like "VS Code" or "Renown" or a
 * markdown table pipe character can legitimately slip through tokenization).
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const jsonOut = args.includes("--json");
const positional = args.filter((a) => !a.startsWith("--"));
const vocabFlagIndex = args.indexOf("--vocab");
const targetPath = positional[0];
const vocabPath =
  vocabFlagIndex >= 0 ? args[vocabFlagIndex + 1] : new URL("../ste-controlled-vocabulary.md", import.meta.url).pathname;

if (targetPath === undefined) {
  console.error("usage: node ste-lint.mjs <path/to/user-guide.md> [--vocab <path>] [--json]");
  process.exit(2);
}

const BANNED_CONCEPTS = [
  "git",
  "version control",
  "commit",
  "repository",
  "composition",
  "recursion",
  "structural linguistics",
  "machine learning",
  "artificial intelligence",
  "ai",
  "llm",
  "model",
  "embedding",
];

function bannedPattern(term) {
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+");
  return new RegExp(`\\b${escaped}\\b`, "gi");
}

// ─── Load the controlled vocabulary directly out of the vocabulary doc ───────

function parseVocab(text) {
  const names = [];
  const verbs = [];
  const general = [];

  const nameTableMatch = text.match(/## 1\. Technical Names[\s\S]*?\n\n(?=## 2)/);
  if (nameTableMatch) {
    for (const line of nameTableMatch[0].split("\n")) {
      const m = line.match(/^\|\s*([^|]+?)\s*\|/);
      if (m && m[1] !== "Technical Name") names.push(m[1].trim().toLowerCase());
    }
  }
  const verbTableMatch = text.match(/## 2\. Technical Verbs[\s\S]*?\n\n(?=## 3)/);
  if (verbTableMatch) {
    for (const line of verbTableMatch[0].split("\n")) {
      const m = line.match(/^\|\s*([^|]+?)\s*\|/);
      if (m && m[1] !== "Technical Verb") verbs.push(m[1].trim().toLowerCase());
    }
  }
  const generalMatch = text.match(/## 3\. General Vocabulary[\s\S]*?\n\n(?=Prose outside)/);
  if (generalMatch) {
    const words = generalMatch[0]
      .replace(/## 3\. General Vocabulary \(approved everyday words for prose\)/, "")
      .split(/[,\n]/)
      .map((w) => w.trim().toLowerCase())
      .filter((w) => w.length > 0);
    general.push(...words);
  }

  const allow = new Set();
  for (const phrase of [...names, ...verbs, ...general]) {
    const asToken = phrase.replace(/\s+/g, "-");
    if (asToken.length > 0) allow.add(asToken); // whole phrase, hyphens kept (matches how the tokenizer reads a hyphenated word)
    for (const word of phrase.split(/[\s-]+/)) {
      if (word.length > 0) allow.add(word); // each part alone, too
    }
  }
  // A small always-allowed closed class: ordinals/digits and punctuation-adjacent
  // contractions the tokenizer may split oddly. Kept tiny and listed for audit.
  for (const w of ["vs", "code", "it's", "don't", "you're", "you'll", "vscode"]) allow.add(w);
  return allow;
}

const vocabText = readFileSync(vocabPath, "utf8");
const ALLOW = parseVocab(vocabText);

// ─── Load the target doc, split into H2 chapters ──────────────────────────────

const docText = readFileSync(targetPath, "utf8");

function splitChapters(markdown) {
  const lines = markdown.split("\n");
  const chapters = [];
  let current = null;
  for (const line of lines) {
    const h2 = line.match(/^##\s+(\d+)\.\s*(.*)$/);
    if (h2) {
      if (current) chapters.push(current);
      current = { n: Number(h2[1]), title: h2[2], lines: [] };
    } else if (current) {
      current.lines.push(line);
    }
  }
  if (current) chapters.push(current);
  return chapters.map((c) => ({ ...c, body: c.lines.join("\n") }));
}

const chapters = splitChapters(docText);
// "Usable" is defined literally by the plan's own proxy metric: chapters 1
// through 7 inclusive. Chapter 8+ (the optional AI chapter, any appendix) is
// excluded from the banned-term/STE checks by chapter NUMBER, not by title
// text, so an appendix or a renumbered doc cannot accidentally slip a banned
// term past the gate by omitting the word "(Optional)".
const usableChapters = chapters.filter((c) => c.n >= 1 && c.n <= 7);
const usableText = usableChapters.map((c) => c.body).join("\n\n");

function stripCodeAndTables(text) {
  return text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`[^`]*`/g, " ")
    .replace(/^\|.*\|$/gm, " ")
    .replace(/\(claim [A-Z0-9-]+\)/g, " ")
    // Diagram references (`![alt](diagrams/file.svg)`) are captions/labels
    // over a file path, not procedural prose -- excluded the same way table
    // cells are, so a filename never has to join the prose vocabulary.
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ");
}

/** Cheap, deterministic suffix stripping so a handful of plural/verb-form
 * spellings do not require listing every inflection in the vocabulary doc.
 * Purely mechanical -- no meaning is judged, only string suffixes. */
function baseForms(w) {
  const forms = [w];
  if (w.endsWith("'s")) forms.push(w.slice(0, -2));
  if (w.endsWith("s") && w.length > 3) forms.push(w.slice(0, -1));
  if (w.endsWith("es") && w.length > 4) forms.push(w.slice(0, -2));
  if (w.endsWith("ed") && w.length > 4) {
    forms.push(w.slice(0, -2));
    forms.push(w.slice(0, -1));
  }
  if (w.endsWith("ing") && w.length > 5) {
    forms.push(w.slice(0, -3));
    forms.push(`${w.slice(0, -3)}e`);
  }
  return forms;
}

// ─── 1. Banned-concept scan (chapters 1 through N-1 / every non-Optional chapter) ─

const bannedMatches = [];
for (const term of BANNED_CONCEPTS) {
  const pattern = bannedPattern(term);
  let m;
  while ((m = pattern.exec(usableText)) !== null) {
    bannedMatches.push({ term, match: m[0], index: m.index });
  }
}

// ─── 2. Allowlist adherence (informational count) ─────────────────────────────

const proseOnly = stripCodeAndTables(usableText);
const words = proseOnly.match(/[A-Za-z][A-Za-z'-]*/g) ?? [];
const outOfAllowlist = [];
for (const raw of words) {
  const w = raw.toLowerCase().replace(/^-+|-+$/g, "");
  if (w.length === 0) continue;
  const known = baseForms(w).some((form) => ALLOW.has(form));
  if (!known) outOfAllowlist.push(w);
}

// ─── 3. Procedural sentence length + steps-per-procedure ──────────────────────

const rawLines = usableText.split("\n");
const procedures = [];
let run = [];
for (const line of rawLines) {
  if (/^\d+\.\s+\S/.test(line)) {
    run.push(line.replace(/^\d+\.\s+/, "").trim());
  } else if (line.trim() === "") {
    // blank line does not break a run by itself (numbered lists may be
    // written with blank-line separation in some renderers); a non-numbered,
    // non-blank line breaks it.
  } else {
    if (run.length > 0) procedures.push(run);
    run = [];
  }
}
if (run.length > 0) procedures.push(run);

const overLengthSentences = [];
const overLengthProcedures = [];
for (const proc of procedures) {
  if (proc.length > 6) overLengthProcedures.push({ steps: proc.length, first: proc[0] });
  for (const step of proc) {
    const wordCount = (step.match(/\S+/g) ?? []).length;
    if (wordCount > 20) overLengthSentences.push({ wordCount, step });
  }
}

// ─── 4. Passive voice (heuristic) ──────────────────────────────────────────────

const PASSIVE_PATTERN = /\b(is|are|was|were|been|being|be)\s+\w+ed\b/gi;
const passiveMatches = [...usableText.matchAll(PASSIVE_PATTERN)].map((m) => m[0]);

// ─── 5. Gerund-as-noun (heuristic: sentence/line starts with an -ing word) ────

const GERUND_START_PATTERN = /(^|\n)\s*[A-Z][a-z]*ing\b(?!\s+(?:list|list,))/g;
const gerundMatches = [...usableText.matchAll(GERUND_START_PATTERN)].map((m) => m[0].trim());

// ─── Report ────────────────────────────────────────────────────────────────────

const report = {
  target: targetPath,
  chapters_total: chapters.length,
  chapters_usable: usableChapters.map((c) => c.n),
  chapters_optional: chapters.filter((c) => /^\(Optional\)/i.test(c.title)).map((c) => c.n),
  banned_term_matches: bannedMatches.length,
  banned_term_detail: bannedMatches,
  allowlist_out_of_vocab_count: outOfAllowlist.length,
  allowlist_out_of_vocab_sample: [...new Set(outOfAllowlist.map((w) => w.toLowerCase()))].sort(),
  over_length_sentence_count: overLengthSentences.length,
  over_length_sentence_detail: overLengthSentences,
  over_length_procedure_count: overLengthProcedures.length,
  over_length_procedure_detail: overLengthProcedures,
  passive_voice_count: passiveMatches.length,
  passive_voice_detail: passiveMatches,
  gerund_as_noun_count: gerundMatches.length,
  gerund_as_noun_detail: gerundMatches,
};

const hardViolations =
  report.banned_term_matches +
  report.over_length_sentence_count +
  report.over_length_procedure_count +
  report.passive_voice_count +
  report.gerund_as_noun_count;

if (jsonOut) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log(`ste-lint: ${targetPath}`);
  console.log(`  chapters: ${report.chapters_total} total, usable=[${report.chapters_usable.join(",")}], optional=[${report.chapters_optional.join(",")}]`);
  console.log(`  banned-term matches:        ${report.banned_term_matches}`);
  console.log(`  allowlist-out-of-vocab:     ${report.allowlist_out_of_vocab_count} (informational)`);
  console.log(`  over-length sentences:      ${report.over_length_sentence_count}`);
  console.log(`  over-length procedures:     ${report.over_length_procedure_count}`);
  console.log(`  passive-voice matches:      ${report.passive_voice_count}`);
  console.log(`  gerund-as-noun matches:     ${report.gerund_as_noun_count}`);
  if (hardViolations > 0) {
    console.log("\nFAIL:");
    if (report.banned_term_matches > 0) console.log(`  banned terms: ${bannedMatches.map((b) => b.term).join(", ")}`);
    if (report.over_length_sentence_count > 0) console.log(`  over-length: ${overLengthSentences.map((s) => `[${s.wordCount}w] ${s.step}`).join("\n  ")}`);
    if (report.over_length_procedure_count > 0) console.log(`  over-length procedures: ${JSON.stringify(overLengthProcedures)}`);
    if (report.passive_voice_count > 0) console.log(`  passive voice: ${passiveMatches.join(", ")}`);
    if (report.gerund_as_noun_count > 0) console.log(`  gerund-as-noun: ${gerundMatches.join(", ")}`);
  }
  if (report.allowlist_out_of_vocab_count > 0) {
    console.log(`\nallowlist gaps (informational, first 30): ${report.allowlist_out_of_vocab_sample.slice(0, 30).join(", ")}`);
  }
}

process.exit(hardViolations > 0 ? 1 : 0);
