import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { run } from "../src/provenance.ts";

const dirs: string[] = [];
function scratchFile(name: string, content: string): string {
  const dir = mkdtempSync(join(tmpdir(), "soverain-fleet-provenance-"));
  dirs.push(dir);
  const path = join(dir, name);
  writeFileSync(path, content, "utf8");
  return path;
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

describe("fleet provenance", () => {
  test("RNP01: a claimed level above a nested sequence's weaker level is overclaimed", async () => {
    const file = scratchFile(
      "overclaim.rn",
      "#!renown/1.1\n{<Outer claim.\n{<Inner claim. ^derived>}\n^authored>}\n",
    );
    const { code, out } = await captureStdout(() => run([file, "--json"]));
    expect(code).toBe(1);
    const parsed = JSON.parse(out) as { ok: boolean; results: { violations: { code: string }[] }[] };
    expect(parsed.ok).toBe(false);
    expect(parsed.results[0]?.violations.map((v) => v.code)).toContain("RNP01");
  });

  test("RNP02: two levels on one sequence", async () => {
    const file = scratchFile("two-levels.rn", "#!renown/1.1\n{<Confused claim. ^authored ^derived>}\n");
    const { code, out } = await captureStdout(() => run([file, "--json"]));
    expect(code).toBe(1);
    const parsed = JSON.parse(out) as { results: { violations: { code: string }[] }[] };
    expect(parsed.results[0]?.violations.map((v) => v.code)).toContain("RNP02");
  });

  test("RNP03: a rendering with no declared provenance level", async () => {
    const file = scratchFile("no-level.rn", "#!renown/1.1\n{<print: bad\nfrom: x\nby: fleet test\n^print>}\n");
    const { code, out } = await captureStdout(() => run([file, "--json"]));
    expect(code).toBe(1);
    const parsed = JSON.parse(out) as { results: { violations: { code: string }[] }[] };
    expect(parsed.results[0]?.violations.map((v) => v.code)).toContain("RNP03");
  });

  test("a well-formed print record with a plain fact alongside it is clean", async () => {
    const file = scratchFile(
      "good.rn",
      "#!renown/1.1\n{<print: good\nprovenance: derived\nfrom: x\nby: fleet test\n^print ^derived>}\n\n{<A fact. ^fact>}\n",
    );
    const { code, out } = await captureStdout(() => run([file, "--json"]));
    expect(code).toBe(0);
    const parsed = JSON.parse(out) as { ok: boolean; results: { ok: boolean; violations: unknown[] }[] };
    expect(parsed.ok).toBe(true);
    expect(parsed.results[0]?.ok).toBe(true);
    expect(parsed.results[0]?.violations).toHaveLength(0);
  });

  test("a rag and a matching provenance: text field on the same sequence agree, not conflict", async () => {
    const file = scratchFile(
      "agree.rn",
      "#!renown/1.1\n{<print: fine\nprovenance: derived\nfrom: x\nby: fleet test\n^print ^derived>}\n",
    );
    const { code } = await captureStdout(() => run([file, "--json"]));
    expect(code).toBe(0);
  });

  test("claiming no more than the weakest nested evidence is not an overclaim", async () => {
    const file = scratchFile(
      "conservative.rn",
      "#!renown/1.1\n{<Outer claim.\n{<Inner claim. ^authored>}\n^derived>}\n",
    );
    const { code } = await captureStdout(() => run([file, "--json"]));
    expect(code).toBe(0);
  });

  test("multiple files: a table report names each file and a total violation count", async () => {
    const clean = scratchFile("clean.rn", "#!renown/1.1\n{<A fact. ^fact>}\n");
    const dirty = scratchFile("dirty.rn", "#!renown/1.1\n{<Confused. ^authored ^derived>}\n");
    const { code, out } = await captureStdout(() => run([clean, dirty]));
    expect(code).toBe(1);
    expect(out).toContain(`${clean}: ok`);
    expect(out).toContain(`${dirty}:`);
    expect(out).toContain("RNP02");
    expect(out).toMatch(/\d+ violation\(s\) across 2 file\(s\)/);
  });

  test("a parse failure is reported and counts as a violation", async () => {
    const broken = scratchFile("broken.rn", "{<never closed\n");
    const { code, out } = await captureStdout(() => run([broken, "--json"]));
    expect(code).toBe(1);
    const parsed = JSON.parse(out) as { results: { ok: boolean; parseError?: unknown[] }[] };
    expect(parsed.results[0]?.ok).toBe(false);
    expect(parsed.results[0]?.parseError?.length).toBeGreaterThan(0);
  });

  test("--help exits 0 and usage with no files exits 2", async () => {
    const help = await captureStdout(() => run(["--help"]));
    expect(help.code).toBe(0);
    expect(help.out).toContain("fleet provenance <file...>");
    expect(await run([])).toBe(2);
  });
});
