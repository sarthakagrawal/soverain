/**
 * Red-phase suite for packages/renown-core/src/cli.ts (bin `renown`)
 * Contract: specs/contracts/m1-interfaces.md §1.7 (check|strip verbs, --profile,
 * --json single-line shapes, exit codes 0/1/2, node:util.parseArgs + node:fs
 * only, not exported from index), §1.8 (index.ts export manifest — everything
 * in §1.1–§1.6 flat, guarded [ADR-0005]); architecture.md §4.4–§4.5 (cli task
 * owns checkpoints/m1-demo.sh + conformance/node-smoke.mjs + bin entry).
 *
 * Subtask groups (cumulative pass thresholds):
 *   1 check-verb                → 6
 *   2 strip-verb                → 12
 *   3 usage-and-io-errors       → 17
 *   4 index-and-demo-artifacts  → 24
 */
import { describe, test, expect } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { RAG_AS_RULE_RN, RAG_AS_RULE_MD } from "../../../conformance/fixtures.ts";

const CLI = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
const REPO_ROOT = fileURLToPath(new URL("../../../", import.meta.url));

function renown(...args: string[]) {
  const out = spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8" });
  return { code: out.status, stdout: out.stdout ?? "", stderr: out.stderr ?? "" };
}

const dir = mkdtempSync(join(tmpdir(), "renown-cli-"));
function tmpFile(nameWithExt: string, content: string): string {
  const p = join(dir, nameWithExt);
  writeFileSync(p, content);
  return p;
}

const CLEAN = tmpFile("clean.rn", "just prose, nothing else\n");
const TAGGED = tmpFile("tagged.rn", "{<hi ^wink5>}\n");
const BROKEN = tmpFile("broken.rn", "x {<never closed\n");
const NOPROFILE = tmpFile("mystery.xyz", "plain content\n");

describe("renown capabilities (Renown 1.1)", () => {
  test("the core CLI advertises both grammars and its lack of a family-query service", () => {
    const { code, stdout } = renown("capabilities", "--json");
    expect(code).toBe(0);
    expect(JSON.parse(stdout.trim())).toEqual({
      ok: true,
      schema: "renown-capabilities/1",
      grammarVersions: ["renown/1.0", "renown/1.1"],
      familyAlgorithm: "base_ascii_v1",
      familyQuery: false,
    });
  });
});

describe("renown check (§1.7)", () => {
  test("a clean file exits 0", () => {
    expect(renown("check", CLEAN).code).toBe(0);
  });

  test("a malformed file exits 1", () => {
    expect(renown("check", BROKEN).code).toBe(1);
  });

  test("--json emits a single-line ok shape", () => {
    const { code, stdout } = renown("check", CLEAN, "--json");
    expect(code).toBe(0);
    expect(stdout.trim()).not.toContain("\n");
    expect(JSON.parse(stdout.trim())).toEqual({ ok: true, diagnostics: [] });
  });

  test("--json carries diagnostics with stable codes on failure", () => {
    const { code, stdout } = renown("check", BROKEN, "--json");
    expect(code).toBe(1);
    const parsed = JSON.parse(stdout.trim()) as { ok: boolean; diagnostics: { code: string }[] };
    expect(parsed.ok).toBe(false);
    expect(parsed.diagnostics.map((d) => d.code)).toContain("RN001");
  });

  test("no profile for the extension reports RN101 with a null span (H10)", () => {
    const { code, stdout } = renown("check", NOPROFILE, "--json");
    expect(code).toBe(1);
    const parsed = JSON.parse(stdout.trim()) as { ok: boolean; diagnostics: { code: string; span: unknown }[] };
    expect(parsed.ok).toBe(false);
    expect(parsed.diagnostics.map((d) => d.code)).toContain("RN101");
    expect(parsed.diagnostics.find((d) => d.code === "RN101")!.span).toBeNull();
  });

  test("--profile overrides dispatch for unknown extensions", () => {
    expect(renown("check", NOPROFILE, "--profile", "text").code).toBe(0);
  });
});

describe("renown strip (§1.7)", () => {
  test("a clean file streams through byte-identical on stdout", () => {
    const { code, stdout } = renown("strip", CLEAN);
    expect(code).toBe(0);
    expect(stdout).toBe(readFileSync(CLEAN, "utf8"));
  });

  test("annotations are stripped from stdout output", () => {
    const { code, stdout } = renown("strip", TAGGED);
    expect(code).toBe(0);
    expect(stdout).toBe("hi\n");
  });

  test("--json wraps ok output", () => {
    const { code, stdout } = renown("strip", TAGGED, "--json");
    expect(code).toBe(0);
    expect(JSON.parse(stdout.trim())).toEqual({ ok: true, output: "hi\n" });
  });

  test("--json carries diagnostics on failure", () => {
    const { code, stdout } = renown("strip", BROKEN, "--json");
    expect(code).toBe(1);
    const parsed = JSON.parse(stdout.trim()) as { ok: boolean; diagnostics: { code: string }[] };
    expect(parsed.ok).toBe(false);
    expect(parsed.diagnostics.map((d) => d.code)).toContain("RN001");
  });

  test("the m1 demo path: strip fixture .rn reproduces the .md twin", () => {
    const { code, stdout } = renown("strip", fileURLToPath(RAG_AS_RULE_RN));
    expect(code).toBe(0);
    expect(stdout).toBe(readFileSync(fileURLToPath(RAG_AS_RULE_MD), "utf8"));
  });

  test("--profile markdown strips unknown extensions on request", () => {
    const p = tmpFile("aside.xyz", "{<x ^t>}\n");
    const { code, stdout } = renown("strip", p, "--profile", "markdown");
    expect(code).toBe(0);
    expect(stdout).toBe("x\n");
  });
});

describe("usage and IO errors exit 2 (§1.7)", () => {
  test("no arguments is a usage error", () => {
    expect(renown().code).toBe(2);
  });

  test("an unknown verb is a usage error", () => {
    expect(renown("frobnicate", CLEAN).code).toBe(2);
  });

  test("a missing file is an IO error", () => {
    expect(renown("check", join(dir, "does-not-exist.rn")).code).toBe(2);
  });

  test("a directory path is an IO error", () => {
    expect(renown("check", dir).code).toBe(2);
  });

  test("an unknown flag is a usage error", () => {
    expect(renown("check", CLEAN, "--frobnicate").code).toBe(2);
  });
});

describe("index manifest and demo artifacts (§1.8, architecture §4.4–§4.5)", () => {
  test("src/index.ts re-exports the §1.1–§1.6 function surface flat", async () => {
    const idx = await import("../src/index.ts");
    for (const fn of [
      "parseDocument", "stripDocument", "validateGraph", "writtenTags", "fullTags",
      "metaTree", "occurrenceLexeme", "canonicalizeModifier", "exactEquals", "exactKey",
      "canonicalDecimal", "compareDecimal", "parseRagLexeme", "profileForPath",
    ]) {
      expect(typeof (idx as Record<string, unknown>)[fn]).toBe("function");
    }
  });

  test("src/index.ts re-exports profiles, pattern, and boundary validators", async () => {
    const idx = (await import("../src/index.ts")) as Record<string, unknown>;
    expect(idx.markdownProfile).toBeDefined();
    expect(idx.textProfile).toBeDefined();
    expect(idx.ragNamePattern).toBeInstanceOf(RegExp);
    for (const v of ["sequenceId", "ragId", "ragName", "ragLexeme", "sequence", "rag"]) {
      expect(idx[v]).toBeDefined();
    }
  });

  test("the cli itself is not re-exported (§1.7)", async () => {
    const idx = (await import("../src/index.ts")) as Record<string, unknown>;
    for (const key of Object.keys(idx)) {
      expect(key).not.toMatch(/^(cli|main|runCli)$/i);
    }
  });

  test("checkpoints/m1-demo.sh exists and exercises renown", () => {
    const p = join(REPO_ROOT, "checkpoints", "m1-demo.sh");
    expect(existsSync(p)).toBe(true);
    const body = readFileSync(p, "utf8");
    expect(body.length).toBeGreaterThan(0);
    expect(body).toContain("renown");
  });

  test("conformance/node-smoke.mjs exists", () => {
    const p = join(REPO_ROOT, "conformance", "node-smoke.mjs");
    expect(existsSync(p)).toBe(true);
    expect(readFileSync(p, "utf8").length).toBeGreaterThan(0);
  });

  test("package.json gains the renown bin entry", () => {
    const pkg = JSON.parse(readFileSync(join(REPO_ROOT, "packages", "renown-core", "package.json"), "utf8")) as {
      bin?: Record<string, string>;
    };
    expect(pkg.bin?.renown).toBeDefined();
    expect(pkg.bin!.renown).toContain("cli");
  });

  test("the root workspace gains a renown script", () => {
    const pkg = JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf8")) as {
      scripts?: Record<string, string>;
    };
    expect(pkg.scripts?.renown).toBeDefined();
  });
});
