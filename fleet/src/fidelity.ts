/**
 * `fleet fidelity` — intent-fidelity sprints over the prompts dataset
 * (ADR-0047 Track F; portrait §5 "Intent-fidelity sprints over the prompts
 * dataset").
 *
 * {<The user's own framing (prompts/2026-09-02-0157-…): "The dataset is
 * memory; what the fleet did with each prompt is the result; a judged tissue
 * can score how faithfully intent was executed, and reflections on the
 * misses are the narratives the fleet most needs." This module pairs every
 * captured prompt with the commits in its window and scores coverage with a
 * deterministic proxy — it does not read intent, it counts words, and says so
 * throughout. ^decision ^scope ^why>}
 *
 * {<A prompt's window is `[receipt time, next prompt's receipt time)`,
 * half-open; the last prompt's window is open-ended (there is no next
 * prompt, so it runs to whatever `git log --all` holds right now). Commits
 * dated before the first prompt belong to no window and are reported as
 * such rather than silently dropped. Receipt time comes from the FILENAME
 * (`YYYY-MM-DD-HHMM-…`), read as `prompts/README.md` specifies it — local
 * time, EDT (UTC-4) for this dataset's whole span (Aug–Sep 2026, entirely
 * inside EDT's daylight-saving window) — converted to an absolute instant so
 * it compares correctly against git's `%aI` (which carries its own,
 * possibly different, offset). ^decision ^windowing ^why>}
 *
 * {<The coverage proxy: a prompt's content words (its body after any
 * `prompts/` header, tokenized and stopword-filtered the same way `daring.ts`
 * tokenizes) are checked against the union of every window commit's subject
 * line and touched-path terms. `score` is the covered fraction; `misses` are
 * the uncovered terms, in first-occurrence order. A prompt with zero content
 * words (i.e. an empty ask) is UNSCORED (`score: null`), not scored 1.0 —
 * the ledger's own anti-vacuity rule (agent-ledger.ts) applied here: nothing
 * to cover is not the same claim as everything covered. A real zero (content
 * words exist, none are covered — usually because the window holds no
 * commits at all) is a genuine, reportable finding. ^decision ^method
 * ^anti-vacuity>}
 *
 * {<Hazard this module is built around: a prompt's TITLE LINE must reach the
 * report byte for byte (the rule this whole track exists to enforce — "never
 * clean his sentences"), but the report itself is a renown document whose
 * `{<`/`>}` delimiters and `^name` rag tokens are live syntax. Of the 34
 * prompts captured tonight, none has a title line containing those bytes —
 * but a future one could. Every title is checked before it is placed inline;
 * one that contains `{<` or `>}` is instead placed in an adjacent fenced
 * code block (renown's own OPAQUE region — untouched by the sequence
 * scanner) rather than escaped, because escaping would alter bytes and a
 * fence does not. `fleet/test/fidelity.test.ts` exercises this path with a
 * synthetic prompt so it is proven, not just argued. ^decision ^hazard
 * ^load-bearing>}
 *
 * {<A prompt file with no `prompts/` header at all (16 of the 34 captured
 * tonight — the dataset's earliest capture format, before the
 * `received`/`session`/`context` convention) has no `---` to skip past, so
 * its title line degenerates to the file's own first non-empty line — the
 * given rule ("first non-empty line after its `---` separator") applied to
 * the limiting case of no separator. ^decision ^title-line>}
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { firstNonEmptyLine, stripLeadingHeader, tokenize, tokenizePath } from "./daring.ts";

// ─── Prompts ─────────────────────────────────────────────────────────────────

const FILENAME_PATTERN = /^(\d{4})-(\d{2})-(\d{2})-(\d{2})(\d{2})-(.+)\.md$/;

/** EDT is a fixed UTC-4 offset; every prompt filename in this dataset falls
 * inside EDT's daylight-saving span (`prompts/README.md`: "EDT as of the
 * dataset's start"). */
const EDT_OFFSET_HOURS = 4;

export interface PromptRecord {
  readonly citation: string;
  readonly filename: string;
  readonly receiptAt: Date;
  readonly titleLine: string | null;
  readonly rawText: string;
}

function receiptInstant(filename: string): Date | null {
  const match = FILENAME_PATTERN.exec(filename);
  if (!match) return null;
  const [, year, month, day, hour, minute] = match;
  return new Date(Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour) + EDT_OFFSET_HOURS, Number(minute)));
}

export function loadPrompts(promptsDir: string, citationPrefix: string): readonly PromptRecord[] {
  if (!existsSync(promptsDir)) return [];
  const records: PromptRecord[] = [];
  for (const filename of readdirSync(promptsDir).sort()) {
    if (filename === "README.md" || !filename.endsWith(".md")) continue;
    const receiptAt = receiptInstant(filename);
    if (receiptAt === null) continue; // not a dated capture; not part of the dataset's own naming rule
    const rawText = readFileSync(join(promptsDir, filename), "utf8");
    const body = stripLeadingHeader(rawText);
    records.push({ citation: `${citationPrefix}/${filename}`, filename, receiptAt, titleLine: firstNonEmptyLine(body), rawText });
  }
  records.sort((a, b) => a.receiptAt.getTime() - b.receiptAt.getTime() || a.filename.localeCompare(b.filename));
  return records;
}

// ─── Git history ─────────────────────────────────────────────────────────────

export interface CommitRecord {
  readonly sha: string;
  readonly authorDate: Date;
  readonly authorName: string;
  readonly subject: string;
  readonly paths: readonly string[];
}

const RECORD_SEP = "\x1e";
const FIELD_SEP = "\x1f";

/**
 * {<`%s` (subject only), never `%B` (full body): a commit body can itself
 * contain blank lines, which would make the `--name-only` file list
 * unparseable (there would be no reliable way to tell "another blank line
 * inside the body" from "the blank line before the touched-path list"). This
 * repo's history (see `git log --oneline`) is subject-line-dense already, so
 * the loss is small and the parse stays exact rather than heuristic.
 * ^decision ^method>}
 */
export function gitLogAll(repoRoot: string): readonly CommitRecord[] {
  const result = spawnSync(
    "git",
    ["-C", repoRoot, "log", "--all", "--date-order", `--format=${RECORD_SEP}%H${FIELD_SEP}%aI${FIELD_SEP}%an${FIELD_SEP}%s`, "--name-only"],
    { encoding: "utf8", maxBuffer: 256 * 1024 * 1024, timeout: 120_000 },
  );
  if (result.status !== 0) {
    throw new Error(`git log --all failed in ${repoRoot}: ${(result.stderr || result.stdout || "unknown error").trim()}`);
  }
  const commits: CommitRecord[] = [];
  for (const chunk of result.stdout.split(RECORD_SEP)) {
    if (chunk.length === 0) continue;
    const newline = chunk.indexOf("\n");
    const head = newline === -1 ? chunk : chunk.slice(0, newline);
    const rest = newline === -1 ? "" : chunk.slice(newline + 1);
    const [sha, authorDateIso, authorName, subject] = head.split(FIELD_SEP);
    if (!sha || !authorDateIso) continue;
    const paths = rest.split("\n").map((line) => line.trim()).filter((line) => line.length > 0);
    commits.push({ sha, authorDate: new Date(authorDateIso), authorName: authorName ?? "", subject: subject ?? "", paths });
  }
  return commits;
}

// ─── Windowing ───────────────────────────────────────────────────────────────

function windowCommits(
  prompts: readonly PromptRecord[],
  commits: readonly CommitRecord[],
): { readonly buckets: readonly (readonly CommitRecord[])[]; readonly beforeFirst: number } {
  const sorted = [...commits].sort((a, b) => a.authorDate.getTime() - b.authorDate.getTime());
  const buckets: CommitRecord[][] = prompts.map(() => []);
  let beforeFirst = 0;
  for (const commit of sorted) {
    const t = commit.authorDate.getTime();
    if (prompts.length === 0 || t < prompts[0]!.receiptAt.getTime()) {
      beforeFirst += 1;
      continue;
    }
    let idx = 0;
    for (let i = 1; i < prompts.length; i += 1) {
      if (prompts[i]!.receiptAt.getTime() <= t) idx = i;
      else break;
    }
    buckets[idx]!.push(commit);
  }
  return { buckets, beforeFirst };
}

// ─── Judge ───────────────────────────────────────────────────────────────────

export interface FidelityAssessment {
  readonly score: number | null;
  readonly misses: readonly string[];
}

/** {<A judge sees only prompt TEXT (already header-stripped) and the window's
 * commits — never the whole repository — so a future, smarter judge (a
 * model call, say) can be swapped in without this module's plumbing
 * changing. The proxy below is the deterministic default the brief asks
 * for; nothing here forecloses a better one. ^contract ^extensibility>}
 */
export interface Judge {
  readonly name: string;
  assess(promptText: string, commits: readonly CommitRecord[]): FidelityAssessment;
}

export const proxyJudge: Judge = {
  name: "content-word-coverage-proxy",
  assess(promptText, commits) {
    const promptTerms = tokenize(promptText);
    if (promptTerms.size === 0) return { score: null, misses: [] };
    const covered = new Set<string>();
    for (const commit of commits) {
      for (const term of tokenize(commit.subject)) covered.add(term);
      for (const path of commit.paths) for (const term of tokenizePath(path)) covered.add(term);
    }
    const misses: string[] = [];
    let hitCount = 0;
    for (const term of promptTerms) {
      if (covered.has(term)) hitCount += 1;
      else misses.push(term);
    }
    return { score: hitCount / promptTerms.size, misses };
  },
};

// ─── Computation ─────────────────────────────────────────────────────────────

export interface PromptFidelity {
  readonly prompt: PromptRecord;
  readonly commits: readonly CommitRecord[];
  readonly assessment: FidelityAssessment;
}

export interface FidelityComputation {
  readonly results: readonly PromptFidelity[];
  readonly beforeFirst: number;
  readonly totalCommits: number;
  readonly judge: Judge;
}

export function computeFidelity(
  prompts: readonly PromptRecord[],
  commits: readonly CommitRecord[],
  judge: Judge = proxyJudge,
): FidelityComputation {
  const { buckets, beforeFirst } = windowCommits(prompts, commits);
  const results = prompts.map((prompt, index) => ({
    prompt,
    commits: buckets[index]!,
    assessment: judge.assess(stripLeadingHeader(prompt.rawText), buckets[index]!),
  }));
  return { results, beforeFirst, totalCommits: commits.length, judge };
}

// ─── Rendering ───────────────────────────────────────────────────────────────

const DANGEROUS_SEQUENCES = ["{<", ">}"];
const MAX_MISSES_SHOWN = 20;

function titleIsInlineSafe(title: string): boolean {
  return !DANGEROUS_SEQUENCES.some((seq) => title.includes(seq));
}

function formatMisses(misses: readonly string[]): string {
  if (misses.length === 0) return "(none)";
  const shown = misses.slice(0, MAX_MISSES_SHOWN);
  const suffix = misses.length > MAX_MISSES_SHOWN ? `, +${String(misses.length - MAX_MISSES_SHOWN)} more` : "";
  return shown.join(", ") + suffix;
}

function formatScore(score: number | null): string {
  return score === null ? "(unscored: no content words)" : score.toFixed(2);
}

function renderPromptRecord(item: PromptFidelity): string {
  const { prompt, commits, assessment } = item;
  const dateLabel = prompt.filename.slice(0, 10);
  const title = prompt.titleLine;
  const lines: string[] = [];
  if (title === null) {
    lines.push(`{<${dateLabel} (${prompt.citation}) — empty file, no title line — ${String(commits.length)} commits — score: ${formatScore(assessment.score)} — misses: ${formatMisses(assessment.misses)}. ^fact ^prompt>}`);
  } else if (titleIsInlineSafe(title)) {
    lines.push(
      `{<${dateLabel} (${prompt.citation}) — title: "${title}" — ${String(commits.length)} commits — score: ${formatScore(assessment.score)} — misses: ${formatMisses(assessment.misses)}. ^fact ^prompt>}`,
    );
  } else {
    lines.push(
      `{<${dateLabel} (${prompt.citation}) — title carried verbatim in the fenced block below (it contains a renown sequence delimiter, so embedding it inline would forge a sequence boundary) — ${String(commits.length)} commits — score: ${formatScore(assessment.score)} — misses: ${formatMisses(assessment.misses)}. ^fact ^prompt>}`,
    );
    lines.push("");
    lines.push("```text");
    lines.push(title);
    lines.push("```");
  }
  return lines.join("\n");
}

function renderRn(computation: FidelityComputation, promptsLabel: string, repoLabel: string, invocation: string): string {
  const { results, beforeFirst, totalCommits, judge } = computation;
  const lastDate = results.length > 0 ? results[results.length - 1]!.prompt.filename.slice(0, 10) : "empty";
  const lines: string[] = [];
  lines.push("#!renown/1.1");
  lines.push(`# Intent fidelity over ${promptsLabel} — through ${lastDate}`);
  lines.push("");
  lines.push("{<print: fidelity-" + lastDate);
  lines.push("provenance: derived");
  lines.push(`from: ${promptsLabel}/*.md (${String(results.length)} files), ${repoLabel} git history (${String(totalCommits)} commits, ${judge.name})`);
  lines.push(`by: ${invocation}`);
  lines.push("^print ^derived>}");
  lines.push("");
  lines.push(
    `{<Every prompt is paired with the commits between its receipt time and the next prompt's; the last` +
      ` prompt's window is open-ended. ${String(beforeFirst)} of ${String(totalCommits)} commits in the` +
      ` repository's whole history predate the first captured prompt and belong to no window. Score is` +
      ` "${judge.name}": the share of a prompt's content words found among its window's commit subjects and` +
      ` touched paths — a deterministic proxy for intent fidelity, not a reading of intent. ^fact ^method>}`,
  );
  lines.push("");
  lines.push("## Prompts, in receipt order");
  lines.push("");
  lines.push("| date | commits | score |");
  lines.push("| --- | --- | --- |");
  for (const item of results) {
    lines.push(`| ${item.prompt.filename.slice(0, 10)} | ${String(item.commits.length)} | ${formatScore(item.assessment.score)} |`);
  }
  lines.push("");
  lines.push("## Per-prompt record");
  lines.push("");
  for (const item of results) {
    lines.push(renderPromptRecord(item));
    lines.push("");
  }
  lines.push("## Most under-served");
  lines.push("");
  const scored = results.filter((r) => r.assessment.score !== null);
  const ranked = [...scored].sort((a, b) => a.assessment.score! - b.assessment.score! || a.prompt.receiptAt.getTime() - b.prompt.receiptAt.getTime());
  const worst = ranked.slice(0, Math.min(5, ranked.length));
  if (worst.length === 0) {
    lines.push("{<No scored prompts (every prompt had zero content words after stopword removal, or none were captured). ^judgment ^confidence0.5>}");
  } else {
    const named = worst
      .map((item) => `${item.prompt.filename.slice(0, 10)} (score ${formatScore(item.assessment.score)}, ${String(item.commits.length)} commits, misses: ${formatMisses(item.assessment.misses.slice(0, 6))})`)
      .join("; ");
    lines.push(
      `{<Most under-served by the coverage proxy: ${named}. This names where the fleet's commit trail says` +
        ` the least about a prompt's own words — it is not a claim that intent went unmet: a low score can` +
        ` also mean the ask was answered in conversation, folded into a later prompt's window, or captured` +
        ` by a commit whose message and paths simply did not reuse his vocabulary. ^judgment ^confidence0.55>}`,
    );
  }
  lines.push("");
  return lines.join("\n");
}

// ─── CLI ─────────────────────────────────────────────────────────────────────

const USAGE = "usage: fleet fidelity [--prompts <dir>] [--repo <dir>] [--out <file>] [--json] [--help]";

interface Flags {
  prompts: string;
  repo: string;
  out?: string;
  json: boolean;
  help: boolean;
}

function parseArgv(argv: readonly string[]): Flags | null {
  const flags: Flags = { prompts: "prompts", repo: ".", json: false, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    const next = () => argv[(i += 1)];
    switch (arg) {
      case "--prompts": {
        const value = next();
        if (value === undefined) return null;
        flags.prompts = value;
        break;
      }
      case "--repo": {
        const value = next();
        if (value === undefined) return null;
        flags.repo = value;
        break;
      }
      case "--out": {
        const value = next();
        if (value === undefined) return null;
        flags.out = value;
        break;
      }
      case "--json": flags.json = true; break;
      case "--help": flags.help = true; break;
      default: return null;
    }
  }
  return flags;
}

export async function run(argv: readonly string[]): Promise<number> {
  const flags = parseArgv(argv);
  if (flags === null) {
    process.stderr.write(`${USAGE}\n`);
    return 2;
  }
  if (flags.help) {
    process.stdout.write(`${USAGE}\n`);
    return 0;
  }

  const promptsDir = resolve(process.cwd(), flags.prompts);
  const repoRoot = resolve(process.cwd(), flags.repo);
  if (!existsSync(promptsDir)) {
    process.stderr.write(`fleet fidelity: no such prompts directory: ${flags.prompts}\n`);
    return 1;
  }
  if (!existsSync(repoRoot)) {
    process.stderr.write(`fleet fidelity: no such repo directory: ${flags.repo}\n`);
    return 1;
  }

  const prompts = loadPrompts(promptsDir, flags.prompts);
  let commits: readonly CommitRecord[];
  try {
    commits = gitLogAll(repoRoot);
  } catch (error) {
    process.stderr.write(`fleet fidelity: ${error instanceof Error ? error.message : String(error)}\n`);
    return 1;
  }

  const computation = computeFidelity(prompts, commits, proxyJudge);
  const lastDate = prompts.length > 0 ? prompts[prompts.length - 1]!.filename.slice(0, 10) : "empty";
  const outArg = flags.out ?? join("fleet/reports/fidelity", `${lastDate}.rn`);
  const outPath = resolve(process.cwd(), outArg);
  const invocation = argv.length === 0 ? "fleet fidelity" : `fleet fidelity ${argv.join(" ")}`;
  const rn = renderRn(computation, flags.prompts, flags.repo, invocation);
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, rn, "utf8");

  if (flags.json) {
    process.stdout.write(
      `${JSON.stringify(
        {
          prompts: prompts.length,
          totalCommits: commits.length,
          beforeFirst: computation.beforeFirst,
          out: outArg,
          results: computation.results.map((r) => ({
            filename: r.prompt.filename,
            commits: r.commits.length,
            score: r.assessment.score,
            misses: r.assessment.misses,
          })),
        },
        null,
        2,
      )}\n`,
    );
    return 0;
  }

  process.stdout.write(`Wrote ${outArg} (${String(prompts.length)} prompts, ${String(commits.length)} commits, ${String(computation.beforeFirst)} before the first prompt).\n`);
  return 0;
}
