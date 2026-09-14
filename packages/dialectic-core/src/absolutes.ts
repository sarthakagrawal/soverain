/**
 * `@soverain/dialectic-core` — `absolutes.ts`: DD009, the absolutes lint
 * (ADR-0050 §3; souls/README.rn "A soul is a rag file", the sources rule).
 *
 * {<souls/README.rn:17 states the rule this module makes mechanical: "Every
 * claim about what the person held cites a primary source in prose (a work, a
 * speech, a letter, a post), and a claim without a source is marked
 * `^judgment` with a confidence." The lint reads the PROJECTION of every prose
 * sequence — what a reader of the stripped file sees — and flags a sequence
 * that refers to the person and carries an absolute or a negative existential
 * while naming no source in that same prose and carrying no confidence.
 * ^definition ^rule ^dd009>}
 *
 * {<Beside each finding it reports `overTheRecord`: the absolute is quantified
 * over the whole of the person's work ("never", "nowhere", "his record", "the
 * one place"), and no citation can settle such a claim, because its truth-maker
 * is the ABSENCE of a text. The lint lists these; it does not decide them. That
 * separation is the honest one — a checker can produce the candidate set a
 * sweep must clear, and cannot clear it. ^decision ^candidate-set ^why>}
 *
 * {<It examines TOP-LEVEL prose sequences only, because the strip folds a
 * nested clause into its parent's paragraph: the reader never meets the clause
 * alone, and the parent's `^judgment` covers what the parent's projection
 * says. Counting the clause separately double-reports one paragraph and reads
 * the clause as unhedged when its parent is hedged. ^decision ^top-level>}
 *
 * Pure over strings; `lintPaths` is the only IO.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { countUnits, type UnitCount } from "./units.js";

/** Words that make a sequence a claim about the person, before any subject surname is added. */
export const PERSON_WORDS: ReadonlySet<string> = new Set(["he", "his", "him", "himself"]);

/** Absolutes and negative existentials. `does not` and `did not` arrive as `not`. */
export const ABSOLUTE_WORDS: ReadonlySet<string> = new Set([
  "never", "always", "only", "no", "none", "nothing", "nowhere", "not", "cannot", "neither", "nor",
]);

export interface AbsoluteFinding {
  readonly code: "DD009";
  readonly file: string;
  readonly line: number;
  /** The person-referring words found in the projection. */
  readonly subject: readonly string[];
  /** The absolute words found in the projection. */
  readonly absolutes: readonly string[];
  /** A four-digit year in the same prose — the shape a source in prose takes here. */
  readonly sourcedInProse: boolean;
  /** `^judgment` and a `^confidence` on the sequence itself. */
  readonly hedged: boolean;
  /** Quantified over the whole record: no citation can support it, only a positive restatement can replace it. */
  readonly overTheRecord: boolean;
  /** Fails the rule: an absolute about the person with neither a source in its prose nor a confidence. */
  readonly failing: boolean;
  readonly projection: string;
}

function tokens(text: string): readonly string[] {
  return text.toLowerCase().replace(/[^\p{L}\p{N}\s']/gu, " ").split(/\s+/u).filter((t) => t.length > 0);
}

const YEAR = /\b(?:1[5-9]\d{2}|20\d{2})\b/u;
const OVER_THE_RECORD = /\b(?:never|nowhere)\b|\bhis record\b|\bthe only\b|\bthe one (?:place|time)\b|\bhis only\b/iu;

/** Every finding in one already-parsed sequence. `subjects` adds surnames to PERSON_WORDS. */
export function findingsIn(file: string, count: UnitCount, subjects: readonly string[]): AbsoluteFinding | null {
  if (count.isRecord || count.depth !== 0) return null;
  const projection = count.value.replace(/\s+/gu, " ").trim();
  const words = tokens(projection);
  const surnames = new Set(subjects.map((s) => s.toLowerCase()));
  const subject = [...new Set(words.filter((w) => PERSON_WORDS.has(w) || surnames.has(w) || surnames.has(w.replace(/'s$/u, ""))))];
  if (subject.length === 0) return null;
  const absolutes = [...new Set(words.filter((w) => ABSOLUTE_WORDS.has(w)))];
  if (absolutes.length === 0) return null;
  const sourcedInProse = YEAR.test(projection);
  const hedged = count.ragNames.includes("judgment") && count.ragNames.includes("confidence");
  const overTheRecord = OVER_THE_RECORD.test(projection);
  return {
    code: "DD009",
    file,
    line: count.startLine,
    subject,
    absolutes,
    sourcedInProse,
    hedged,
    overTheRecord,
    failing: !sourcedInProse && !hedged,
    projection,
  };
}

export interface LintOutcome {
  readonly findings: readonly AbsoluteFinding[];
  readonly unparsable: readonly { readonly path: string; readonly messages: readonly string[] }[];
  /** Every prose sequence the lint examined — the denominator a sweep must report. */
  readonly examined: number;
  readonly files: readonly string[];
}

export function lintSource(path: string, source: string, subjects: readonly string[]): LintOutcome {
  const outcome = countUnits(source, path);
  if (!outcome.ok) {
    return { findings: [], unparsable: [{ path, messages: outcome.diagnostics.map((d) => `${d.code}: ${d.message}`) }], examined: 0, files: [path] };
  }
  const prose = outcome.counts.filter((c) => !c.isRecord && c.depth === 0);
  const findings = prose.map((c) => findingsIn(path, c, subjects)).filter((f): f is AbsoluteFinding => f !== null);
  return { findings, unparsable: [], examined: prose.length, files: [path] };
}

/** Files, or every `.rn` in a directory except `README.rn`. */
export function lintPaths(paths: readonly string[], subjects: readonly string[]): LintOutcome {
  const files: string[] = [];
  for (const path of paths) {
    if (statSync(path).isDirectory()) {
      for (const entry of readdirSync(path).sort()) if (entry.endsWith(".rn") && entry !== "README.rn") files.push(join(path, entry));
    } else files.push(path);
  }
  const findings: AbsoluteFinding[] = [];
  const unparsable: { path: string; messages: readonly string[] }[] = [];
  let examined = 0;
  for (const file of files) {
    const outcome = lintSource(file, readFileSync(file, "utf8"), subjects);
    findings.push(...outcome.findings);
    unparsable.push(...outcome.unparsable);
    examined += outcome.examined;
  }
  return { findings, unparsable, examined, files };
}
