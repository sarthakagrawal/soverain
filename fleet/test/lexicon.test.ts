import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { run } from "../src/lexicon.ts";

/**
 * One shared scratch git repository covering every bucket the verb reads:
 * prompts (a real coinage plus a shell-prompt false-positive and a genuine
 * reckon `#project`/`@context` token), a design-question's answer line (and
 * a decoy in a field that must NOT be scanned), a task with a pre-1.1 digit-
 * fused name, README.md with a scalar modifier, a vision, and three files
 * ever committed under author "0f" — one plain, one under `specs/` (excluded
 * as grammar-example noise), one under `conformance/fixtures` (excluded as
 * synthetic test data) — proving the noise filters without relying on the
 * development repository's own history.
 */
let repo: string;
let outDir: string;
let jsonBody: any;

function git(...args: string[]): void {
  execFileSync("git", ["-C", repo, ...args]);
}

function write(relPath: string, content: string): void {
  const abs = join(repo, relPath);
  mkdirSync(join(abs, ".."), { recursive: true });
  writeFileSync(abs, content, "utf8");
}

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

beforeAll(async () => {
  repo = mkdtempSync(join(tmpdir(), "soverain-fleet-lexicon-"));
  outDir = join(repo, "out");
  git("init", "-q");
  git("config", "user.email", "test@example.org");
  git("config", "user.name", "Test");

  write("prompts/p1.md", "a plain sentence coining ^prompt-only-coinage for the first time, seen from #a-real-project and @a-real-context.\n");
  write("prompts/p2.md", "(dev) atlantic-01@Mac soverain2 % echo hi\n");

  write(
    "design-questions/q1.rn",
    [
      "{<record: design-question",
      "schema: soverain/design-question@1",
      "id: q1",
      "kind: question",
      "status: answered",
      "title: a title carrying ^title-field-decoy that must never be scanned",
      "question: does this matter",
      "answer: yes — (Sarthak, 2026-01-01) because of ^answer-field-coinage",
      "^design-question>}",
      "",
    ].join("\n"),
  );

  write("tasks/t1.rn", "{<record: reckon\nschema: soverain/reckon-task@1\nid: t1\n^reckon ^completion0>}\n");

  write("README.md", "{<A fact using a scalar. ^readme-scalar-coinage[0.8] ^fact>}\n");
  write("READMEv2.md", "{<A second readme fact. ^readmev2-coinage ^fact>}\n");
  write("readme-renown-deprecated-aspirational.rn", "{<Deprecated aspiration. ^deprecated-coinage ^fact>}\n");
  write("agent-instructions-for-renown.rn", "{<Agent instructions. ^agent-instructions-coinage ^fact>}\n");
  write("fleet/visions/v1.rn", "{<A seed vision. ^vision-coinage ^vision>}\n");

  write("plain-0f-authored.rn", "{<A plain file he committed himself. ^plain-0f-coinage ^fact>}\n");
  write("specs/normative/example-spec.md", "{<A grammar example. ^spec-example-noise ^fact>}\n");
  write("conformance/fixtures/synthetic/doc.rn", "{<Synthetic fixture content. ^fixture-noise ^fact>}\n");

  git("add", "-A");
  git(
    "-c",
    "user.name=0f",
    "-c",
    "user.email=0f@example.org",
    "commit",
    "-q",
    "-m",
    "seed lexicon fixtures",
  );

  const { code, out } = await captureStdout(() => run(["--repo", repo, "--out-dir", outDir, "--json"]));
  expect(code).toBe(0);
  jsonBody = JSON.parse(out);
});

afterAll(() => {
  rmSync(repo, { recursive: true, force: true });
});

function ragsTxt(): readonly string[] {
  return readFileSync(join(outDir, "sarthak.rags.txt"), "utf8").trim().split("\n");
}

function registryJson(): any {
  return JSON.parse(readFileSync(join(outDir, "sarthak.registry.json"), "utf8"));
}

function readmeRn(): string {
  return readFileSync(join(outDir, "README.rn"), "utf8");
}

describe("fleet lexicon", () => {
  test("writes all three files and reports ok", () => {
    expect(jsonBody.ok).toBe(true);
    expect(jsonBody.files).toEqual(["sarthak.registry.json", "sarthak.rags.txt", "README.rn"]);
  });

  test("finds a coinage from plain prompt prose with no {<...>} wrapper", () => {
    expect(ragsTxt()).toContain("prompt-only-coinage");
  });

  test("a shell-prompt paste (user@Mac) is not mistaken for a reckon @context token", () => {
    expect(ragsTxt()).not.toContain("@mac");
    expect(ragsTxt().some((r) => r.toLowerCase().includes("mac"))).toBe(false);
  });

  test("genuine reckon #project and @context tokens from prompts are found", () => {
    const rags = ragsTxt();
    expect(rags).toContain("#a-real-project");
    expect(rags).toContain("@a-real-context");
  });

  test("a design-question's answer: line is scanned, but its other fields are not", () => {
    const rags = ragsTxt();
    expect(rags).toContain("answer-field-coinage");
    expect(rags).not.toContain("title-field-decoy");
  });

  test("README.md, READMEv2.md, the deprecated readme, agent instructions, and a vision all contribute", () => {
    const rags = ragsTxt();
    for (const name of ["readme-scalar-coinage", "readmev2-coinage", "deprecated-coinage", "agent-instructions-coinage", "vision-coinage"]) {
      expect(rags).toContain(name);
    }
  });

  test("a plain file authored by git identity 0f contributes its coinage", () => {
    expect(ragsTxt()).toContain("plain-0f-coinage");
  });

  test("specs/ and conformance/fixtures/ are excluded from the 0f-authored catch-all as noise", () => {
    const rags = ragsTxt();
    expect(rags).not.toContain("spec-example-noise");
    expect(rags).not.toContain("fixture-noise");
  });

  test("a pre-1.1 digit-fused name is in the flat list but not the structured registry", () => {
    expect(ragsTxt()).toContain("completion0");
    const registry = registryJson();
    expect(registry.tags["completion0"]).toBeUndefined();
    expect(jsonBody.skippedNonCompliant).toContain("completion0");
  });

  test("registry.json is renown/registry@1 shaped, with a dimension for the scalar-modified rag", () => {
    const registry = registryJson();
    expect(registry.schemaVersion).toBe("renown/registry@1");
    expect(registry.tags["readme-scalar-coinage"]).toEqual({ dimension: "readme-scalar-coinage", modifierKinds: ["scalar"] });
    expect(registry.dimensions["readme-scalar-coinage"]).toEqual({ scale: "probability" });
    // A bare-only rag gets a tag entry with no modifierKinds and no dimension declaration.
    expect(registry.tags["vision-coinage"]).toEqual({ dimension: "vision-coinage" });
    expect(registry.dimensions["vision-coinage"]).toBeUndefined();
  });

  test("sarthak.rags.txt is sorted and deduplicated", () => {
    const rags = ragsTxt();
    const sorted = [...rags].sort((a, b) => a.localeCompare(b));
    expect(rags).toEqual(sorted);
    expect(new Set(rags).size).toBe(rags.length);
  });

  test("README.rn opens with the derived-print provenance header and no wall-clock timestamp", () => {
    const text = readmeRn();
    expect(text.startsWith("#!renown/1.1\n{<print: sarthak-lexicon-readme")).toBe(true);
    expect(text).toContain("provenance: derived");
    expect(text).toContain("^print ^derived>}");
    expect(text).not.toMatch(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/);
  });

  test("README.rn's per-rag table names the first-seen source for a known coinage", () => {
    expect(readmeRn()).toContain("| ^plain-0f-coinage | 1 | plain-0f-authored.rn |");
  });

  test("running twice with the same argv produces byte-identical output (no timestamps, stable order)", async () => {
    const before = { registry: registryJson(), rags: ragsTxt().join("\n"), readme: readmeRn() };
    await run(["--repo", repo, "--out-dir", outDir, "--json"]);
    expect(registryJson()).toEqual(before.registry);
    expect(ragsTxt().join("\n")).toBe(before.rags);
    expect(readmeRn()).toBe(before.readme);
  });

  test("--help prints usage and exits 0", async () => {
    const { code, out } = await captureStdout(() => run(["--help"]));
    expect(code).toBe(0);
    expect(out).toContain("fleet lexicon");
  });

  test("an unexpected positional operand is a usage error", async () => {
    const { code } = await captureStdout(() => run(["unexpected"]));
    expect(code).toBe(2);
  });
});
