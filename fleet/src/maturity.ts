/**
 * {<`fleet maturity check` projects the surveyed registry onto each project's
 * first screen and rejects missing, disagreeing, uncited or stale claims. Git
 * history excluding the project's own README files decides whether evidence
 * predates result-changing project work.
 * ^contract ^maturity ^invariant>}
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { extname, isAbsolute, join, relative, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { markdownProfile, parseDocument, type DocumentId } from "@soverain/renown-core";
import { compileWithMap, type DocumentParser } from "@soverain/renown-index";
import { REPO_ROOT } from "./util.ts";

export type MaturityLevel = "complete" | "beta" | "alpha" | "experiment";

interface SurveyRow {
  readonly path: string;
  readonly level: MaturityLevel;
  readonly readmePath?: string | null;
}

interface Survey {
  readonly rows: readonly SurveyRow[];
}

interface RefreshSurveyRow extends SurveyRow {
  readonly suite: MaturitySuiteEvidence;
  readonly gates: readonly string[];
  readonly consumers: readonly string[];
  readonly readme: boolean;
  readonly measuredAt: MeasuredAt;
  readonly moveUp: string;
}

interface RefreshSurvey {
  readonly rows: readonly RefreshSurveyRow[];
}

interface MeasuredAt {
  readonly commit: string;
  readonly time: string;
}

interface StatusLineExemption {
  readonly exempt: true;
  readonly reason: string;
}

interface FreshnessExclusions {
  readonly pathspecs: readonly string[];
  readonly reason: string;
}

export interface MaturitySuiteEvidence {
  readonly pass: number;
  readonly fail: number;
  readonly skip: number;
  readonly seconds: number;
  readonly command: string;
}

export interface MaturityRegistryEntry {
  readonly path: string;
  readonly level: MaturityLevel;
  readonly evidence: {
    readonly suite: MaturitySuiteEvidence;
    readonly gates: readonly string[];
    readonly consumers: readonly string[];
    readonly readme: boolean;
  };
  readonly "survey-row": string;
  readonly "measured-at": MeasuredAt;
  readonly "one-fact-that-moves-it-up": string;
  readonly "status-line"?: StatusLineExemption;
  readonly "freshness-excludes"?: FreshnessExclusions;
}

interface MaturityRegistry {
  readonly projects: readonly MaturityRegistryEntry[];
}

export type MaturityIssueKind =
  | "invalid-registry"
  | "invalid-survey"
  | "duplicate-entry"
  | "missing-entry"
  | "missing-readme"
  | "missing-survey-row"
  | "status-disagreement"
  | "stale";

export interface MaturityIssue {
  readonly kind: MaturityIssueKind;
  readonly path: string;
  readonly detail: string;
}

export interface MaturityReportRow {
  readonly path: string;
  readonly level: MaturityLevel | "missing";
  readonly staleness: "fresh" | "stale" | "unknown";
  readonly measuredCommit?: string;
  readonly latestCommit?: string | null;
  readonly freshnessExcludes?: FreshnessExclusions;
}

interface RunOptions {
  readonly root?: string;
  readonly registryPath?: string;
  readonly surveyPath?: string;
  readonly write?: (text: string) => void;
}

const LEVELS = new Set<MaturityLevel>(["complete", "beta", "alpha", "experiment"]);
const USAGE = "usage: fleet maturity check [--report] [--help]\n       fleet maturity refresh --survey <path> [--write] [--help]\n";

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, "utf8"));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function isStatusLineExemption(value: unknown): value is StatusLineExemption {
  return isRecord(value)
    && Object.keys(value).length === 2
    && value.exempt === true
    && typeof value.reason === "string"
    && value.reason.length > 0;
}

function isFreshnessExclusions(value: unknown): value is FreshnessExclusions {
  return isRecord(value)
    && Object.keys(value).length === 2
    && isStringArray(value.pathspecs)
    && value.pathspecs.length > 0
    && new Set(value.pathspecs).size === value.pathspecs.length
    && typeof value.reason === "string"
    && value.reason.length > 0;
}

function parseSurvey(value: unknown): Survey | null {
  if (!isRecord(value) || !Array.isArray(value.rows)) return null;
  const rows: SurveyRow[] = [];
  for (const candidate of value.rows) {
    if (!isRecord(candidate)) return null;
    const path = candidate.path;
    const level = candidate.level;
    const readmePath = candidate.readmePath;
    if (typeof path !== "string" || !LEVELS.has(level as MaturityLevel)) return null;
    if (readmePath !== undefined && readmePath !== null && typeof readmePath !== "string") return null;
    rows.push({ path, level: level as MaturityLevel, ...(readmePath === undefined ? {} : { readmePath }) });
  }
  return { rows };
}

function parseRefreshSurvey(value: unknown): RefreshSurvey | null {
  if (!isRecord(value) || !Array.isArray(value.rows)) return null;
  const rows: RefreshSurveyRow[] = [];
  const paths = new Set<string>();
  for (const candidate of value.rows) {
    if (
      !isRecord(candidate)
      || !isRecord(candidate.suite)
      || !isRecord(candidate.measuredAt)
    ) return null;
    const path = candidate.path;
    const level = candidate.level;
    const readmePath = candidate.readmePath;
    const suite = candidate.suite;
    const gates = candidate.gates;
    const consumers = candidate.consumers;
    const readme = candidate.readme;
    const measuredCommit = candidate.measuredAt.commit;
    const measuredTime = candidate.measuredAt.time;
    const moveUp = candidate.moveUp;
    if (
      typeof path !== "string"
      || path.length === 0
      || paths.has(path)
      || !LEVELS.has(level as MaturityLevel)
      || (readmePath !== undefined && readmePath !== null && typeof readmePath !== "string")
      || !Number.isInteger(suite.pass)
      || (suite.pass as number) < 0
      || !Number.isInteger(suite.fail)
      || (suite.fail as number) < 0
      || !Number.isInteger(suite.skip)
      || (suite.skip as number) < 0
      || typeof suite.seconds !== "number"
      || suite.seconds < 0
      || typeof suite.command !== "string"
      || suite.command.length === 0
      || !isStringArray(gates)
      || !isStringArray(consumers)
      || typeof readme !== "boolean"
      || typeof measuredCommit !== "string"
      || !/^[0-9a-f]{40}$/.test(measuredCommit)
      || typeof measuredTime !== "string"
      || typeof moveUp !== "string"
      || moveUp.length === 0
    ) return null;
    paths.add(path);
    rows.push({
      path,
      level: level as MaturityLevel,
      ...(readmePath === undefined ? {} : { readmePath }),
      suite: {
        pass: suite.pass as number,
        fail: suite.fail as number,
        skip: suite.skip as number,
        seconds: suite.seconds,
        command: suite.command,
      },
      gates,
      consumers,
      readme,
      measuredAt: { commit: measuredCommit, time: measuredTime },
      moveUp,
    });
  }
  return { rows };
}

function parseRegistry(value: unknown): MaturityRegistry | null {
  if (!isRecord(value) || !Array.isArray(value.projects)) return null;
  const projects: MaturityRegistryEntry[] = [];
  for (const candidate of value.projects) {
    if (
      !isRecord(candidate)
      || !isRecord(candidate.evidence)
      || !isRecord(candidate.evidence.suite)
      || !isRecord(candidate["measured-at"])
    ) return null;
    const path = candidate.path;
    const level = candidate.level;
    const surveyRow = candidate["survey-row"];
    const commit = candidate["measured-at"].commit;
    const time = candidate["measured-at"].time;
    const suite = candidate.evidence.suite;
    const gates = candidate.evidence.gates;
    const consumers = candidate.evidence.consumers;
    const readme = candidate.evidence.readme;
    const moveUp = candidate["one-fact-that-moves-it-up"];
    const statusLine = candidate["status-line"];
    const freshnessExcludes = candidate["freshness-excludes"];
    if (
      typeof path !== "string"
      || !LEVELS.has(level as MaturityLevel)
      || typeof surveyRow !== "string"
      || typeof commit !== "string"
      || typeof time !== "string"
      || !Number.isInteger(suite.pass)
      || !Number.isInteger(suite.fail)
      || !Number.isInteger(suite.skip)
      || typeof suite.seconds !== "number"
      || typeof suite.command !== "string"
      || !isStringArray(gates)
      || !isStringArray(consumers)
      || typeof readme !== "boolean"
      || typeof moveUp !== "string"
      || (statusLine !== undefined && !isStatusLineExemption(statusLine))
      || (freshnessExcludes !== undefined && !isFreshnessExclusions(freshnessExcludes))
    ) return null;
    projects.push({
      path,
      level: level as MaturityLevel,
      evidence: {
        suite: {
          pass: suite.pass as number,
          fail: suite.fail as number,
          skip: suite.skip as number,
          seconds: suite.seconds,
          command: suite.command,
        },
        gates,
        consumers,
        readme,
      },
      "survey-row": surveyRow,
      "measured-at": { commit, time },
      "one-fact-that-moves-it-up": moveUp,
      ...(statusLine === undefined ? {} : { "status-line": statusLine }),
      ...(freshnessExcludes === undefined ? {} : { "freshness-excludes": freshnessExcludes }),
    });
  }
  return { projects };
}

function git(root: string, args: readonly string[]): { status: number; stdout: string; stderr: string } {
  const result = spawnSync("git", args, { cwd: root, encoding: "utf8" });
  return {
    status: result.status ?? 1,
    stdout: result.stdout.trim(),
    stderr: result.stderr.trim(),
  };
}

function latestProjectCommit(root: string, projectPath: string, freshnessExcludes?: FreshnessExclusions): string | null | undefined {
  const result = git(root, [
    "log",
    "-1",
    "--format=%H",
    "--",
    projectPath,
    `:(exclude)${projectPath}/README.rn`,
    `:(exclude)${projectPath}/README.md`,
    `:(exclude,glob)${projectPath}/**/README.rn`,
    `:(exclude,glob)${projectPath}/**/README.md`,
    ...(freshnessExcludes?.pathspecs.map((pathspec) => `:(exclude)${pathspec}`) ?? []),
  ]);
  if (result.status !== 0) return undefined;
  if (result.stdout === "") return null;
  return /^[0-9a-f]{40}$/.test(result.stdout) ? result.stdout : undefined;
}

function freshness(root: string, latest: string | null | undefined, measuredCommit: string): MaturityReportRow["staleness"] {
  if (latest === undefined || !/^[0-9a-f]{40}$/.test(measuredCommit)) return "unknown";
  const measuredExists = git(root, ["cat-file", "-e", `${measuredCommit}^{commit}`]);
  if (measuredExists.status !== 0) return "unknown";
  if (latest === null) return "fresh";
  const relation = git(root, ["merge-base", "--is-ancestor", latest, measuredCommit]);
  return relation.status === 0 ? "fresh" : "stale";
}

function expectedReadme(row: SurveyRow): string {
  return row.readmePath ?? `${row.path}/README.rn`;
}

interface TextRange {
  readonly start: number;
  readonly end: number;
}

function firstParagraphRange(text: string): TextRange | null {
  const heading = /^#(?!#)\s+.+$/m.exec(text);
  if (heading === null || heading.index === undefined) return null;
  const afterHeading = heading.index + heading[0].length;
  const leadingWhitespace = /^\s*/.exec(text.slice(afterHeading))?.[0].length ?? 0;
  const start = afterHeading + leadingWhitespace;
  if (start === text.length) return null;
  const remainder = text.slice(start);
  const paragraphBreak = remainder.search(/\n\s*\n/);
  const end = paragraphBreak === -1 ? start + remainder.trimEnd().length : start + paragraphBreak;
  return { start, end };
}

function firstParagraphAfterH1(text: string): string | null {
  const range = firstParagraphRange(text);
  return range === null ? null : text.slice(range.start, range.end).trim();
}

function renownStatusLineRange(text: string): TextRange | null {
  const starts: number[] = [];
  for (let index = 0; index < text.length - 1; index += 1) {
    const pair = text.slice(index, index + 2);
    if (pair === "{<") {
      starts.push(index);
      index += 1;
      continue;
    }
    if (pair !== ">}") continue;
    const start = starts.pop();
    if (start === undefined) return null;
    const end = index + 2;
    if (/\^status-line(?=[\s>,)])/.test(text.slice(start, end))) return { start, end };
    index += 1;
  }
  return null;
}

function statusLineFromReadme(text: string, extension: ".rn" | ".md"): string | null {
  if (extension === ".md") return firstParagraphAfterH1(text);
  const range = renownStatusLineRange(text);
  return range === null ? null : text.slice(range.start, range.end);
}

function markdownStatusLineRange(text: string): TextRange | null {
  const match = /^\*\*Status:\*\*.*$/m.exec(text);
  if (match === null || match.index === undefined) return null;
  return { start: match.index, end: match.index + match[0].length };
}

function replaceMarkdownStatusLine(text: string, statusLine: string): string | null {
  const first = firstParagraphRange(text);
  if (first === null) return null;
  const existing = markdownStatusLineRange(text);
  if (existing?.start === first.start) {
    return `${text.slice(0, existing.start)}${statusLine}${text.slice(existing.end)}`;
  }

  const lineEnding = text.includes("\r\n") ? "\r\n" : "\n";
  let withoutExisting = text;
  let separator = `${lineEnding}${lineEnding}`;
  if (existing !== null) {
    const followingSeparator = /^(?:\r?\n)[ \t]*(?:\r?\n)/.exec(text.slice(existing.end));
    if (followingSeparator !== null) separator = followingSeparator[0];
    const removalEnd = existing.end + (followingSeparator?.[0].length ?? 0);
    withoutExisting = `${text.slice(0, existing.start)}${text.slice(removalEnd)}`;
  }
  return `${withoutExisting.slice(0, first.start)}${statusLine}${separator}${withoutExisting.slice(first.start)}`;
}

function replaceStatusLine(text: string, statusLine: string, extension: ".rn" | ".md"): string | null {
  if (extension === ".md") return replaceMarkdownStatusLine(text, statusLine);
  const range = renownStatusLineRange(text);
  if (range === null) return null;
  return `${text.slice(0, range.start)}${statusLine}${text.slice(range.end)}`;
}

function moveRenownStatusLineFirst(text: string, statusLine: string): string | null {
  const range = renownStatusLineRange(text);
  if (range === null) return null;
  const lineEnding = text.includes("\r\n") ? "\r\n" : "\n";
  let removalStart = range.start;
  let removalEnd = range.end;
  const precedingSeparator = new RegExp(`(?:${lineEnding})[ \\t]*(?:${lineEnding})$`).exec(text.slice(0, range.start));
  if (precedingSeparator !== null) removalStart -= precedingSeparator[0].length;
  else {
    const followingSeparator = new RegExp(`^(?:${lineEnding})[ \\t]*(?:${lineEnding})`).exec(text.slice(range.end));
    if (followingSeparator !== null) removalEnd += followingSeparator[0].length;
  }
  const withoutStatus = `${text.slice(0, removalStart)}${text.slice(removalEnd)}`;
  const heading = /^#(?!#)\s+.+$/m.exec(withoutStatus);
  if (heading === null || heading.index === undefined) return null;
  const insertAt = heading.index + heading[0].length;
  return `${withoutStatus.slice(0, insertAt)}${lineEnding}${lineEnding}${statusLine}${withoutStatus.slice(insertAt)}`;
}

const MARKDOWN_PARSER: DocumentParser = {
  profileName: markdownProfile.name,
  parse: (source, documentId) => parseDocument(source, { documentId, profile: markdownProfile }),
};

function compileRenownMarkdown(text: string, path: string): string | null {
  const outcome = compileWithMap(text, path, MARKDOWN_PARSER);
  if (!outcome.ok) return null;
  if (!text.startsWith("#!")) return outcome.output;
  const firstLineEnd = outcome.output.indexOf("\n");
  return firstLineEnd === -1 ? "" : outcome.output.slice(firstLineEnd + 1);
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

export function renderStatusLine(entry: MaturityRegistryEntry, extension: ".rn" | ".md"): string {
  const { suite } = entry.evidence;
  const measured = entry["measured-at"];
  if (extension === ".rn") {
    return `{<Status: ${entry.level} — {<survey suite: ${suite.pass} pass / ${suite.fail} fail / ${suite.skip} skip; gates: ${entry.evidence.gates.length}; consumers: ${entry.evidence.consumers.length}; README ${entry.evidence.readme ? "present" : "absent"}.>} measured ${measured.time} at ${measured.commit}. ^maturity ^status-line>}`;
  }
  return `**Status:** ${entry.level} — survey suite ${suite.pass} pass / ${suite.fail} fail / ${suite.skip} skip; ${plural(entry.evidence.gates.length, "gate")}; ${plural(entry.evidence.consumers.length, "consumer")}; README ${entry.evidence.readme ? "present" : "absent"} in survey, measured ${measured.time} at ${measured.commit}.`;
}

function registryEntryFromSurvey(row: RefreshSurveyRow, previous: MaturityRegistryEntry | undefined): MaturityRegistryEntry {
  return {
    path: row.path,
    level: row.level,
    evidence: {
      suite: {
        pass: row.suite.pass,
        fail: row.suite.fail,
        skip: row.suite.skip,
        seconds: row.suite.seconds,
        command: row.suite.command,
      },
      gates: [...row.gates],
      consumers: [...row.consumers],
      readme: row.readme,
    },
    "survey-row": row.path,
    "measured-at": { ...row.measuredAt },
    "one-fact-that-moves-it-up": row.moveUp,
    ...(previous?.["status-line"] === undefined ? {} : { "status-line": previous["status-line"] }),
    ...(previous?.["freshness-excludes"] === undefined ? {} : { "freshness-excludes": previous["freshness-excludes"] }),
  };
}

function diffLines(text: string): string[] {
  if (text === "") return [];
  return (text.endsWith("\n") ? text.slice(0, -1) : text).split("\n");
}

function renderDiff(path: string, before: string, after: string): string {
  if (before === after) return "";
  const beforeLines = diffLines(before);
  const afterLines = diffLines(after);
  return [
    `diff --git a/${path} b/${path}`,
    `--- a/${path}`,
    `+++ b/${path}`,
    `@@ -1,${beforeLines.length} +1,${afterLines.length} @@`,
    ...beforeLines.map((line) => `-${line}`),
    ...afterLines.map((line) => `+${line}`),
    "",
  ].join("\n");
}

function resolveProjectFile(root: string, path: string): string | null {
  if (path.length === 0 || isAbsolute(path)) return null;
  const absolute = resolve(root, path);
  const fromRoot = relative(root, absolute);
  if (fromRoot === "" || fromRoot === ".." || fromRoot.startsWith(`..${process.platform === "win32" ? "\\" : "/"}`)) return null;
  return absolute;
}

function refresh(root: string, surveyPath: string, writeChanges: boolean, output: (text: string) => void): number {
  let surveyValue: unknown;
  let registryValue: unknown;
  try {
    surveyValue = readJson(surveyPath);
  } catch (error) {
    output(`invalid-survey\t${surveyPath}\t${error instanceof Error ? error.message : String(error)}\n`);
    return 1;
  }
  try {
    registryValue = readJson(join(root, "maturity.json"));
  } catch (error) {
    output(`invalid-registry\tmaturity.json\t${error instanceof Error ? error.message : String(error)}\n`);
    return 1;
  }
  const survey = parseRefreshSurvey(surveyValue);
  const registry = parseRegistry(registryValue);
  if (survey === null) {
    output(`invalid-survey\t${surveyPath}\texpected rows with complete registry evidence\n`);
    return 1;
  }
  if (registry === null || !isRecord(registryValue)) {
    output("invalid-registry\tmaturity.json\texpected a valid maturity registry\n");
    return 1;
  }

  const previousByPath = new Map(registry.projects.map((entry) => [entry.path, entry]));
  const projects = survey.rows.map((row) => registryEntryFromSurvey(row, previousByPath.get(row.path)));
  const nextRegistry = { ...registryValue, projects };
  const changes = new Map<string, { absolute: string; before: string; after: string }>();
  const registryAbsolute = join(root, "maturity.json");
  const registryBefore = readFileSync(registryAbsolute, "utf8");
  const registryAfter = `${JSON.stringify(nextRegistry, null, 2)}\n`;
  if (registryBefore !== registryAfter) {
    changes.set("maturity.json", { absolute: registryAbsolute, before: registryBefore, after: registryAfter });
  }

  for (const [index, row] of survey.rows.entries()) {
    const entry = projects[index]!;
    if (entry["status-line"] !== undefined) continue;
    const readmePath = expectedReadme(row);
    const absolute = resolveProjectFile(root, readmePath);
    if (absolute === null || !existsSync(absolute)) {
      output(`missing-readme\t${row.path}\t${readmePath}\n`);
      return 1;
    }
    const before = readFileSync(absolute, "utf8");
    const extension = extname(readmePath) === ".rn" ? ".rn" : ".md";
    let after = replaceStatusLine(before, renderStatusLine(entry, extension), extension);
    if (extension === ".md" && (row.path.startsWith("packages/") || row.path.startsWith("products/"))) {
      const renownPath = `${row.path}/README.rn`;
      const renownAbsolute = resolveProjectFile(root, renownPath);
      if (renownAbsolute !== null && existsSync(renownAbsolute)) {
        const renownBefore = readFileSync(renownAbsolute, "utf8");
        const renownStatus = `{<${renderStatusLine(entry, ".md")} ^maturity ^status-line>}`;
        const renownAfter = moveRenownStatusLineFirst(renownBefore, renownStatus);
        if (renownAfter === null) {
          output(`invalid-readme\t${row.path}\t${renownPath} has no replaceable Status projection\n`);
          return 1;
        }
        after = compileRenownMarkdown(renownAfter, renownPath);
        if (after === null) {
          output(`invalid-readme\t${row.path}\t${renownPath} does not compile as Renown markdown\n`);
          return 1;
        }
        if (renownBefore !== renownAfter) {
          changes.set(renownPath, { absolute: renownAbsolute, before: renownBefore, after: renownAfter });
        }
      }
    }
    if (after === null) {
      output(`invalid-readme\t${row.path}\t${readmePath} has no replaceable Status projection\n`);
      return 1;
    }
    if (before !== after) changes.set(readmePath, { absolute, before, after });
  }

  if (!writeChanges) {
    if (changes.size === 0) output(`maturity refresh: CLEAN (${projects.length} projects)\n`);
    else for (const [path, change] of changes) output(renderDiff(path, change.before, change.after));
    return 0;
  }
  for (const change of changes.values()) writeFileSync(change.absolute, change.after, "utf8");
  output(`maturity refresh: WROTE (${projects.length} projects, ${changes.size} files)\n`);
  return 0;
}

function load(root: string, registryPath?: string, surveyPath?: string): {
  survey: Survey | null;
  registry: MaturityRegistry | null;
  issues: MaturityIssue[];
} {
  const issues: MaturityIssue[] = [];
  let survey: Survey | null = null;
  let registry: MaturityRegistry | null = null;
  try {
    survey = parseSurvey(readJson(surveyPath ?? join(root, "reviews/clean-main/maturity-survey.json")));
  } catch (error) {
    issues.push({ kind: "invalid-survey", path: "reviews/clean-main/maturity-survey.json", detail: error instanceof Error ? error.message : String(error) });
  }
  if (survey === null && !issues.some((issue) => issue.kind === "invalid-survey")) {
    issues.push({ kind: "invalid-survey", path: "reviews/clean-main/maturity-survey.json", detail: "expected an object with rows" });
  }
  try {
    registry = parseRegistry(readJson(registryPath ?? join(root, "maturity.json")));
  } catch (error) {
    issues.push({ kind: "invalid-registry", path: "maturity.json", detail: error instanceof Error ? error.message : String(error) });
  }
  if (registry === null && !issues.some((issue) => issue.kind === "invalid-registry")) {
    issues.push({ kind: "invalid-registry", path: "maturity.json", detail: "expected an object with projects" });
  }
  return { survey, registry, issues };
}

function inspect(root: string, registryPath?: string, surveyPath?: string): {
  issues: MaturityIssue[];
  report: MaturityReportRow[];
} {
  const loaded = load(root, registryPath, surveyPath);
  const issues = [...loaded.issues];
  if (loaded.survey === null || loaded.registry === null) return { issues, report: [] };

  const surveyByPath = new Map(loaded.survey.rows.map((row) => [row.path, row]));
  const entryByPath = new Map<string, MaturityRegistryEntry>();
  for (const entry of loaded.registry.projects) {
    if (entryByPath.has(entry.path)) {
      issues.push({ kind: "duplicate-entry", path: entry.path, detail: "maturity.json contains the path more than once" });
      continue;
    }
    entryByPath.set(entry.path, entry);
    if (entry["survey-row"] === "" || !surveyByPath.has(entry["survey-row"])) {
      issues.push({ kind: "missing-survey-row", path: entry.path, detail: entry["survey-row"] || "empty citation" });
    }
  }

  const report: MaturityReportRow[] = [];
  for (const row of loaded.survey.rows) {
    const entry = entryByPath.get(row.path);
    if (entry === undefined) {
      issues.push({ kind: "missing-entry", path: row.path, detail: "surveyed path has no maturity.json entry" });
      report.push({ path: row.path, level: "missing", staleness: "unknown" });
      continue;
    }

    const readmePath = expectedReadme(row);
    const absoluteReadme = resolve(root, readmePath);
    if (!existsSync(absoluteReadme)) {
      issues.push({ kind: "missing-readme", path: row.path, detail: readmePath });
    } else {
      const extension = extname(readmePath) === ".rn" ? ".rn" : ".md";
      if (entry["status-line"] === undefined) {
        const actual = statusLineFromReadme(readFileSync(absoluteReadme, "utf8"), extension);
        const expected = renderStatusLine(entry, extension);
        if (actual !== expected) {
          issues.push({
            kind: "status-disagreement",
            path: row.path,
            detail: `${readmePath} does not match the ${entry.level} registry projection`,
          });
        }
      }
    }

    const latestCommit = latestProjectCommit(root, row.path, entry["freshness-excludes"]);
    const staleness = freshness(root, latestCommit, entry["measured-at"].commit);
    if (staleness !== "fresh") {
      const configuredExclusions = entry["freshness-excludes"]?.pathspecs.join(", ");
      issues.push({
        kind: "stale",
        path: row.path,
        detail: `${entry["measured-at"].commit} measured; ${latestCommit === undefined ? "unknown project revision" : latestCommit ?? "no applicable project revision"} latest excluding README.rn and README.md${configuredExclusions === undefined ? "" : ` plus ${configuredExclusions}`}`,
      });
    }
    report.push({
      path: row.path,
      level: entry.level,
      staleness,
      measuredCommit: entry["measured-at"].commit,
      ...(latestCommit === undefined ? {} : { latestCommit }),
      ...(entry["freshness-excludes"] === undefined ? {} : { freshnessExcludes: entry["freshness-excludes"] }),
    });
  }

  issues.sort((left, right) => left.path.localeCompare(right.path) || left.kind.localeCompare(right.kind));
  report.sort((left, right) => left.path.localeCompare(right.path));
  return { issues, report };
}

export function checkMaturity(root: string, options: Pick<RunOptions, "registryPath" | "surveyPath"> = {}): readonly MaturityIssue[] {
  return inspect(root, options.registryPath, options.surveyPath).issues;
}

type ParsedArgv =
  | { readonly command: "check"; readonly report: boolean }
  | { readonly command: "refresh"; readonly surveyPath: string; readonly write: boolean };

function parseArgv(argv: readonly string[]): ParsedArgv | null {
  if (argv[0] === "check") {
    if (argv.length === 1) return { command: "check", report: false };
    if (argv.length === 2 && argv[1] === "--report") return { command: "check", report: true };
    return null;
  }
  if (argv[0] !== "refresh") return null;
  let surveyPath: string | undefined;
  let write = false;
  for (let index = 1; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--write" && !write) {
      write = true;
      continue;
    }
    if (argument === "--survey" && surveyPath === undefined && index + 1 < argv.length) {
      surveyPath = argv[index + 1];
      index += 1;
      continue;
    }
    return null;
  }
  return surveyPath === undefined ? null : { command: "refresh", surveyPath, write };
}

export async function run(argv: readonly string[], options: RunOptions = {}): Promise<number> {
  const output = options.write ?? ((text: string) => { process.stdout.write(text); });
  if (argv.includes("--help") || argv.includes("-h")) {
    output(USAGE);
    return 0;
  }
  const parsed = parseArgv(argv);
  if (parsed === null) {
    output(USAGE);
    return 2;
  }

  const root = options.root ?? REPO_ROOT;
  if (parsed.command === "refresh") {
    const surveyPath = isAbsolute(parsed.surveyPath) ? parsed.surveyPath : resolve(root, parsed.surveyPath);
    return refresh(root, surveyPath, parsed.write, output);
  }
  const result = inspect(root, options.registryPath, options.surveyPath);
  if (parsed.report) {
    for (const row of result.report) {
      const latest = row.latestCommit === undefined ? "unknown" : row.latestCommit ?? "none";
      output(`${row.path}\t${row.level}\t${row.staleness}\tmeasured-at=${row.measuredCommit ?? "unknown"}\tlatest-without-readmes=${latest}\tfreshness-excludes=${row.freshnessExcludes?.pathspecs.join(",") ?? "none"}\tfreshness-reason=${row.freshnessExcludes?.reason ?? "none"}\n`);
    }
    return 0;
  }
  if (result.issues.length === 0) {
    output(`maturity check: PASS (${result.report.length} projects)\n`);
    return 0;
  }
  for (const issue of result.issues) output(`${issue.kind}\t${issue.path}\t${issue.detail}\n`);
  return 1;
}

if (import.meta.main) process.exitCode = await run(Bun.argv.slice(2));
