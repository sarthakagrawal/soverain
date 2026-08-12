/**
 * Red-phase suite for conformance/renown-index/dataset-and-verbs.ts — the R1
 * fan-in: the real CLI over the real mixed corpus.
 * Contract: specs/contracts/r1-interfaces.md §5.2.3 — index the m2 query
 * corpus + the §5.1 code corpus into a temp SOVERAIN_HOME with `--profiles
 * code`, end-to-end over the real CLI (subprocess): every §2 verb's envelope
 * validates against its pinned schema string and shape; `export` →
 * `full_pairs` cross-check vs `queryScope` (§2.5.1); the `adopt --write`
 * round-trip property (§2.3) on a temp copy; `compile --map` invariants
 * (§2.4); the §2.1.2/.6 not-installed messages byte-exact for the nine future
 * verbs and `query --expand-same-as`; default-walk byte identity vs an
 * m2-only index of the same corpus. Owns `checkpoints/r1-demo.sh` and
 * `conformance/node-smoke-r1.mjs`.
 *
 * Module surface under test (implemented by this task):
 *   openR1Corpus(): R1Session — copies the query corpus to the temp root and
 *     the renown-profiles corpus under `profiles/` (ts/, py/, real-world/
 *     preserved), indexes via the CLI with `--profiles code` under a temp
 *     SOVERAIN_HOME; exposes { corpusRoot, home, dbPath,
 *     documents(): readonly {path, profile, status}[], close() }.
 *   checkVerbEnvelopes(session): string | null;
 *   checkFullPairsVsQueryScope(session): string | null;
 *   checkAdoptWriteRoundTrip(): string | null;
 *   checkCompileMapInvariants(session): string | null;
 *   checkNotInstalledMessages(): string | null;   // exact line + "\n", §2.1.2
 *   checkDefaultWalkByteIdentity(): string | null;
 * Checkers return null when the pin holds, else a counterexample string.
 *
 * Single subtask: 11 tests must pass.
 */
import { describe, test, expect } from "bun:test";
import { existsSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as RIDX from "../../packages/renown-index/src/index.ts";
import * as PROFILES from "../../packages/renown-profiles-code/src/index.ts";
import * as M from "./dataset-and-verbs.ts";

const DEMO = fileURLToPath(new URL("../../checkpoints/r1-demo.sh", import.meta.url));
const SMOKE = fileURLToPath(new URL("../node-smoke-r1.mjs", import.meta.url));
const ERRORS_TS = fileURLToPath(new URL("../../packages/renown-index/src/errors.ts", import.meta.url));

interface Session {
  readonly corpusRoot: string;
  documents(): readonly { path: string; profile: string; status: string }[];
  close(): void;
}

type Checker = (session: Session) => string | null;
const checker = (name: string): Checker => {
  const value = (M as Record<string, unknown>)[name];
  if (typeof value !== "function") throw new Error(`dataset-and-verbs.ts does not export ${name}()`);
  return value as Checker;
};

let cached: Session | null = null;
const session = (): Session => {
  if (cached === null) {
    const open = (M as Record<string, unknown>)["openR1Corpus"];
    if (typeof open !== "function") throw new Error("dataset-and-verbs.ts does not export openR1Corpus()");
    cached = (open as () => Session)();
  }
  return cached;
};

describe("module wiring", () => {
  test("exports the session opener and the six checkers", () => {
    expect(typeof (M as Record<string, unknown>)["openR1Corpus"]).toBe("function");
    for (const name of [
      "checkVerbEnvelopes",
      "checkFullPairsVsQueryScope",
      "checkAdoptWriteRoundTrip",
      "checkCompileMapInvariants",
      "checkNotInstalledMessages",
      "checkDefaultWalkByteIdentity",
    ]) {
      expect(typeof (M as Record<string, unknown>)[name]).toBe("function");
    }
  });
});

describe("the mixed corpus indexes with --profiles code (§5.2.3)", () => {
  test("code documents index under their code profiles; exactly the expected documents fail", () => {
    const documents = session().documents();
    const byPath = new Map(documents.map((d) => [d.path, d]));
    expect(byPath.get("profiles/ts/basic.ts")?.profile).toBe("ts-js");
    expect(byPath.get("profiles/ts/annotated.ts.rn")?.profile).toBe("ts-js");
    expect(byPath.get("profiles/py/docstrings.py")?.profile).toBe("python");
    expect(byPath.get("profiles/py/annotated.py.rn")?.profile).toBe("python");
    expect(byPath.get("worked-example.rn")?.profile).toBe("markdown");
    const failed = documents
      .filter((d) => d.status === "failed")
      .map((d) => d.path)
      .sort();
    expect(failed).toEqual(["profiles/py/unterminated.py", "profiles/ts/unterminated.ts", "violations.rn"]);
  });

  test("every §2 verb's envelope validates against its pinned schema string and shape", () => {
    expect(checker("checkVerbEnvelopes")(session())).toBeNull();
  });

  test("scope answers recomputed from full_pairs equal queryScope (§2.5.1)", () => {
    expect(checker("checkFullPairsVsQueryScope")(session())).toBeNull();
  });

  test("adopt --write on a temp copy satisfies the §2.3 round-trip property", () => {
    expect((checker("checkAdoptWriteRoundTrip") as () => string | null)()).toBeNull();
  });

  test("compile --map holds the §2.4 invariants: total, strictly increasing, identity for code and text", () => {
    expect(checker("checkCompileMapInvariants")(session())).toBeNull();
  });

  test("the nine future verbs and query --expand-same-as print their §2.1.2/.6 lines byte-exactly", () => {
    expect((checker("checkNotInstalledMessages") as () => string | null)()).toBeNull();
  });

  test("the default walk stays byte-identical to an m2-only index of the same corpus (§0.4.1)", () => {
    expect((checker("checkDefaultWalkByteIdentity") as () => string | null)()).toBeNull();
  });
});

describe("demo artifacts owned by this task (§5.2.3)", () => {
  test("checkpoints/r1-demo.sh exists, is executable, and exercises the wave", () => {
    expect(existsSync(DEMO)).toBe(true);
    expect((statSync(DEMO).mode & 0o100) !== 0).toBe(true);
    const text = readFileSync(DEMO, "utf8");
    expect(text).toContain("--profiles code");
    expect(text).toContain("node-smoke-r1");
    expect(text).toContain("renown export");
    expect(text).toContain("renown ast");
  });

  test("conformance/node-smoke-r1.mjs builds renown-profiles-code and imports its dist root under stock Node", () => {
    expect(existsSync(SMOKE)).toBe(true);
    const text = readFileSync(SMOKE, "utf8");
    expect(text).toContain("tsc -b");
    expect(text).toContain("renown-profiles-code");
    expect(text).toContain("dist/");
  });
});

describe("the wave's package surfaces, complete at fan-in (§0.5)", () => {
  test("both package roots export the full R1 surface; errors.ts carries RX009/RX010", () => {
    for (const name of [
      "parseRegistryFile",
      "mergeRegistryLayers",
      "loadRegistryEnvironment",
      "environmentDigest",
      "checkDeclarations",
      "EMPTY_ENVIRONMENT",
      "indexCorpus",
      "astDocument",
      "adoptScan",
      "adoptRewrite",
      "compileWithMap",
      "exportDataset",
    ]) {
      expect((RIDX as Record<string, unknown>)[name]).toBeDefined();
    }
    for (const name of [
      "tsJsProfile",
      "pythonProfile",
      "codeProfileByName",
      "profileForPathExtended",
      "parseHostDocument",
      "stripHostDocument",
      "hostParserFor",
      "RenownProfilesError",
    ]) {
      expect((PROFILES as Record<string, unknown>)[name]).toBeDefined();
    }
    const errorsSource = readFileSync(ERRORS_TS, "utf8");
    expect(errorsSource).toContain("RX009");
    expect(errorsSource).toContain("RX010");
  });
});
