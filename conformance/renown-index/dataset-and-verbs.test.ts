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
 * Amended at R2 pre-dispatch (architecture.md §2.5 step 3a, ADR-0008): the
 * not-installed byte-check was R1-scoped by construction — r1 §5.2.3 asserts
 * each message only *until* the owning package exists. The test is now
 * resolution-conditional: while no future package resolves it still runs
 * checkNotInstalledMessages() unchanged; once any resolves it verifies each
 * verb inline — the pinned line byte-exactly for still-absent packages,
 * delegation (never the dangling line) for installed ones. Every other test
 * is unchanged.
 *
 * Single subtask: 11 tests must pass.
 */
import { describe, test, expect } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, statSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as RIDX from "../../packages/renown-index/src/index.ts";
import * as PROFILES from "../../packages/renown-profiles-code/src/index.ts";
import * as M from "./dataset-and-verbs.ts";

const DEMO = fileURLToPath(new URL("../../checkpoints/r1-demo.sh", import.meta.url));
const SMOKE = fileURLToPath(new URL("../node-smoke-r1.mjs", import.meta.url));
const ERRORS_TS = fileURLToPath(new URL("../../packages/renown-index/src/errors.ts", import.meta.url));
const ROUTER_CLI = fileURLToPath(new URL("../../packages/renown-index/src/cli.ts", import.meta.url));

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

  test("the nine future verbs and query --expand-same-as print their §2.1.2/.6 lines byte-exactly until each package installs", async () => {
    const FUTURE: readonly (readonly [readonly string[], string, string])[] = [
      [["algebra"], "@soverain/renown-algebra", "renown algebra: not yet installed (provided by @soverain/renown-algebra)\n"],
      [["entities"], "@soverain/renown-identity", "renown entities: not yet installed (provided by @soverain/renown-identity)\n"],
      [["judge"], "@soverain/renown-identity", "renown judge: not yet installed (provided by @soverain/renown-identity)\n"],
      [["calibrate"], "@soverain/renown-calibrate", "renown calibrate: not yet installed (provided by @soverain/renown-calibrate)\n"],
      [["pool"], "@soverain/renown-calibrate", "renown pool: not yet installed (provided by @soverain/renown-calibrate)\n"],
      [["report"], "@soverain/renown-calibrate", "renown report: not yet installed (provided by @soverain/renown-calibrate)\n"],
      [["similar"], "@soverain/renown-embed", "renown similar: not yet installed (provided by @soverain/renown-embed)\n"],
      [["lsp"], "@soverain/renown-lsp", "renown lsp: not yet installed (provided by @soverain/renown-lsp)\n"],
      [["mcp"], "@soverain/renown-mcp", "renown mcp: not yet installed (provided by @soverain/renown-mcp)\n"],
      [
        ["query", "--expand-same-as", "0.8", "--written", "^deadpan"],
        "@soverain/renown-identity",
        "renown query: identity expansion requires @soverain/renown-identity (not yet installed)\n",
      ],
    ];
    // Probe from the ROUTER's own resolution scope (its package directory) —
    // conformance/ is a separate workspace member whose imports never see the
    // future packages, but the router's lazy `import()` resolves from
    // packages/renown-index/. A package "exists" exactly when the router's
    // specifier resolves there (entry file present).
    const resolved = new Set<string>();
    for (const pkg of new Set(FUTURE.map(([, p]) => p))) {
      try {
        Bun.resolveSync(pkg, dirname(ROUTER_CLI));
        resolved.add(pkg);
      } catch {
        // still absent — the byte-check below stays in force for it
      }
    }
    if (resolved.size === 0) {
      // Pure R1 state: the module's checker still owns the byte-exact sweep.
      expect((checker("checkNotInstalledMessages") as () => string | null)()).toBeNull();
      return;
    }
    const probeCwd = mkdtempSync(join(tmpdir(), "r1-fanin-probe-"));
    const probeHome = mkdtempSync(join(tmpdir(), "r1-fanin-probe-home-"));
    for (const [args, pkg, line] of FUTURE) {
      const out = spawnSync(process.execPath, [ROUTER_CLI, ...args], {
        encoding: "utf8",
        cwd: probeCwd,
        env: { ...process.env, SOVERAIN_HOME: probeHome },
      });
      const stderr = out.stderr ?? "";
      if (resolved.has(pkg)) {
        // Delegation reached the package; its own outcome (usage error or
        // success) applies — the dangling line may never reappear.
        expect(stderr).not.toContain("not yet installed");
      } else {
        expect(out.status).toBe(2);
        expect(stderr).toBe(line);
      }
    }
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
