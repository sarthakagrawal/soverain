import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { run } from "../src/rulings-from-drafts.ts";

const dirs: string[] = [];
function scratchDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "soverain-fleet-rulings-"));
  dirs.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

async function capture(fn: () => Promise<number>): Promise<{ code: number; out: string; err: string }> {
  const originalOut = process.stdout.write.bind(process.stdout);
  const originalErr = process.stderr.write.bind(process.stderr);
  let out = "";
  let err = "";
  process.stdout.write = ((chunk: string | Uint8Array) => {
    out += typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8");
    return true;
  }) as typeof process.stdout.write;
  process.stderr.write = ((chunk: string | Uint8Array) => {
    err += typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8");
    return true;
  }) as typeof process.stderr.write;
  try {
    const code = await fn();
    return { code, out, err };
  } finally {
    process.stdout.write = originalOut;
    process.stderr.write = originalErr;
  }
}

function record(fields: {
  id: string;
  kind?: string;
  status?: string;
  title?: string;
  question?: string;
  options?: string;
  recommendation?: string;
  answer?: string;
}): string {
  const f = {
    kind: "question",
    status: "open",
    title: "Title",
    question: "Question text",
    options: "none — free prose",
    recommendation: "Do the thing.",
    answer: "",
    ...fields,
  };
  return [
    "{<record: design-question",
    "schema: soverain/design-question@1",
    `id: ${f.id}`,
    `kind: ${f.kind}`,
    `status: ${f.status}`,
    "phase: Test phase (2026-01-01)",
    `title: ${f.title}`,
    `question: ${f.question}`,
    "whyFundamental: because it just is.",
    `options: ${f.options}`,
    `recommendation: ${f.recommendation}`,
    "defaultIfUnanswered: Nothing happens; cheapest to reverse.",
    "unblocks: nothing.",
    `answer: ${f.answer}`,
    "^design-question>}",
    "",
  ].join("\n");
}

function setup(records: Record<string, string>): { root: string; questionsDir: string } {
  const root = scratchDir();
  const questionsDir = join(root, "design-questions");
  mkdirSync(questionsDir, { recursive: true });
  for (const [id, text] of Object.entries(records)) writeFileSync(join(questionsDir, `${id}.rn`), text, "utf8");
  return { root, questionsDir };
}

function writeDraft(root: string, name: string, text: string): string {
  const path = join(root, name);
  writeFileSync(path, text, "utf8");
  return path;
}

const WIDGET = {
  id: "widget-brake",
  title: "Should the widget spin freely?",
  question: "Should the widget spin freely without a brake mechanism?",
  recommendation: "Free spin — bearings are cheap and reversible.",
};
const WIDGET_SENTENCE = "The widget should spin freely without a brake because bearings are cheap and easily reversible.";

describe("fleet rulings-from-drafts", () => {
  test("usage: no drafts given exits 2 with usage on stderr", async () => {
    const { code, err } = await capture(() => run([]));
    expect(code).toBe(2);
    expect(err).toContain("usage");
  });

  test("--help exits 0 and prints usage without requiring a draft", async () => {
    const { code, out } = await capture(() => run(["--help"]));
    expect(code).toBe(0);
    expect(out).toContain("rulings-from-drafts");
  });

  test("rejects an unknown flag with exit 2", async () => {
    const { questionsDir, root } = setup({});
    const draft = writeDraft(root, "draft.md", "Hello there.\n");
    const { code } = await capture(() => run(["--bogus", "--questions", questionsDir, draft]));
    expect(code).toBe(2);
  });

  test("rejects an out-of-range --threshold", async () => {
    const { questionsDir, root } = setup({});
    const draft = writeDraft(root, "draft.md", "Hello there.\n");
    const { code, err } = await capture(() => run(["--questions", questionsDir, "--threshold", "1.5", draft]));
    expect(code).toBe(2);
    expect(err).toContain("--threshold");
  });

  test("errors when the --questions directory is missing", async () => {
    const root = scratchDir();
    const draft = writeDraft(root, "draft.md", "Hello there.\n");
    const { code, err } = await capture(() => run(["--questions", join(root, "nope"), draft]));
    expect(code).toBe(2);
    expect(err).toContain("not found");
  });

  test("errors when a draft file is missing", async () => {
    const { questionsDir, root } = setup({ "widget-brake": record(WIDGET) });
    const { code, err } = await capture(() => run(["--questions", questionsDir, join(root, "missing.md")]));
    expect(code).toBe(2);
    expect(err).toContain("draft not found");
  });

  test("dry run (no --write) reports a match but writes nothing to disk", async () => {
    const { questionsDir, root } = setup({ "widget-brake": record(WIDGET) });
    const draft = writeDraft(root, "draft.md", `Some unrelated preamble sentence about nothing in particular.\n\n${WIDGET_SENTENCE}\n`);
    const { code, out } = await capture(() => run(["--questions", questionsDir, draft]));
    expect(code).toBe(0);
    expect(out).toContain("widget-brake");
    expect(out).toContain("answers");
    expect(out).toContain("dry run");
    expect(() => readFileSync(join(questionsDir, "candidates", "widget-brake.rn"), "utf8")).toThrow();
  });

  test("--write persists a candidate-answer record shaped per soverain/candidate-answer@1", async () => {
    const { questionsDir, root } = setup({ "widget-brake": record(WIDGET) });
    const draft = writeDraft(root, "draft.md", `${WIDGET_SENTENCE}\n`);
    const { code } = await capture(() => run(["--questions", questionsDir, "--write", draft]));
    expect(code).toBe(0);
    const file = readFileSync(join(questionsDir, "candidates", "widget-brake.rn"), "utf8");
    expect(file).toContain("{<record: candidate-answer");
    expect(file).toContain("schema: soverain/candidate-answer@1");
    expect(file).toContain("id: widget-brake--draft--1");
    expect(file).toContain("question: widget-brake");
    expect(file).toContain("question-status: open");
    expect(file).toContain("relation: answers");
    expect(file).toContain(`draft: ${draft}:1`);
    expect(file).toContain(`quote: ${WIDGET_SENTENCE}`);
    expect(file).toMatch(/score: 0\.\d\d/);
    expect(file).toContain("^candidate-answer ^bears-on>}");
    expect(file).toContain("provenance: derived");
    expect(file).toContain("^print ^derived>}");
  });

  test("relation is 'answers' for an open record and 'corroborates' for an answered one", async () => {
    const { questionsDir, root } = setup({
      "widget-brake-open": record({ ...WIDGET, id: "widget-brake-open", status: "open" }),
      "widget-brake-answered": record({
        ...WIDGET,
        id: "widget-brake-answered",
        status: "answered",
        answer: "yes — (Sarthak, 2026-01-02) free spin.",
      }),
    });
    const draft = writeDraft(root, "draft.md", `${WIDGET_SENTENCE}\n`);
    const { code } = await capture(() => run(["--questions", questionsDir, "--write", draft]));
    expect(code).toBe(0);

    const openFile = readFileSync(join(questionsDir, "candidates", "widget-brake-open.rn"), "utf8");
    expect(openFile).toContain("relation: answers");
    expect(openFile).toContain("question-status: open");

    const answeredFile = readFileSync(join(questionsDir, "candidates", "widget-brake-answered.rn"), "utf8");
    expect(answeredFile).toContain("relation: corroborates");
    expect(answeredFile).toContain("question-status: answered");
  });

  test("never modifies the original design-question record file", async () => {
    const text = record(WIDGET);
    const { questionsDir, root } = setup({ "widget-brake": text });
    const draft = writeDraft(root, "draft.md", `${WIDGET_SENTENCE}\n`);
    await capture(() => run(["--questions", questionsDir, "--write", draft]));
    expect(readFileSync(join(questionsDir, "widget-brake.rn"), "utf8")).toBe(text);
  });

  test("dedupes on draft+line across repeated --write runs (idempotent, append-only)", async () => {
    const { questionsDir, root } = setup({ "widget-brake": record(WIDGET) });
    const draft = writeDraft(root, "draft.md", `${WIDGET_SENTENCE}\n`);
    await capture(() => run(["--questions", questionsDir, "--write", draft]));
    const first = readFileSync(join(questionsDir, "candidates", "widget-brake.rn"), "utf8");
    await capture(() => run(["--questions", questionsDir, "--write", draft]));
    const second = readFileSync(join(questionsDir, "candidates", "widget-brake.rn"), "utf8");
    expect(second).toBe(first);
    expect(second.match(/\{<record: candidate-answer/g)?.length ?? 0).toBe(1);
  });

  test("appending a second draft's candidate preserves the first run's bytes untouched", async () => {
    const { questionsDir, root } = setup({ "widget-brake": record(WIDGET) });
    const draftA = writeDraft(root, "draft-a.md", `${WIDGET_SENTENCE}\n`);
    await capture(() => run(["--questions", questionsDir, "--write", draftA]));
    const afterA = readFileSync(join(questionsDir, "candidates", "widget-brake.rn"), "utf8");
    const draftB = writeDraft(root, "draft-b.md", "The widget spins freely without any brake and its bearings are cheap and reversible indeed.\n");
    await capture(() => run(["--questions", questionsDir, "--write", draftB]));
    const afterB = readFileSync(join(questionsDir, "candidates", "widget-brake.rn"), "utf8");
    expect(afterB.startsWith(afterA)).toBe(true);
    expect(afterB.match(/\{<record: candidate-answer/g)?.length ?? 0).toBe(2);
  });

  test("respects --top: keeps only the highest-scoring sentences per record", async () => {
    const { questionsDir, root } = setup({ "widget-brake": record(WIDGET) });
    const draft = writeDraft(
      root,
      "draft.md",
      "The widget should spin freely without a brake because bearings are cheap and reversible.\n" +
        "A freely spinning widget with cheap reversible bearings and no brake is what this widget needs.\n" +
        "Bearings that are cheap and reversible let the widget spin freely without any brake at all.\n",
    );
    const { out } = await capture(() => run(["--questions", questionsDir, "--top", "1", "--json", draft]));
    const parsed = JSON.parse(out) as { candidates: { qid: string }[] };
    expect(parsed.candidates.length).toBe(1);
  });

  test("folds an internal line-wrap to one space; a same-line sentence stays byte-identical", async () => {
    const { questionsDir, root } = setup({ "widget-brake": record(WIDGET) });
    const draft = writeDraft(root, "draft.md", "The widget should spin freely without a brake\nbecause bearings are cheap and reversible.\n");
    const { out } = await capture(() => run(["--questions", questionsDir, "--json", draft]));
    const parsed = JSON.parse(out) as { candidates: { quote: string; line: number }[] };
    expect(parsed.candidates.length).toBeGreaterThan(0);
    const hit = parsed.candidates[0] as { quote: string; line: number };
    expect(hit.quote).not.toContain("\n");
    expect(hit.quote).toBe("The widget should spin freely without a brake because bearings are cheap and reversible.");
    expect(hit.line).toBe(1);
  });

  test("does not mine sentences inside fenced code blocks", async () => {
    const { questionsDir, root } = setup({ "widget-brake": record(WIDGET) });
    const draft = writeDraft(
      root,
      "draft.md",
      "```\nwidget spin freely brake bearings cheap reversible widget spin freely brake bearings cheap reversible.\n```\n\nNothing about any of that here.\n",
    );
    const { out } = await capture(() => run(["--questions", questionsDir, "--json", draft]));
    const parsed = JSON.parse(out) as { candidates: unknown[] };
    expect(parsed.candidates.length).toBe(0);
  });

  test("a sentence right after a closed fence is not glued to the fence marker", async () => {
    const { questionsDir, root } = setup({ "widget-brake": record(WIDGET) });
    const draft = writeDraft(
      root,
      "draft.md",
      "```\ncode line one\ncode line two\n```\n" + `${WIDGET_SENTENCE}\n`,
    );
    const { out } = await capture(() => run(["--questions", questionsDir, "--json", draft]));
    const parsed = JSON.parse(out) as { candidates: { quote: string }[] };
    expect(parsed.candidates.length).toBe(1);
    expect(parsed.candidates[0]?.quote).toBe(WIDGET_SENTENCE);
    expect(parsed.candidates[0]?.quote.startsWith("`")).toBe(false);
  });

  test("no match below threshold produces zero candidates", async () => {
    const { questionsDir, root } = setup({
      "unrelated-topic": record({
        id: "unrelated-topic",
        title: "Completely unrelated matter",
        question: "Is the sky a particular shade on Tuesdays specifically",
        recommendation: "No special rule applies on Tuesdays.",
      }),
    });
    const draft = writeDraft(root, "draft.md", `${WIDGET_SENTENCE}\n`);
    const { out } = await capture(() => run(["--questions", questionsDir, "--json", draft]));
    const parsed = JSON.parse(out) as { candidates: unknown[] };
    expect(parsed.candidates.length).toBe(0);
  });

  test("skips a 'done' record entirely (not open, not answered)", async () => {
    const { questionsDir, root } = setup({ "widget-brake": record({ ...WIDGET, status: "done" }) });
    const draft = writeDraft(root, "draft.md", `${WIDGET_SENTENCE}\n`);
    const { out } = await capture(() => run(["--questions", questionsDir, "--json", draft]));
    const parsed = JSON.parse(out) as { recordsConsidered: number; candidates: unknown[] };
    expect(parsed.recordsConsidered).toBe(0);
    expect(parsed.candidates.length).toBe(0);
  });

  test("ignores a FORMAT.rn-style template record (placeholder id/kind/status never validate)", async () => {
    const template = [
      "{<record: design-question",
      "schema: soverain/design-question@1",
      "id: <kebab-case, = filename without .rn>",
      "kind: question | physical-ask | sign-off",
      "status: open | answered | done",
      "title: template",
      "question: template question about a widget that should spin freely without a brake",
      "recommendation: free spin bearings cheap reversible",
      "defaultIfUnanswered: none",
      "answer:",
      "^design-question>}",
      "",
    ].join("\n");
    const { questionsDir, root } = setup({ FORMAT: template });
    const draft = writeDraft(root, "draft.md", `${WIDGET_SENTENCE}\n`);
    const { out } = await capture(() => run(["--questions", questionsDir, "--json", draft]));
    const parsed = JSON.parse(out) as { recordsConsidered: number };
    expect(parsed.recordsConsidered).toBe(0);
  });

  test("real acceptance shape: READMEv2-style sentence corroborates an already-answered record", async () => {
    const { questionsDir, root } = setup({
      "w3-memore-representation": record({
        id: "w3-memore-representation",
        status: "answered",
        title: "Memore stores renown, or JSON?",
        question: "Is JSON an acceptable first form, or must memore's record be renown from the first version?",
        recommendation: "Renown from the first version — narratives are sequences and memore's record should be renown, not JSON.",
        answer: "yes — (Sarthak, 2026-08-28) renown from the first version.",
      }),
    });
    const draft = writeDraft(
      root,
      "READMEv2.md",
      "Some other line above.\n\n" +
        'Memore "memoir" objects are implemented as renown files; the underlying memory or memories are treated as a single sequence, the "mem" or list of "mems", and the first order modifying rags or sequences constititute the moir.\n',
    );
    const { out } = await capture(() => run(["--questions", questionsDir, "--json", draft]));
    const parsed = JSON.parse(out) as { candidates: { qid: string; relation: string; quote: string; draftPath: string; line: number }[] };
    expect(parsed.candidates.length).toBe(1);
    const hit = parsed.candidates[0]!;
    expect(hit.qid).toBe("w3-memore-representation");
    expect(hit.relation).toBe("corroborates");
    expect(hit.quote).toContain('Memore "memoir" objects are implemented as renown files');
    expect(hit.line).toBe(3);
  });
});
