import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { run } from "../src/questions-lint.ts";

const dirs: string[] = [];
function scratchDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "soverain-fleet-questions-lint-"));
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

const HERMETIC_KEPT = new Set(["GIT_EXEC_PATH"]);
function hermeticGitEnv(extra: Record<string, string>): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value === undefined) continue;
    if (key.startsWith("GIT_") && !HERMETIC_KEPT.has(key)) continue;
    env[key] = value;
  }
  return { ...env, ...extra };
}

function git(cwd: string, args: readonly string[], extraEnv?: Record<string, string>): void {
  const result = spawnSync("git", [...args], {
    cwd,
    encoding: "utf8",
    ...(extraEnv ? { env: hermeticGitEnv(extraEnv) } : {}),
  });
  if (result.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${result.stderr || result.stdout}`);
}

function record(fields: {
  id: string;
  kind?: string;
  status?: string;
  phase?: string;
  recommendation?: string;
  defaultIfUnanswered?: string;
}): string {
  const f = {
    kind: "question",
    status: "open",
    phase: "Test phase (2026-01-15)",
    recommendation: "Do the thing.",
    defaultIfUnanswered: "Nothing happens; cheapest to reverse.",
    ...fields,
  };
  return [
    "{<record: design-question",
    "schema: soverain/design-question@1",
    `id: ${f.id}`,
    `kind: ${f.kind}`,
    `status: ${f.status}`,
    `phase: ${f.phase}`,
    "title: Title",
    "question: Question text",
    "whyFundamental: because it just is.",
    "options: none — free prose",
    `recommendation: ${f.recommendation}`,
    `defaultIfUnanswered: ${f.defaultIfUnanswered}`,
    "unblocks: nothing.",
    "answer:",
    "^design-question>}",
    "",
  ].join("\n");
}

function setup(records: Record<string, string>): string {
  const root = scratchDir();
  const questionsDir = join(root, "design-questions");
  mkdirSync(questionsDir, { recursive: true });
  for (const [id, text] of Object.entries(records)) writeFileSync(join(questionsDir, `${id}.rn`), text, "utf8");
  return questionsDir;
}

describe("fleet questions-lint", () => {
  test("rejects an unknown argument with exit 2", async () => {
    const { code, err } = await capture(() => run(["--bogus"]));
    expect(code).toBe(2);
    expect(err).toContain("unknown argument");
  });

  test("--help exits 0 and prints usage", async () => {
    const { code, out } = await capture(() => run(["--help"]));
    expect(code).toBe(0);
    expect(out).toContain("questions-lint");
  });

  test("errors when the --questions directory is missing", async () => {
    const root = scratchDir();
    const { code, err } = await capture(() => run(["--questions", join(root, "nope")]));
    expect(code).toBe(2);
    expect(err).toContain("not found");
  });

  test("a compliant queue exits 0 and lists every open question in the defaults table", async () => {
    const questionsDir = setup({
      "q-one": record({ id: "q-one" }),
      "q-two": record({ id: "q-two", recommendation: "Pick option B." }),
    });
    const { code, out } = await capture(() => run(["--questions", questionsDir]));
    expect(code).toBe(0);
    expect(out).toContain("defaults in effect");
    expect(out).toContain("q-one");
    expect(out).toContain("q-two");
    expect(out).not.toContain("VIOLATION");
  });

  test("flags recommendation: none as a violation and exits 1", async () => {
    const questionsDir = setup({ "q-bad": record({ id: "q-bad", recommendation: "none" }) });
    const { code, out } = await capture(() => run(["--questions", questionsDir]));
    expect(code).toBe(1);
    expect(out).toContain("q-bad: recommendation is 'none'");
  });

  test("flags an empty defaultIfUnanswered as a violation", async () => {
    const questionsDir = setup({ "q-bad": record({ id: "q-bad", defaultIfUnanswered: "" }) });
    const { code, out } = await capture(() => run(["--questions", questionsDir]));
    expect(code).toBe(1);
    expect(out).toContain("q-bad: missing defaultIfUnanswered");
  });

  test("does not flag a physical-ask with recommendation: none (out of scope)", async () => {
    const questionsDir = setup({
      "ask-one": record({ id: "ask-one", kind: "physical-ask", recommendation: "none" }),
    });
    const { code, out } = await capture(() => run(["--questions", questionsDir]));
    expect(code).toBe(0);
    expect(out).not.toContain("ask-one");
  });

  test("does not flag a sign-off, and ignores answered/done questions entirely", async () => {
    const questionsDir = setup({
      "sign-one": record({ id: "sign-one", kind: "sign-off", recommendation: "none" }),
      "q-answered": record({ id: "q-answered", status: "answered", recommendation: "none" }),
      "q-done": record({ id: "q-done", status: "done", recommendation: "none" }),
    });
    const { code, out } = await capture(() => run(["--questions", questionsDir, "--json"]));
    expect(code).toBe(0);
    const parsed = JSON.parse(out) as { recordsChecked: number };
    expect(parsed.recordsChecked).toBe(0);
    expect(out).not.toContain("sign-one");
  });

  test("ignores a FORMAT.rn-style template record", async () => {
    const template = [
      "{<record: design-question",
      "schema: soverain/design-question@1",
      "id: <kebab-case, = filename without .rn>",
      "kind: question | physical-ask | sign-off",
      "status: open | answered | done",
      "recommendation: <Fable's recommendation, one sentence, or none>",
      "defaultIfUnanswered: <what happens if never answered>",
      "answer:",
      "^design-question>}",
      "",
    ].join("\n");
    const questionsDir = setup({ FORMAT: template });
    const { code, out } = await capture(() => run(["--questions", questionsDir, "--json"]));
    expect(code).toBe(0);
    const parsed = JSON.parse(out) as { recordsChecked: number };
    expect(parsed.recordsChecked).toBe(0);
  });

  test("JSON shape carries violations and defaults arrays", async () => {
    const questionsDir = setup({
      "q-good": record({ id: "q-good" }),
      "q-bad": record({ id: "q-bad", recommendation: "none" }),
    });
    const { code, out } = await capture(() => run(["--questions", questionsDir, "--json"]));
    expect(code).toBe(1);
    const parsed = JSON.parse(out) as {
      ok: boolean;
      recordsChecked: number;
      violations: { id: string; reasons: string[] }[];
      defaults: { id: string; default: string; since: string | null }[];
    };
    expect(parsed.ok).toBe(false);
    expect(parsed.recordsChecked).toBe(2);
    expect(parsed.violations).toEqual([{ id: "q-bad", reasons: ["recommendation is 'none' (ADR-0041 requires a position)"] }]);
    expect(parsed.defaults.map((d) => d.id).sort()).toEqual(["q-bad", "q-good"]);
  });

  test("'in effect since' uses the git first-added date when the file has history", async () => {
    const repo = scratchDir();
    git(repo, ["init", "-q"]);
    git(repo, ["config", "user.email", "test@example.com"]);
    git(repo, ["config", "user.name", "Test"]);
    const questionsDir = join(repo, "design-questions");
    mkdirSync(questionsDir, { recursive: true });
    writeFileSync(join(questionsDir, "q-dated.rn"), record({ id: "q-dated", phase: "Test phase (1999-01-01)" }), "utf8");
    git(repo, ["add", "."]);
    git(
      repo,
      ["-c", "commit.gpgsign=false", "commit", "-q", "-m", "add q-dated"],
      {
        GIT_AUTHOR_DATE: "2026-05-15T12:00:00",
        GIT_COMMITTER_DATE: "2026-05-15T12:00:00",
        GIT_AUTHOR_NAME: "Test",
        GIT_AUTHOR_EMAIL: "test@example.com",
        GIT_COMMITTER_NAME: "Test",
        GIT_COMMITTER_EMAIL: "test@example.com",
      },
    );
    const { out } = await capture(() => run(["--questions", questionsDir, "--json"]));
    const parsed = JSON.parse(out) as { defaults: { id: string; since: string | null; sinceSource: string }[] };
    const row = parsed.defaults.find((d) => d.id === "q-dated");
    expect(row?.since).toBe("2026-05-15");
    expect(row?.sinceSource).toBe("git");
  });

  test("'in effect since' falls back to the phase: date when there is no git history", async () => {
    const questionsDir = setup({ "q-undated": record({ id: "q-undated", phase: "Some phase (2026-03-07)" }) });
    const { out } = await capture(() => run(["--questions", questionsDir, "--json"]));
    const parsed = JSON.parse(out) as { defaults: { id: string; since: string | null; sinceSource: string }[] };
    const row = parsed.defaults.find((d) => d.id === "q-undated");
    expect(row?.since).toBe("2026-03-07");
    expect(row?.sinceSource).toBe("phase");
  });
});
