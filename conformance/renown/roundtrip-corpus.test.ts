/**
 * Red-phase suite for conformance/renown/roundtrip-and-guarantees.ts,
 * subtask 1: G10 real-corpus round-trip + G12 source-line stability.
 * Contract: specs/contracts/r1-interfaces.rn §5.2.2 st1 — every tracked repo
 * `.md`/`.rn` file that passes `check` strips cleanly; files inside G10's
 * clean-input hypothesis (no digraphs, no escape spellings) strip to
 * THEMSELVES byte-identically; strip output that re-enters the hypothesis is
 * a strip fixpoint (escape rewrites legally re-activate digraphs — measured
 * on main: renown-spec-0.7.md — so idempotence is claimed exactly where G10's
 * hypothesis holds, renown-spec §10.2 G10); the known-divergence fixtures
 * fail LOUDLY (indented-code-digraph.md → RN001, sequence-over-indented-code
 * → RN008) and are the only tracked prose failures; G12 over the §5.1 code
 * corpus + `.txt`: stripHostDocument / text-profile strip preserve physical
 * line count and order exactly, and the deletion-only alignment is the
 * identity (the §2.4 map semantics, asserted without importing compile.ts —
 * task #12 does not depend on task #6).
 *
 * Module surface under test (st1 exports of roundtrip-and-guarantees.ts):
 *   listTrackedProseFiles(): readonly string[];  // absolute; tracked *.md,
 *     // *.rn; dot-segment paths excluded; only where M1 profileForPath
 *     // dispatches (compound `.ts.rn`/`.py.rn` names fall to the C-stream)
 *   checkG10RoundTrip(): string | null;
 *   checkG10CleanIdentity(): string | null;
 *   checkKnownDivergencesFailLoudly(): string | null;
 *   checkG12CodeCorpus(): string | null;
 * Checkers return null when the law holds, else a counterexample string.
 *
 * Subtask 1 of 2: 8 tests must pass.
 */
import { describe, test, expect, setDefaultTimeout } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { stripHostDocument, tsJsProfile } from "../../packages/renown-profiles-code/src/index.ts";
import * as R from "./roundtrip-and-guarantees.ts";

const ANNOTATED_TS = new URL("../fixtures/renown-profiles/ts/annotated.ts.rn", import.meta.url);

// {<The full tracked corpus is walked without filtering or weakening any assertion. The r15 and
// r16 runs on 2026-09-16 measured the two complete walks at 83 to 104 seconds, exceeding the old
// one-minute limit. Allow three minutes per test so these integrity checks can finish on the
// measured host, while retaining a finite bound. Evidence: audit-repair-r15/r15-local-renown-targeted.log,
// audit-repair-r15/r15-local-renown-targeted-rerun.log, and audit-repair-r16/r16-local-renown-targeted.log
// under .soverain-dev/clean-main-completion/one-shot-20260915. ^why ^measurement ^test-budget>}
setDefaultTimeout(180_000);

const fn = (name: string): (() => string | null) => {
  const value = (R as Record<string, unknown>)[name];
  if (typeof value !== "function") throw new Error(`roundtrip-and-guarantees.ts does not export ${name}()`);
  return value as () => string | null;
};

describe("st1 wiring", () => {
  test("exports the corpus walker and the four st1 checkers", () => {
    expect(typeof (R as Record<string, unknown>)["listTrackedProseFiles"]).toBe("function");
    for (const name of [
      "checkG10RoundTrip",
      "checkG10CleanIdentity",
      "checkKnownDivergencesFailLoudly",
      "checkG12CodeCorpus",
    ]) {
      expect(typeof (R as Record<string, unknown>)[name]).toBe("function");
    }
  });

  test("the tracked prose corpus is real: absolute existing paths, README.md and the worked example in, compounds out", () => {
    const files = (R as { listTrackedProseFiles(): readonly string[] }).listTrackedProseFiles();
    expect(files.length).toBeGreaterThan(50);
    for (const file of files) {
      expect(file.startsWith("/")).toBe(true);
    }
    expect(files.filter((file) => existsSync(file)).length).toBe(files.length);
    expect(files.some((file) => file.endsWith("/README.md"))).toBe(true);
    expect(files.some((file) => file.endsWith("query-corpus/worked-example.rn"))).toBe(true);
    // Compound code fixtures have no M1 profile and belong to the C stream.
    expect(files.some((file) => file.endsWith(".ts.rn") || file.endsWith(".py.rn"))).toBe(false);
  });
});

describe("G10 over the real corpus (§5.2.2 st1)", () => {
  test("every tracked prose file that passes check strips, and clean output is a strip fixpoint", () => {
    expect(fn("checkG10RoundTrip")()).toBeNull();
  });

  test("files inside the clean-input hypothesis strip to themselves byte-identically", () => {
    expect(fn("checkG10CleanIdentity")()).toBeNull();
  });

  test("the known-divergence fixtures fail loudly with their measured codes, never skipped", () => {
    expect(fn("checkKnownDivergencesFailLoudly")()).toBeNull();
  });
});

describe("G12 over the code corpus (§5.2.2 st1)", () => {
  test("checkG12CodeCorpus: line count and order survive every code/text strip, alignment is the identity", () => {
    expect(fn("checkG12CodeCorpus")()).toBeNull();
  });

  test("spot vector: stripping annotated.ts.rn preserves the line count and leaves opaque lines in place", () => {
    const source = readFileSync(fileURLToPath(ANNOTATED_TS), "utf8");
    const outcome = stripHostDocument(source, "annotated.ts.rn" as never, tsJsProfile) as unknown as {
      ok: boolean;
      output?: string;
    };
    expect(outcome.ok).toBe(true);
    const sourceLines = source.split("\n");
    const outputLines = outcome.output!.split("\n");
    expect(outputLines.length).toBe(sourceLines.length);
    expect(outputLines[sourceLines.indexOf('  return "Q3";')]).toBe('  return "Q3";');
  });

  test("the corpus checks are deterministic across runs", () => {
    expect(fn("checkG10RoundTrip")()).toBeNull();
    expect(fn("checkG12CodeCorpus")()).toBeNull();
  });
});
