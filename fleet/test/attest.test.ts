import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { run } from "../src/attest.ts";

const TARGET_FIXTURE = join(import.meta.dir, "..", "fixtures", "attest", "target.rn");
const PORTRAIT_FIXTURE = join(import.meta.dir, "..", "fixtures", "attest", "portrait.rn");

/**
 * One shared scratch git repository for the whole suite (m4-interfaces §9.1,
 * plan §1 ^tests): a fresh temp dir, `git init`, one prompt containing the
 * sentences the fixtures need to find, an "extra-notes" directory the
 * portrait fixture's own `sources:` header names, and one commit whose
 * message carries a sentence that exists nowhere else — so `attested` via a
 * plain file and `attested` via `git log --all` are both exercised against
 * content this suite fully controls, never the development repository.
 */
let repo: string;

function git(...args: string[]): void {
  execFileSync("git", ["-C", repo, ...args], { env: { ...process.env, GIT_AUTHOR_NAME: "Test", GIT_AUTHOR_EMAIL: "test@example.org", GIT_COMMITTER_NAME: "Test", GIT_COMMITTER_EMAIL: "test@example.org" } });
}

beforeAll(() => {
  repo = mkdtempSync(join(tmpdir(), "soverain-fleet-attest-"));
  git("init", "-q");
  git("config", "user.email", "test@example.org");
  git("config", "user.name", "Test");

  mkdirSync(join(repo, "prompts"), { recursive: true });
  writeFileSync(
    join(repo, "prompts", "p1.md"),
    "the quick brown fox jumps over the lazy dog and then went home before dark.\n\n" +
      "a sentence that wraps across two physical lines in this fixture, all on one source line here.\n",
    "utf8",
  );

  mkdirSync(join(repo, "extra-notes"), { recursive: true });
  writeFileSync(join(repo, "extra-notes", "note.rn"), "a line that lives only in the portrait's own extra source, noted here.\n", "utf8");

  git("add", "-A");
  git("commit", "-q", "-m", "seed prompt and extra note\n\na sentence that lives only in the git log, never in any file.");
});

afterAll(() => {
  rmSync(repo, { recursive: true, force: true });
});

async function captureStdout(fn: () => Promise<number>): Promise<{ code: number; out: string }> {
  const original = process.stdout.write.bind(process.stdout);
  let out = "";
  process.stdout.write = ((chunk: string | Uint8Array) => {
    out += typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8");
    return true;
  }) as typeof process.stdout.write;
  try {
    const code = await fn();
    return { code, out };
  } finally {
    process.stdout.write = original;
  }
}

async function attestJson(file: string, extra: readonly string[] = []): Promise<{ code: number; body: any }> {
  const { code, out } = await captureStdout(() => run([file, "--repo", repo, "--json", ...extra]));
  return { code, body: JSON.parse(out) };
}

describe("fleet attest", () => {
  test("verbatim quote found byte-exact in a prompt file: attested", async () => {
    const { body } = await attestJson(TARGET_FIXTURE);
    const finding = body.findings.find((f: any) => f.line === 9);
    expect(finding.subject).toBe("someone");
    expect(finding.typing).toBe("verbatim");
    expect(finding.status).toBe("attested");
    expect(finding.source).toBe("prompts/p1.md");
    expect(finding.sourceLine).toBe(1);
  });

  test("^recorded quote is legal and unchecked", async () => {
    const { body } = await attestJson(TARGET_FIXTURE);
    const finding = body.findings.find((f: any) => f.line === 11);
    expect(finding.typing).toBe("recorded");
    expect(finding.status).toBe("recorded");
    expect(finding.source).toBeNull();
  });

  test("neither ^verbatim nor ^recorded: RNQ02 untyped quotation", async () => {
    const { body } = await attestJson(TARGET_FIXTURE);
    const finding = body.findings.find((f: any) => f.line === 13);
    expect(finding.typing).toBe("none");
    expect(finding.status).toBe("RNQ02");
  });

  test("^verbatim with no quoted span at all: RNQ03", async () => {
    const { body } = await attestJson(TARGET_FIXTURE);
    const finding = body.findings.find((f: any) => f.line === 15);
    expect(finding.status).toBe("RNQ03");
    expect(finding.quoted).toBeNull();
  });

  test("multi-line blockquote span attests only after unwrapping \\n> line breaks", async () => {
    const { body } = await attestJson(TARGET_FIXTURE);
    const finding = body.findings.find((f: any) => f.line === 17);
    // The raw span (as extracted) still carries the literal blockquote continuation.
    expect(finding.quoted).toContain("\n> ");
    expect(finding.status).toBe("attested-after-unwrap");
    expect(finding.source).toBe("prompts/p1.md");
  });

  test("a quote found only in a git commit message attests against git:<hash>", async () => {
    const { body } = await attestJson(TARGET_FIXTURE);
    const finding = body.findings.find((f: any) => f.line === 21);
    expect(finding.status).toBe("attested");
    expect(finding.source).toMatch(/^git:[0-9a-f]{12}$/);
    expect(finding.sourceLine).toBeGreaterThan(0);
  });

  test("a near-miss quote is RNQ01 and names the true source as nearest by longest found prefix", async () => {
    const { body } = await attestJson(TARGET_FIXTURE);
    const finding = body.findings.find((f: any) => f.line === 23);
    expect(finding.status).toBe("RNQ01");
    // Diverges from prompts/p1.md's sentence only in its second half — the
    // prefix search should still land on that file, not some other source.
    expect(finding.source).toBe("prompts/p1.md");
  });

  test("overall exit code is 1 whenever any RNQ01/02/03 finding exists", async () => {
    const { code } = await attestJson(TARGET_FIXTURE);
    expect(code).toBe(1);
  });

  test("a portrait's own sources: header adds extra search paths (glob and a missing direct file)", async () => {
    const { code, body } = await attestJson(PORTRAIT_FIXTURE);
    expect(body.findings).toHaveLength(1);
    const finding = body.findings[0];
    expect(finding.status).toBe("attested");
    expect(finding.source).toBe("extra-notes/note.rn");
    expect(code).toBe(0);
    expect(body.sources.missing).toContain("nonexistent-source-file.rn");
  });

  test("a non-portrait file does not gain the portrait's extra sources", async () => {
    // target.rn is not a portrait, so extra-notes/ (only named on the portrait
    // fixture's own header) is never consulted for it even though the file
    // exists in the same scratch repo.
    const probe = join(repo, "probe-non-portrait.rn");
    writeFileSync(
      probe,
      '#!renown/1.1\n{<"a line that lives only in the portrait\'s own extra source, noted here." — Someone ^who ^quote(someone) ^verbatim>}\n',
      "utf8",
    );
    const { body } = await attestJson(probe);
    expect(body.findings[0].status).toBe("RNQ01");
  });

  test("--sources adds an explicit extra file even without a portrait header", async () => {
    const probe = join(repo, "probe-cli-sources.rn");
    writeFileSync(
      probe,
      '#!renown/1.1\n{<"a line that lives only in the portrait\'s own extra source, noted here." — Someone ^who ^quote(someone) ^verbatim>}\n',
      "utf8",
    );
    const { body } = await attestJson(probe, ["--sources", join(repo, "extra-notes")]);
    expect(body.findings[0].status).toBe("attested");
  });

  test("a file with no ^quote(...) sequences reports an empty table and exit 0", async () => {
    const empty = join(repo, "no-quotes.rn");
    writeFileSync(empty, "#!renown/1.1\n{<Just a fact, nothing quoted. ^fact>}\n", "utf8");
    const { code, out } = await captureStdout(() => run([empty, "--repo", repo]));
    expect(code).toBe(0);
    expect(out).toContain("no ^quote(<subject>) sequences found.");
  });

  test("--help prints usage and exits 0", async () => {
    const { code, out } = await captureStdout(() => run(["--help"]));
    expect(code).toBe(0);
    expect(out).toContain("fleet attest <file.rn>");
  });

  test("missing <file> operand is a usage error", async () => {
    const { code } = await captureStdout(() => run([]));
    expect(code).toBe(2);
  });

  test("a nonexistent target file is a usage error, not a crash", async () => {
    const { code } = await captureStdout(() => run([join(repo, "does-not-exist.rn")]));
    expect(code).toBe(2);
  });

  test("the human-readable table names line, subject, status, and source:line", async () => {
    const { out } = await captureStdout(() => run([TARGET_FIXTURE, "--repo", repo]));
    expect(out).toContain("| line | subject | status | source:line |");
    expect(out).toContain("attested after unwrap");
    expect(out).toContain("RNQ02 untyped quotation");
    expect(out).toContain("RNQ03 quotation without a quoted span");
  });
});
