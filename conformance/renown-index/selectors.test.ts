/**
 * Red-phase suite for conformance/renown-index/selectors.ts
 * Contract: specs/contracts/m2-interfaces.md §5.2 (worked-example pins §6.7,
 * overlap vectors §6.5, G4 bare-occurrence split; first run computes
 * conformance/fixtures/renown/query-expected.json, self-checks it, then the
 * file freezes `[ADR-0006]`), §5.3 (this task extends fixtures-m2.ts with
 * QUERY_EXPECTED). Normative: renown-spec-1.0.md §6.4–§6.7, §10.2 G4.
 *
 * Module surface under test (implemented by this task):
 *   openQueryCorpus(): QueryCorpusSession — copies the §5.1 query corpus into
 *     a temp corpus root, indexes it under a temp SOVERAIN_HOME, and returns
 *     { corpusRoot, handle, close() }.
 *   checkWorkedExample(session): string | null — the five §6.7 pins.
 *   checkOverlapVectors(session): string | null — the §6.5 vectors.
 *   checkExactBareVectors(session): string | null — G4: modifier-free exact
 *     sees bare occurrences; overlap never does.
 *   checkFrozenVectors(session): string | null — recomputes the full result
 *     records (ids included) and compares them to the frozen
 *     query-expected.json.
 * Each checker returns null when the pin holds, else a human-readable
 * counterexample (M1 propositions.ts convention).
 *
 * Single subtask: 10 tests must pass.
 */
import { describe, test, expect } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as S from "./selectors.ts";
import * as FIX from "../fixtures-m2.ts";

const EXPECTED_PATH = fileURLToPath(new URL("../fixtures/renown/query-expected.json", import.meta.url));

type Session = { readonly corpusRoot: string; close(): void };
type Checker = (session: Session) => string | null;
const checker = (name: string): Checker => {
  const fn = (S as Record<string, unknown>)[name];
  if (typeof fn !== "function") throw new Error(`selectors.ts does not export ${name}()`);
  return fn as Checker;
};
const open = (): Session => {
  const fn = (S as Record<string, unknown>)["openQueryCorpus"];
  if (typeof fn !== "function") throw new Error("selectors.ts does not export openQueryCorpus()");
  return (fn as () => Session)();
};

describe("module wiring", () => {
  test("exports the session opener and the four checkers", () => {
    expect(typeof (S as Record<string, unknown>)["openQueryCorpus"]).toBe("function");
    for (const name of ["checkWorkedExample", "checkOverlapVectors", "checkExactBareVectors", "checkFrozenVectors"]) {
      expect(typeof (S as Record<string, unknown>)[name]).toBe("function");
    }
  });

  test("openQueryCorpus materializes the §5.1 corpus in a temp root", () => {
    const session = open();
    expect(existsSync(session.corpusRoot)).toBe(true);
    expect(existsSync(`${session.corpusRoot}/worked-example.rn`)).toBe(true);
    expect(existsSync(`${session.corpusRoot}/modifiers.rn`)).toBe(true);
    session.close();
  });
});

describe("the pinned selector semantics (§5.2)", () => {
  test("the §6.7 worked example holds", () => {
    const session = open();
    expect(checker("checkWorkedExample")(session)).toBeNull();
    session.close();
  });

  test("the §6.5 overlap vectors hold", () => {
    const session = open();
    expect(checker("checkOverlapVectors")(session)).toBeNull();
    session.close();
  });

  test("G4: modifier-free exact sees bare occurrences; overlap does not", () => {
    const session = open();
    expect(checker("checkExactBareVectors")(session)).toBeNull();
    session.close();
  });
});

describe("the frozen golden vectors (§5.2, golden-vector pattern)", () => {
  test("query-expected.json exists and parses as a non-empty JSON object", () => {
    expect(existsSync(EXPECTED_PATH)).toBe(true);
    const parsed = JSON.parse(readFileSync(EXPECTED_PATH, "utf8")) as Record<string, unknown>;
    expect(typeof parsed).toBe("object");
    expect(Object.keys(parsed).length).toBeGreaterThan(0);
  });

  test("fixtures-m2.ts exports QUERY_EXPECTED naming the frozen file (§5.3)", () => {
    const url = (FIX as Record<string, unknown>)["QUERY_EXPECTED"];
    expect(url instanceof URL).toBe(true);
    expect(fileURLToPath(url as URL)).toBe(EXPECTED_PATH);
  });

  test("recomputed result records equal the frozen vectors", () => {
    const session = open();
    expect(checker("checkFrozenVectors")(session)).toBeNull();
    session.close();
  });

  test("the comparison is deterministic across sessions", () => {
    const first = open();
    const a = checker("checkFrozenVectors")(first);
    first.close();
    const second = open();
    const b = checker("checkFrozenVectors")(second);
    second.close();
    expect(a).toBeNull();
    expect(b).toBeNull();
  });

  test("the frozen records carry node identities (ids included, §5.2)", () => {
    const text = readFileSync(EXPECTED_PATH, "utf8");
    expect(text).toContain("worked-example.rn#b");
  });
});
