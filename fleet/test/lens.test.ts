/**
 * Tests for `fleet lens` (ADR-0047 Track J).
 *
 * {<The real, tracked fixtures (`fleet/fixtures/lens/`, `lenses/example.rn`)
 * are exercised directly — they are the worked example `personas-as-
 * lenses.rn` points at, so a test that only used scratch fixtures would
 * never notice the shipped example breaking. A few narrower unit tests use
 * scratch sources for edge cases the shipped example does not need to carry
 * (same-line exclude, a lens with no exclude: line at all). ^contract>}
 */
import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { parseLenses, project, run } from "../src/lens.ts";

const LIBRARY = join(import.meta.dir, "..", "fixtures", "lens");
const LENSES = join(import.meta.dir, "..", "..", "lenses", "example.rn");

const dirs: string[] = [];
function scratchDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "soverain-fleet-lens-"));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

async function captureStdout(fn: () => Promise<number>): Promise<{ code: number; out: string; err: string }> {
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

describe("parseLenses", () => {
  test("reads the three example lenses with the right include/exclude split", () => {
    const source = readFileSync(LENSES, "utf8");
    const outcome = parseLenses(source, LENSES);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    const byId = new Map(outcome.lenses.map((l) => [l.id, l] as const));

    expect(byId.get("poetry-only")).toEqual({ id: "poetry-only", include: ["poetry"], exclude: [] });
    expect(byId.get("public-face")).toEqual({ id: "public-face", include: ["public", "announcement"], exclude: ["personal"] });
    expect(byId.get("everything")).toEqual({ id: "everything", include: [], exclude: [] });
  });

  test("exclude rags sharing exclude:'s own line are still excluded, not included", () => {
    const source = [
      "#!renown/1.1",
      "# scratch",
      "",
      "{<record: lens",
      "schema: soverain/lens@1",
      "id: same-line",
      "include: ^a ^b",
      "exclude: ^c ^d",
      "^lens>}",
      "",
    ].join("\n");
    const outcome = parseLenses(source, "scratch.rn");
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.lenses[0]).toEqual({ id: "same-line", include: ["a", "b"], exclude: ["c", "d"] });
  });

  test("a lens with no exclude: line at all excludes nothing", () => {
    const source = ["#!renown/1.1", "# scratch", "", "{<record: lens", "schema: soverain/lens@1", "id: no-exclude", "include: ^a", "^lens>}", ""].join("\n");
    const outcome = parseLenses(source, "scratch.rn");
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.lenses[0]).toEqual({ id: "no-exclude", include: ["a"], exclude: [] });
  });

  test("a lenses file with no soverain/lens@1 records is an error", () => {
    const source = ["#!renown/1.1", "# scratch", "", "{<just prose, no lens record here. ^fact>}", ""].join("\n");
    const outcome = parseLenses(source, "scratch.rn");
    expect(outcome.ok).toBe(false);
  });
});

describe("project (unit)", () => {
  test("drops a matching-name sequence's span exactly, preserving multi-byte neighbours", () => {
    const source = readFileSync(join(LIBRARY, "essay.rn"), "utf8");
    const lens = { id: "technical-only", include: ["technical"], exclude: [] };
    const outcome = project(source, join(LIBRARY, "essay.rn"), lens, LIBRARY, LENSES, "fleet lens (test)");
    expect(outcome.ok).toBe(true);
    if (!outcome.ok || !outcome.kept) throw new Error("expected essay.rn to be kept under technical-only");
    // The em dash inside the kept sequence must survive untouched.
    expect(outcome.text).toContain("translations of one meaning — it is evidence for whether the writer");
    expect(outcome.keptCount).toBe(2);
    expect(outcome.droppedCount).toBe(0);
  });

  test("an empty projection is reported as not kept, never as an empty text", () => {
    const source = readFileSync(join(LIBRARY, "essay.rn"), "utf8");
    const lens = { id: "poetry-only", include: ["poetry"], exclude: [] };
    const outcome = project(source, join(LIBRARY, "essay.rn"), lens, LIBRARY, LENSES, "fleet lens (test)");
    expect(outcome).toEqual({ ok: true, kept: false });
  });
});

describe("fleet lens (CLI, over the real fixtures)", () => {
  test("poetry-only: keeps poem.rn's two poetry sequences, drops its technical aside, drops the other two files", async () => {
    const out = scratchDir();
    const { code } = await captureStdout(() => run(["--library", LIBRARY, "--lenses", LENSES, "--out", out]));
    expect(code).toBe(0);

    const lensDir = join(out, "poetry-only");
    expect(readdirSync(lensDir).sort()).toEqual(["poem.rn"]);

    const text = readFileSync(join(lensDir, "poem.rn"), "utf8");
    expect(text.startsWith("#!renown/1.1")).toBe(true);
    expect(text).toContain("{<print: poem--poetry-only");
    expect(text).toContain("provenance: derived");
    expect(text).toContain("^print ^derived>}");
    expect(text).toContain("the dog that does not notice");
    expect(text).toContain("the person walking it");
    // The technical aside (no ^poetry) is gone, em dash and all.
    expect(text).not.toContain("the meter drifts");
    expect(text).not.toContain("^essay");
    expect(text).not.toContain("^technical");
  });

  test("public-face: keeps only announcement.rn's public line, drops its personal aside", async () => {
    const out = scratchDir();
    await run(["--library", LIBRARY, "--lenses", LENSES, "--out", out]);

    const lensDir = join(out, "public-face");
    expect(readdirSync(lensDir).sort()).toEqual(["announcement.rn"]);

    const text = readFileSync(join(lensDir, "announcement.rn"), "utf8");
    expect(text).toContain("posted; the raw notes");
    expect(text).not.toContain("wrong twice");
    expect(text).not.toContain("^personal");
  });

  test("everything: keeps all three files whole (all-when-empty, the spec's match-all rule)", async () => {
    const out = scratchDir();
    await run(["--library", LIBRARY, "--lenses", LENSES, "--out", out]);

    const lensDir = join(out, "everything");
    expect(readdirSync(lensDir).sort()).toEqual(["announcement.rn", "essay.rn", "poem.rn"]);

    const poem = readFileSync(join(lensDir, "poem.rn"), "utf8");
    expect(poem).toContain("the dog that does not notice");
    expect(poem).toContain("the meter drifts from four beats to three");

    const announcement = readFileSync(join(lensDir, "announcement.rn"), "utf8");
    expect(announcement).toContain("posted; the raw notes");
    expect(announcement).toContain("wrong twice");

    const essay = readFileSync(join(lensDir, "essay.rn"), "utf8");
    expect(essay).toContain("translations of one meaning — it is evidence for whether the writer");
  });

  test("no lens is privileged: three lenses over the same library disagree about what survives", async () => {
    const out = scratchDir();
    await run(["--library", LIBRARY, "--lenses", LENSES, "--out", out]);
    const filesByLens = new Map(["poetry-only", "public-face", "everything"].map((id) => [id, readdirSync(join(out, id)).sort()] as const));
    expect(filesByLens.get("poetry-only")).not.toEqual(filesByLens.get("public-face"));
    expect(filesByLens.get("poetry-only")).not.toEqual(filesByLens.get("everything"));
  });

  test("byte-deterministic: rerunning writes byte-identical files", async () => {
    const out = scratchDir();
    await run(["--library", LIBRARY, "--lenses", LENSES, "--out", out]);
    const first = readFileSync(join(out, "everything", "poem.rn"), "utf8");
    await run(["--library", LIBRARY, "--lenses", LENSES, "--out", out]);
    expect(readFileSync(join(out, "everything", "poem.rn"), "utf8")).toBe(first);
  });

  test("--json reports written and skipped files", async () => {
    const out = scratchDir();
    const { code, out: stdout } = await captureStdout(() => run(["--library", LIBRARY, "--lenses", LENSES, "--out", out, "--json"]));
    expect(code).toBe(0);
    const result = JSON.parse(stdout) as {
      ok: boolean;
      lenses: readonly string[];
      written: readonly { lens: string; file: string }[];
      skipped: readonly { lens: string; file: string }[];
    };
    expect(result.ok).toBe(true);
    expect([...result.lenses].sort()).toEqual(["everything", "poetry-only", "public-face"]);
    expect(result.written.some((w) => w.lens === "poetry-only" && w.file === "poem.rn")).toBe(true);
    expect(result.skipped.some((s) => s.lens === "poetry-only" && s.file === "essay.rn")).toBe(true);
  });

  test("a library with no matching lens at all writes nothing but exits 0", async () => {
    const out = scratchDir();
    const emptyLibrary = scratchDir();
    writeFileSync(join(emptyLibrary, "nothing.rn"), ["#!renown/1.1", "# nothing", "", "{<no rags at all in this sequence. ^unrelated>}", ""].join("\n"), "utf8");
    const { code } = await captureStdout(() => run(["--library", emptyLibrary, "--lenses", LENSES, "--out", out]));
    expect(code).toBe(0);
    expect(existsSync(join(out, "poetry-only"))).toBe(false);
  });

  test("missing --library, --lenses, or --out is a usage error", async () => {
    expect((await run(["--lenses", LENSES, "--out", scratchDir()])) ).toBe(2);
    expect((await run(["--library", LIBRARY, "--out", scratchDir()]))).toBe(2);
    expect((await run(["--library", LIBRARY, "--lenses", LENSES]))).toBe(2);
  });

  test("a nonexistent library directory is a usage error", async () => {
    const { code } = await captureStdout(() => run(["--library", join(LIBRARY, "does-not-exist"), "--lenses", LENSES, "--out", scratchDir()]));
    expect(code).toBe(2);
  });

  test("--help prints usage and exits 0", async () => {
    const { code, out } = await captureStdout(() => run(["--help"]));
    expect(code).toBe(0);
    expect(out).toContain("fleet lens");
  });
});
