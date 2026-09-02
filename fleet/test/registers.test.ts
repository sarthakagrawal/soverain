import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { run } from "../src/registers.ts";

const FIXTURE = join(import.meta.dir, "..", "fixtures", "registers", "mini-portrait.rn");

const dirs: string[] = [];
function scratchDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "soverain-fleet-registers-"));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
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

describe("fleet registers", () => {
  test("literary: strips rags, keeps strays, unwraps paragraphs, keeps blockquotes", async () => {
    const dir = scratchDir();
    const out = join(dir, "mini.literary.md");
    const code = await run([FIXTURE, "--register", "literary", "--out", out]);
    expect(code).toBe(0);
    const text = readFileSync(out, "utf8");

    expect(text.startsWith("{<print: mini-portrait-literary")).toBe(true);
    expect(text).toContain("provenance: derived");
    expect(text).toContain("^print ^derived>}");
    expect(text).toContain("<!-- register: literary -->");

    const body = text.slice(text.indexOf("<!-- register: literary -->"));
    // Rags are hidden: no renown tag syntax survives in the body.
    expect(body).not.toContain("{<");
    expect(body).not.toContain("^fact");
    expect(body).not.toContain("^judgment");

    // Facts and strays are BOTH kept (literary drops nothing, unlike rn-compile-excluding.py).
    expect(body).toContain("Fact one text about alpha.");
    expect(body).toContain("Fact two text about beta.");
    expect(body).toContain("A stray thought about alpha.");

    // The blockquote marker survives.
    expect(body).toContain('> "a quoted sentence from someone" — quoted, 2026-01-01');

    // The table (never touched by the paragraph-unwrap) survives row by row.
    expect(body).toContain("| a | b |");
    expect(body).toContain("| 1 | 2 |");

    // No wall-clock timestamp of any kind, and the grammar directive is gone.
    expect(text).not.toContain("#!renown/1.1");
  });

  test("technical: chips per sequence, facts before confidence-sorted judgments, strays dimmed", async () => {
    const dir = scratchDir();
    const out = join(dir, "mini.technical.md");
    const code = await run([FIXTURE, "--register", "technical", "--out", out]);
    expect(code).toBe(0);
    const text = readFileSync(out, "utf8");

    expect(text.startsWith("{<print: mini-portrait-technical")).toBe(true);
    expect(text).toContain("<!-- register: technical -->");

    const body = text.slice(text.indexOf("<!-- register: technical -->"));
    expect(body).toContain("Fact one text about alpha. [^who ^fact]");
    expect(body).toContain("Judgment about alpha, high confidence. [^who ^judgment ^confidence 0.9]");
    expect(body).toContain("Judgment about alpha, medium confidence. [^who ^judgment ^confidence 0.6]");
    // The meta-tree quote rag renders its child, space-joined, matching the raw lexeme.
    expect(body).toContain("^quote(someone)");
    // Regression: the quote sits AFTER both judgments in the source, so
    // slot-preserving reorder moves it (a fact) into an earlier slot that
    // was not originally a blockquote position. Its own "> " must travel
    // with it rather than being left behind in the old slot's fixed prose.
    expect(body).toContain('> "a quoted sentence from someone"');

    // Within section 1: the fact precedes both judgments, and 0.9 precedes 0.6.
    const iFact = body.indexOf("Fact one text about alpha.");
    const iHigh = body.indexOf("Judgment about alpha, high confidence.");
    const iLow = body.indexOf("Judgment about alpha, medium confidence.");
    expect(iFact).toBeGreaterThan(-1);
    expect(iHigh).toBeGreaterThan(-1);
    expect(iLow).toBeGreaterThan(-1);
    expect(iFact).toBeLessThan(iHigh);
    expect(iHigh).toBeLessThan(iLow);

    // The stray is dimmed inside a collapsed details block, naming its salience.
    expect(body).toContain("<details><summary>stray · salience 0.3</summary>");
    expect(body).toContain("A stray thought about alpha.");

    // The table is untouched, still two rows.
    expect(body).toContain("| a | b |");
    expect(body).toContain("| 1 | 2 |");
  });

  test("identical facts: the same fact and quote text appears verbatim in both registers", async () => {
    const dir = scratchDir();
    const literaryOut = join(dir, "mini.literary.md");
    const technicalOut = join(dir, "mini.technical.md");
    expect(await run([FIXTURE, "--register", "literary", "--out", literaryOut])).toBe(0);
    expect(await run([FIXTURE, "--register", "technical", "--out", technicalOut])).toBe(0);
    const literary = readFileSync(literaryOut, "utf8");
    const technical = readFileSync(technicalOut, "utf8");

    for (const fact of ["Fact one text about alpha.", "Fact two text about beta."]) {
      expect(literary).toContain(fact);
      expect(technical).toContain(fact);
    }
    expect(literary).toContain("a quoted sentence from someone");
    expect(technical).toContain("a quoted sentence from someone");
  });

  test("--json emits a machine-readable envelope instead of writing a file", async () => {
    const { code, out } = await captureStdout(() => run([FIXTURE, "--register", "literary", "--json"]));
    expect(code).toBe(0);
    const parsed = JSON.parse(out) as { ok: boolean; register: string; file: string; output: string };
    expect(parsed.ok).toBe(true);
    expect(parsed.register).toBe("literary");
    expect(parsed.output).toContain("Fact one text about alpha.");
  });

  test("byte-deterministic: replaying the same invocation gives byte-identical output", async () => {
    const dir = scratchDir();
    const out = join(dir, "out.md");
    await run([FIXTURE, "--register", "technical", "--out", out]);
    const first = readFileSync(out, "utf8");
    await run([FIXTURE, "--register", "technical", "--out", out]);
    const second = readFileSync(out, "utf8");
    expect(first).toBe(second);
  });

  test("--help prints usage and exits 0", async () => {
    const { code, out } = await captureStdout(() => run(["--help"]));
    expect(code).toBe(0);
    expect(out).toContain("fleet registers <file.rn>");
  });

  test("usage errors exit 2: missing file, missing --register, bad --register, unreadable file", async () => {
    expect(await run([])).toBe(2);
    expect(await run([FIXTURE])).toBe(2);
    expect(await run([FIXTURE, "--register", "poetic"])).toBe(2);
    expect(await run(["/no/such/file.rn", "--register", "literary"])).toBe(2);
  });

  test("a malformed renown file fails with diagnostics, exit 1", async () => {
    const dir = scratchDir();
    const bad = join(dir, "bad.rn");
    writeFileSync(bad, "{<never closed\n", "utf8");
    const code = await run([bad, "--register", "technical"]);
    expect(code).toBe(1);
  });
});
