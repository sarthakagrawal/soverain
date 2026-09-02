import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { buildViewer } from "./build-viewer.ts";

const dirs: string[] = [];
function scratchDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "soverain-design-questions-viewer-"));
  dirs.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function questionRecord(fields: {
  id: string;
  kind?: string;
  status?: string;
  phase?: string;
  title?: string;
  question?: string;
  recommendation?: string;
  defaultIfUnanswered?: string;
  answer?: string;
}): string {
  const f = {
    kind: "question",
    status: "open",
    phase: "Test phase (2026-02-02)",
    title: "Title",
    question: "Question text",
    recommendation: "Do the thing.",
    defaultIfUnanswered: "Nothing happens; cheapest to reverse.",
    answer: "",
    ...fields,
  };
  return [
    "{<record: design-question",
    "schema: soverain/design-question@1",
    `id: ${f.id}`,
    `kind: ${f.kind}`,
    `status: ${f.status}`,
    `phase: ${f.phase}`,
    `title: ${f.title}`,
    `question: ${f.question}`,
    "whyFundamental: because it just is.",
    "options: none — free prose",
    `recommendation: ${f.recommendation}`,
    `defaultIfUnanswered: ${f.defaultIfUnanswered}`,
    "unblocks: nothing.",
    `answer: ${f.answer}`,
    "^design-question>}",
    "",
  ].join("\n");
}

function candidateRecord(fields: { id: string; qid: string; status: string; relation: string; draft: string; quote: string; score: string }): string {
  return [
    "{<record: candidate-answer",
    "schema: soverain/candidate-answer@1",
    `id: ${fields.id}`,
    `question: ${fields.qid}`,
    `question-status: ${fields.status}`,
    `relation: ${fields.relation}`,
    `draft: ${fields.draft}`,
    `quote: ${fields.quote}`,
    `score: ${fields.score}`,
    "^candidate-answer ^bears-on>}",
    "",
  ].join("\n");
}

function setup(records: Record<string, string>, candidates?: Record<string, string>): string {
  const questionsDir = scratchDir();
  for (const [id, text] of Object.entries(records)) writeFileSync(join(questionsDir, `${id}.rn`), text, "utf8");
  if (candidates) {
    const candidatesDir = join(questionsDir, "candidates");
    mkdirSync(candidatesDir, { recursive: true });
    for (const [qid, text] of Object.entries(candidates)) writeFileSync(join(candidatesDir, `${qid}.rn`), text, "utf8");
  }
  return questionsDir;
}

describe("design-questions/build-viewer", () => {
  test("is byte-deterministic across repeated builds of the same input", () => {
    const questionsDir = setup({
      "q-one": questionRecord({ id: "q-one" }),
      "q-two": questionRecord({ id: "q-two", status: "answered", answer: "yes — (Sarthak, 2026-01-01) fine." }),
    });
    const first = buildViewer(questionsDir);
    const second = buildViewer(questionsDir);
    expect(second.html).toBe(first.html);
  });

  test("embeds every valid record verbatim and skips a FORMAT.rn-style template", () => {
    const template = [
      "{<record: design-question",
      "id: <kebab-case, = filename without .rn>",
      "kind: question | physical-ask | sign-off",
      "status: open | answered | done",
      "answer:",
      "^design-question>}",
      "",
    ].join("\n");
    const qOneText = questionRecord({ id: "q-one", question: "A distinctive marker sentence lives right here." });
    const questionsDir = setup({ "q-one": qOneText, FORMAT: template });
    const result = buildViewer(questionsDir);
    expect(result.recordCount).toBe(1);
    expect(result.html).toContain('data-file="q-one.rn"');
    expect(result.html).toContain(qOneText.trimEnd());
    expect(result.html).not.toContain('data-file="FORMAT.rn"');
  });

  test("embeds every candidate-answer record verbatim, including multiple records in one file", () => {
    const questionsDir = setup(
      { "q-one": questionRecord({ id: "q-one", status: "answered", answer: "yes — (Sarthak, 2026-01-01) fine." }) },
      {
        "q-one": [
          candidateRecord({ id: "q-one--draft--1", qid: "q-one", status: "answered", relation: "corroborates", draft: "draft.md:1", quote: "First distinctive sentence.", score: "0.50" }),
          candidateRecord({ id: "q-one--draft--9", qid: "q-one", status: "answered", relation: "corroborates", draft: "draft.md:9", quote: "Second distinctive sentence.", score: "0.40" }),
        ].join("\n"),
      },
    );
    const result = buildViewer(questionsDir);
    expect(result.candidateFileCount).toBe(1);
    expect(result.html).toContain('data-kind="candidate-answers"');
    expect(result.html).toContain('data-file="candidates/q-one.rn"');
    expect(result.html).toContain("First distinctive sentence.");
    expect(result.html).toContain("Second distinctive sentence.");
    // anchored to line-start so the parser script's own regex *source* (which
    // contains the same substring after a backslash, mid-line) is not counted
    expect((result.html.match(/^\{<record: candidate-answer/gm) ?? []).length).toBe(2);
  });

  test("regression: the client parser recognizes a record whose close carries extra rags, not just bare ^design-question>}", () => {
    // real fixture: w4-renown-dependency-promise-scope.rn closes with
    // "^design-question ^answered ^narrow-reading ^relayed-verbatim>}" — the
    // hand-authored page's own parser regex required an exact bare close and
    // silently dropped that record from the rendered queue despite embedding
    // its bytes. Extract just `parseRecord` from the built page (no DOM
    // needed) and call it directly against a decorated-close sample.
    const questionsDir = setup({ "q-one": questionRecord({ id: "q-one" }) });
    const { html } = buildViewer(questionsDir);
    const keysMatch = /var KEYS = \[[^\]]*\];/.exec(html);
    const fnMatch = /function parseRecord\(text\) \{[\s\S]*?\n {2}\}/.exec(html);
    expect(keysMatch).not.toBeNull();
    expect(fnMatch).not.toBeNull();
    const parseRecord = new Function(
      `${(keysMatch as RegExpExecArray)[0]}\nreturn (${(fnMatch as RegExpExecArray)[0]});`,
    )() as (text: string) => Record<string, string> | null;
    const decorated =
      "{<record: design-question\nschema: soverain/design-question@1\nid: w4-renown-dependency-promise-scope\nkind: question\nstatus: answered\nanswer: yes.\n^design-question ^answered ^narrow-reading ^relayed-verbatim>}";
    const parsed = parseRecord(decorated);
    expect(parsed).not.toBeNull();
    expect(parsed?.id).toBe("w4-renown-dependency-promise-scope");
    const bare = "{<record: design-question\nid: q-one\nkind: question\nstatus: open\n^design-question>}";
    expect(parseRecord(bare)?.id).toBe("q-one");
  });

  test("refuses to embed content containing a literal </script (would truncate the page)", () => {
    const questionsDir = setup({
      "q-one": questionRecord({ id: "q-one", question: "This text carries a literal </script> tag inside it." }),
    });
    expect(() => buildViewer(questionsDir)).toThrow();
  });

  test("every <script tag has exactly one matching literal </script> close (structural, corpus-independent)", () => {
    const questionsDir = setup(
      { "q-one": questionRecord({ id: "q-one" }) },
      { "q-one": candidateRecord({ id: "q-one--draft--1", qid: "q-one", status: "open", relation: "answers", draft: "draft.md:1", quote: "A sentence.", score: "0.50" }) },
    );
    const { html } = buildViewer(questionsDir);
    const opens = (html.match(/<script\b/gi) ?? []).length;
    const closes = (html.match(/<\/script>/gi) ?? []).length;
    expect(opens).toBeGreaterThan(0);
    expect(opens).toBe(closes);
  });

  test("the parser <script> at the bottom is syntactically valid JavaScript", () => {
    const questionsDir = setup({ "q-one": questionRecord({ id: "q-one" }) });
    const { html } = buildViewer(questionsDir);
    const match = /<script>\n([\s\S]*?)\n<\/script>/.exec(html);
    expect(match).not.toBeNull();
    const body = match ? (match[1] as string) : "";
    expect(() => new Function(body)).not.toThrow();
  });

  test("is Artifact-publishable: no <!DOCTYPE>, <html>, <head>, or <body> tags, and is theme-aware", () => {
    const questionsDir = setup({ "q-one": questionRecord({ id: "q-one" }) });
    const { html } = buildViewer(questionsDir);
    expect(html).not.toMatch(/<!doctype/i);
    expect(html).not.toMatch(/<html[\s>]/i);
    expect(html).not.toMatch(/<head[\s>]/i);
    expect(html).not.toMatch(/<body[\s>]/i);
    expect(html).toContain('@media (prefers-color-scheme: dark)');
    expect(html).toContain(':root[data-theme="dark"]');
    expect(html).toContain("fonts.googleapis.com");
  });

  test("adds a 'default in effect since' data entry only for open records, using the phase-date fallback when ungit", () => {
    const questionsDir = setup({
      "q-open": questionRecord({ id: "q-open", status: "open", phase: "Some phase (2026-04-09)" }),
      "q-answered": questionRecord({ id: "q-answered", status: "answered", answer: "yes — (Sarthak, 2026-01-01) fine.", phase: "Some phase (2026-04-09)" }),
    });
    const { html } = buildViewer(questionsDir);
    const match = /id="effective-since-data">([^<]*)<\/script>/.exec(html);
    expect(match).not.toBeNull();
    const data = JSON.parse(match ? (match[1] as string) : "{}") as Record<string, string>;
    expect(data["q-open"]).toBe("2026-04-09");
    expect(data["q-answered"]).toBeUndefined();
  });

  test("'in effect since' uses git history over the phase fallback when the file is committed", () => {
    const repo = scratchDir();
    const KEPT = new Set(["GIT_EXEC_PATH"]);
    function hermeticEnv(extra: Record<string, string>): Record<string, string> {
      const env: Record<string, string> = {};
      for (const [key, value] of Object.entries(process.env)) {
        if (value === undefined) continue;
        if (key.startsWith("GIT_") && !KEPT.has(key)) continue;
        env[key] = value;
      }
      return { ...env, ...extra };
    }
    function git(args: readonly string[], extra?: Record<string, string>): void {
      const result = spawnSync("git", [...args], { cwd: repo, encoding: "utf8", ...(extra ? { env: hermeticEnv(extra) } : {}) });
      if (result.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${result.stderr || result.stdout}`);
    }
    git(["init", "-q"]);
    git(["config", "user.email", "test@example.com"]);
    git(["config", "user.name", "Test"]);
    writeFileSync(join(repo, "q-dated.rn"), questionRecord({ id: "q-dated", phase: "Wrong fallback date (1999-01-01)" }), "utf8");
    git(["add", "."]);
    git(["-c", "commit.gpgsign=false", "commit", "-q", "-m", "add q-dated"], {
      GIT_AUTHOR_DATE: "2026-06-20T09:00:00",
      GIT_COMMITTER_DATE: "2026-06-20T09:00:00",
      GIT_AUTHOR_NAME: "Test",
      GIT_AUTHOR_EMAIL: "test@example.com",
      GIT_COMMITTER_NAME: "Test",
      GIT_COMMITTER_EMAIL: "test@example.com",
    });
    const { html } = buildViewer(repo);
    const match = /id="effective-since-data">([^<]*)<\/script>/.exec(html);
    const data = JSON.parse(match ? (match[1] as string) : "{}") as Record<string, string>;
    expect(data["q-dated"]).toBe("2026-06-20");
  });

  test("builds a valid (if sparse) page from a directory with no candidates and no records", () => {
    const questionsDir = scratchDir();
    const result = buildViewer(questionsDir);
    expect(result.recordCount).toBe(0);
    expect(result.candidateFileCount).toBe(0);
    expect(result.html).toContain("<title>Soverain Design Questions</title>");
    expect(() => new Function((/<script>\n([\s\S]*?)\n<\/script>/.exec(result.html) as RegExpExecArray)[1] as string)).not.toThrow();
  });
});
