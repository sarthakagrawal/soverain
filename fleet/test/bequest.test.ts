import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { run } from "../src/bequest.ts";

const dirs: string[] = [];
function scratchFile(name: string, content: string): string {
  const dir = mkdtempSync(join(tmpdir(), "soverain-fleet-bequest-"));
  dirs.push(dir);
  const path = join(dir, name);
  writeFileSync(path, content, "utf8");
  return path;
}
function scratchDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "soverain-fleet-bequest-"));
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

const MIXED = [
  "#!renown/1.1",
  "{<A sealed poem. ^bequest ^release(tide-12)>}",
  "",
  "{<A letter that opens when a project ships. ^bequest ^release(outcome-project-ships)>}",
  "",
  "{<An archive, already open. ^bequest ^release(tide-1)>}",
  "",
  "{<Missing condition. ^bequest>}",
  "",
  "{<Two conditions. ^bequest ^release(tide-1,tide-2)>}",
  "",
  "{<Unknown condition. ^bequest ^release(banana)>}",
  "",
  "{<Not a bequest at all, just a fact. ^fact>}",
  "",
].join("\n");

describe("fleet bequest", () => {
  test("a tide-conditioned bequest seals before its tide and opens at or after it", async () => {
    const file = scratchFile("mixed.rn", MIXED);
    const early = JSON.parse((await captureStdout(() => run([file, "--tide", "5", "--json"]))).out) as {
      items: { conditionLabel: string; status: string }[];
    };
    const poem = early.items.find((i) => i.conditionLabel === "tide-12");
    expect(poem?.status).toBe("sealed");

    const late = JSON.parse((await captureStdout(() => run([file, "--tide", "12", "--json"]))).out) as {
      items: { conditionLabel: string; status: string }[];
    };
    const poemAtTide = late.items.find((i) => i.conditionLabel === "tide-12");
    expect(poemAtTide?.status).toBe("open");
  });

  test("an already-past tide is open, and an outcome unlocks only when confirmed", async () => {
    const file = scratchFile("mixed.rn", MIXED);
    const { out } = await captureStdout(() => run([file, "--tide", "5", "--json"]));
    const parsed = JSON.parse(out) as { items: { conditionLabel: string; status: string }[] };
    expect(parsed.items.find((i) => i.conditionLabel === "tide-1")?.status).toBe("open");
    expect(parsed.items.find((i) => i.conditionLabel === "outcome-project-ships")?.status).toBe("sealed");

    const confirmed = JSON.parse(
      (await captureStdout(() => run([file, "--tide", "5", "--outcome", "project-ships", "--json"]))).out,
    ) as { items: { conditionLabel: string; status: string }[] };
    expect(confirmed.items.find((i) => i.conditionLabel === "outcome-project-ships")?.status).toBe("open");
  });

  test("malformed release conditions are reported and fail the run", async () => {
    const file = scratchFile("mixed.rn", MIXED);
    const { code, out } = await captureStdout(() => run([file, "--tide", "5", "--json"]));
    expect(code).toBe(1);
    const parsed = JSON.parse(out) as { ok: boolean; items: { conditionLabel: string; status: string; reason?: string }[] };
    expect(parsed.ok).toBe(false);
    expect(parsed.items.filter((i) => i.status === "malformed").length).toBe(3); // missing, two-conditions, unknown
    expect(parsed.items.some((i) => i.status === "malformed" && i.reason?.includes("exactly one"))).toBe(true);
    expect(parsed.items.some((i) => i.status === "malformed" && i.reason?.includes("unrecognized"))).toBe(true);
  });

  test("--compile cuts every still-sealed span and strips the remainder, keeping open content", async () => {
    const file = scratchFile(
      "clean.rn",
      ["#!renown/1.1", "# Title", "", "{<An open fact. ^fact>}", "", "{<A sealed poem. ^bequest ^release(tide-12)>}", "", "{<Another open fact. ^fact>}", ""].join(
        "\n",
      ),
    );
    const dir = scratchDir();
    const out = join(dir, "compiled.md");
    const code = await run([file, "--tide", "1", "--compile", "--out", out]);
    expect(code).toBe(0);
    const text = readFileSync(out, "utf8");
    expect(text.startsWith("{<print: clean-bequest-compiled")).toBe(true);
    expect(text).toContain("provenance: derived");
    const body = text.slice(text.indexOf("^print ^derived>}") + "^print ^derived>}".length);
    expect(body).toContain("An open fact.");
    expect(body).toContain("Another open fact.");
    expect(body).not.toContain("A sealed poem.");
    expect(body).not.toContain("^bequest");
    expect(body).not.toContain("{<");
  });

  test("byte-deterministic: replaying --compile gives byte-identical output", async () => {
    const file = scratchFile(
      "clean.rn",
      ["#!renown/1.1", "{<An open fact. ^fact>}", "", "{<A sealed poem. ^bequest ^release(tide-12)>}", ""].join("\n"),
    );
    const dir = scratchDir();
    const out = join(dir, "out.md");
    await run([file, "--tide", "1", "--compile", "--out", out]);
    const first = readFileSync(out, "utf8");
    await run([file, "--tide", "1", "--compile", "--out", out]);
    const second = readFileSync(out, "utf8");
    expect(first).toBe(second);
  });

  test("the report table names file, line, status, condition, and a total", async () => {
    const file = scratchFile("simple.rn", ["#!renown/1.1", "{<A sealed poem. ^bequest ^release(tide-12)>}", ""].join("\n"));
    const { code, out } = await captureStdout(() => run([file, "--tide", "1"]));
    expect(code).toBe(0);
    expect(out).toContain(`${file}:`);
    expect(out).toContain("sealed tide-12");
    expect(out).toMatch(/1 bequest\(s\): 1 sealed, 0 open, 0 malformed/);
  });

  test("usage errors exit 2: missing file, missing --tide, bad --tide, unreadable file", async () => {
    expect(await run(["--tide", "1"])).toBe(2);
    const file = scratchFile("simple.rn", "{<x ^bequest ^release(tide-1)>}\n");
    expect(await run([file])).toBe(2);
    expect(await run([file, "--tide", "abc"])).toBe(2);
    expect(await run(["/no/such/file.rn", "--tide", "1"])).toBe(2);
  });

  test("--help exits 0 with usage text", async () => {
    const { code, out } = await captureStdout(() => run(["--help"]));
    expect(code).toBe(0);
    expect(out).toContain("fleet bequest <file.rn>");
  });
});
