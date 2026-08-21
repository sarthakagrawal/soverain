/**
 * Red-phase suite for conformance/renown-index/reindex.ts
 * Contract: specs/contracts/m2-interfaces.md §5.2 (reindex idempotence §2.3.4,
 * hash-based invalidation, registry-digest invalidation, removed-file cleanup,
 * check|strip byte-identity of the unified CLI against the renown-core bin
 * over RAG_AS_RULE_RN; this task owns checkpoints/m2-demo.sh and
 * conformance/node-smoke-m2.mjs), §6.5 (the demo's expected failures are the
 * divergence fixtures plus violations.rn — exit 1 with exactly those is
 * green). architecture.rn §4 addendum 6 (per-stream node-smoke substitute).
 *
 * Module surface under test (implemented by this task):
 *   checkReindexIdempotence(): string | null
 *   checkMtimeOnlySkips(): string | null
 *   checkContentChangeReparses(): string | null
 *   checkRegistryDigestInvalidation(): string | null
 *   checkRemovedFileCleanup(): string | null
 *   checkCliByteIdentity(): string | null
 * Checkers build their own hermetic corpora (temp SOVERAIN_HOME) and return
 * null when the pin holds, else a counterexample string.
 *
 * Single subtask: 11 tests must pass.
 */
import { describe, test, expect } from "bun:test";
import { existsSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as R from "./reindex.ts";

const DEMO = fileURLToPath(new URL("../../checkpoints/m2-demo.sh", import.meta.url));
const SMOKE = fileURLToPath(new URL("../node-smoke-m2.mjs", import.meta.url));

const check = (name: string): (() => string | null) => {
  const value = (R as Record<string, unknown>)[name];
  if (typeof value !== "function") throw new Error(`reindex.ts does not export ${name}()`);
  return value as () => string | null;
};

describe("incremental reindex pins (§2.3, §5.2)", () => {
  test("module exports the six checkers", () => {
    for (const name of [
      "checkReindexIdempotence",
      "checkMtimeOnlySkips",
      "checkContentChangeReparses",
      "checkRegistryDigestInvalidation",
      "checkRemovedFileCleanup",
      "checkCliByteIdentity",
    ]) {
      expect(typeof (R as Record<string, unknown>)[name]).toBe("function");
    }
  });

  test("reindexing an unchanged corpus is a no-op with identical query results", () => {
    expect(check("checkReindexIdempotence")()).toBeNull();
  });

  test("invalidation is hash-based: an mtime-only touch skips", () => {
    expect(check("checkMtimeOnlySkips")()).toBeNull();
  });

  test("changing bytes reparses the changed document", () => {
    expect(check("checkContentChangeReparses")()).toBeNull();
  });

  test("a registry-digest change invalidates the corpus", () => {
    expect(check("checkRegistryDigestInvalidation")()).toBeNull();
  });

  test("removed files leave no rows behind", () => {
    expect(check("checkRemovedFileCleanup")()).toBeNull();
  });
});

describe("unified-CLI byte identity (§2.5, m1 §1.7)", () => {
  test("check|strip through the front door equal the renown-core bin over fixture #1", () => {
    expect(check("checkCliByteIdentity")()).toBeNull();
  });
});

describe("demo artifacts owned by this task (§5.2, architecture.rn §4 addenda 6+9)", () => {
  test("checkpoints/m2-demo.sh exists and is executable", () => {
    expect(existsSync(DEMO)).toBe(true);
    expect((statSync(DEMO).mode & 0o100) !== 0).toBe(true);
  });

  test("the demo indexes the repo corpus under the dev SOVERAIN_HOME and runs the dev_plan query lines", () => {
    const text = readFileSync(DEMO, "utf8");
    expect(text).toContain(".soverain-dev");
    expect(text).toContain("renown index");
    expect(text).toContain("--inspect");
    expect(text).toContain("node-smoke-m2");
  });

  test("the demo names the expected failing documents — exit 1 with exactly those is the green outcome (§6.5)", () => {
    const text = readFileSync(DEMO, "utf8");
    expect(text).toContain("indented-code-digraph.md");
    expect(text).toContain("sequence-over-indented-code.md");
    expect(text).toContain("violations.rn");
  });

  test("conformance/node-smoke-m2.mjs builds both packages and imports the dist roots under stock Node", () => {
    expect(existsSync(SMOKE)).toBe(true);
    const text = readFileSync(SMOKE, "utf8");
    expect(text).toContain("tsc -b");
    expect(text).toContain("soverain-sqlite");
    expect(text).toContain("renown-index");
    expect(text).toContain("dist/");
  });
});
