/**
 * Red-phase suite for packages/renown-index/src/cli.ts — the R1 table-driven
 * verb router (written once for the program, then frozen).
 * Contract: specs/contracts/r1-interfaces.rn §2.1 — the seventeen-verb table;
 * byte behavior preserved for check|strip|index|query (§2.1.1); lazy dispatch
 * with computed specifiers and the sanctioned dangling message (§2.1.2);
 * profile-resolution rule (§2.1.3) keeps the RN101 path; `--profiles` accepts
 * only the literal `code` (§2.1.5); identity flags delegate the whole
 * invocation (§2.1.6); usage lists all seventeen verbs, exit 2 (§2.1.7).
 * Normative: renown-spec-1.0.md §13.1 (verbs).
 *
 * Amended at R2 pre-dispatch (architecture.rn §2.5 step 3a, ADR-0008): the
 * §2.1.2/.6 not-yet-installed byte-checks were R1-scoped by construction —
 * r1 §5.2.3 asserts each message only *until* the package exists. They are
 * now resolution-conditional: each future package is probed with a dynamic
 * import; while absent the pinned stderr line and exit 2 are asserted
 * byte-exactly, and once the package resolves the same invocation must reach
 * the delegate (exit 0 or the verb's own usage error — never the dangling
 * line). Every other test is unchanged.
 *
 * Single subtask: 10 tests must pass.
 */
import { describe, test, expect } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { RAG_AS_RULE_RN } from "../../../conformance/fixtures.ts";
import * as FIX from "../../../conformance/fixtures-m2.ts";

const CLI = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
const CORE_CLI = fileURLToPath(new URL("../../renown-core/src/cli.ts", import.meta.url));

const fixtureText = (name: string): string =>
  readFileSync(fileURLToPath((FIX as Record<string, unknown>)[name] as URL), "utf8");

function run(args: readonly string[], options?: { readonly cwd?: string; readonly home?: string }) {
  const out = spawnSync(process.execPath, [CLI, ...args], {
    encoding: "utf8",
    cwd: options?.cwd,
    env: { ...process.env, ...(options?.home === undefined ? {} : { SOVERAIN_HOME: options.home }) },
  });
  return { code: out.status, stdout: out.stdout ?? "", stderr: out.stderr ?? "" };
}

function runCore(args: readonly string[]) {
  const out = spawnSync(process.execPath, [CORE_CLI, ...args], { encoding: "utf8" });
  return { code: out.status, stdout: out.stdout ?? "", stderr: out.stderr ?? "" };
}

/** §2.1.2's resolution probe: a future package "exists" exactly when its root imports. */
async function installed(pkg: string): Promise<boolean> {
  try {
    await import(pkg);
    return true;
  } catch {
    return false;
  }
}

const ALL_VERBS = [
  "check",
  "strip",
  "index",
  "query",
  "compile",
  "ast",
  "adopt",
  "export",
  "algebra",
  "entities",
  "judge",
  "calibrate",
  "pool",
  "report",
  "similar",
  "lsp",
  "mcp",
] as const;

/** §2.1.2's sanctioned dangling pattern, verb → owning future package. */
const FUTURE: readonly (readonly [string, string])[] = [
  ["algebra", "@soverain/renown-algebra"],
  ["entities", "@soverain/renown-identity"],
  ["judge", "@soverain/renown-identity"],
  ["calibrate", "@soverain/renown-calibrate"],
  ["pool", "@soverain/renown-calibrate"],
  ["report", "@soverain/renown-calibrate"],
  ["similar", "@soverain/renown-embed"],
  ["lsp", "@soverain/renown-lsp"],
  ["mcp", "@soverain/renown-mcp"],
];

const scratch = mkdtempSync(join(tmpdir(), "r1-cli-"));
const CLEAN = join(scratch, "clean.rn");
writeFileSync(CLEAN, "{<hello ^wink5>}\n");
const NO_PROFILE = join(scratch, "mystery.xyz");
writeFileSync(NO_PROFILE, "plain prose, no profile for this extension\n");

function buildCorpus(withViolations: boolean) {
  const root = mkdtempSync(join(tmpdir(), "r1-cli-corpus-"));
  const home = mkdtempSync(join(tmpdir(), "r1-cli-home-"));
  mkdirSync(join(root, "sub"));
  writeFileSync(join(root, "sub", "worked-example.rn"), fixtureText("QUERY_WORKED_EXAMPLE"));
  writeFileSync(join(root, "modifiers.rn"), fixtureText("QUERY_MODIFIERS"));
  writeFileSync(join(root, "renown-registry.json"), fixtureText("QUERY_CORPUS_REGISTRY"));
  if (withViolations) writeFileSync(join(root, "violations.rn"), fixtureText("QUERY_VIOLATIONS"));
  return { root, home, db: join(home, "explicit.db") };
}

describe("the seventeen-verb table (§2.1.7)", () => {
  test("no verb, --help, and an unknown verb print usage naming all seventeen verbs, exit 2", () => {
    for (const args of [[], ["--help"], ["frobnicate"]] as const) {
      const out = run(args as readonly string[]);
      expect(out.code).toBe(2);
      const text = out.stdout + out.stderr;
      for (const verb of ALL_VERBS) {
        expect(new RegExp(`\\b${verb}\\b`).test(text)).toBe(true);
      }
    }
  });
});

describe("byte behavior preserved (§2.1.1)", () => {
  test("check --json bytes and exit equal the renown-core bin over fixture #1", () => {
    const fixture = fileURLToPath(RAG_AS_RULE_RN);
    const ours = run(["check", fixture, "--json"]);
    const core = runCore(["check", fixture, "--json"]);
    expect(ours.code).toBe(core.code);
    expect(ours.stdout).toBe(core.stdout);
  });

  test("strip raw bytes equal the renown-core bin, with and without --profile", () => {
    const fixture = fileURLToPath(RAG_AS_RULE_RN);
    const ours = run(["strip", fixture]);
    const core = runCore(["strip", fixture]);
    expect(ours.code).toBe(core.code);
    expect(ours.stdout).toBe(core.stdout);
    const oursText = run(["strip", CLEAN, "--profile", "text"]);
    const coreText = runCore(["strip", CLEAN, "--profile", "text"]);
    expect(oursText.code).toBe(coreText.code);
    expect(oursText.stdout).toBe(coreText.stdout);
  });

  test("index keeps the m2 json shape and exit codes through the router", () => {
    const ok = buildCorpus(false);
    const okOut = run(["index", ok.root, "--db", ok.db, "--json"], { home: ok.home });
    expect(okOut.code).toBe(0);
    const okParsed = JSON.parse(okOut.stdout.trim()) as { ok: boolean; report: { parsed: number } };
    expect(okParsed.ok).toBe(true);
    expect(okParsed.report.parsed).toBe(2);
    const bad = buildCorpus(true);
    const badOut = run(["index", bad.root, "--db", bad.db, "--json"], { home: bad.home });
    expect(badOut.code).toBe(1);
    const badParsed = JSON.parse(badOut.stdout.trim()) as {
      failedDocuments: readonly { path: string }[];
    };
    expect(badParsed.failedDocuments.map((f) => f.path)).toEqual(["violations.rn"]);
  });

  test("query keeps the m2 shapes: written and scope answers over the worked example", () => {
    const c = buildCorpus(false);
    run(["index", c.root, "--db", c.db], { home: c.home });
    const written = run(["query", "--written", "^deadpan", "--root", c.root, "--db", c.db, "--json"], {
      home: c.home,
    });
    expect(written.code).toBe(0);
    const writtenParsed = JSON.parse(written.stdout.trim()) as { kind: string; matches: readonly unknown[] };
    expect(writtenParsed.kind).toBe("written");
    expect(writtenParsed.matches.length).toBe(2);
    const scope = run(["query", "--scope", "^deadpan", "--root", c.root, "--db", c.db, "--json"], {
      home: c.home,
    });
    expect(scope.code).toBe(0);
    const scopeParsed = JSON.parse(scope.stdout.trim()) as { kind: string; matches: readonly unknown[] };
    expect(scopeParsed.kind).toBe("scope");
    expect(scopeParsed.matches.length).toBe(1);
  });

  test("missing files keep exiting 2; the RN101 path survives the router as exit 1", () => {
    expect(run(["check", join(scratch, "absent.rn")]).code).toBe(2);
    expect(run(["strip", join(scratch, "absent.rn")]).code).toBe(2);
    const out = run(["check", NO_PROFILE, "--json"]);
    expect(out.code).toBe(1);
    const parsed = JSON.parse(out.stdout.trim()) as { ok: boolean; diagnostics: readonly { code: string }[] };
    expect(parsed.ok).toBe(false);
    expect(parsed.diagnostics.length).toBe(1);
    expect(parsed.diagnostics[0]!.code).toBe("RN101");
  });
});

describe("lazy dispatch and the sanctioned dangling pattern (§2.1.2)", () => {
  test("every future-package verb prints the exact not-yet-installed line while absent and delegates once installed", async () => {
    for (const [verb, pkg] of FUTURE) {
      const out = run([verb], { cwd: scratch, home: mkdtempSync(join(tmpdir(), "r1-cli-probe-")) });
      if (await installed(pkg)) {
        // The package exists: the router must reach the delegate. The verb's
        // own outcome (success or its usage error) is its own contract; the
        // dangling line may never reappear (§2.1.2, r1 §5.2.3 R1-scoped).
        expect(out.stderr).not.toContain("not yet installed");
      } else {
        expect(out.code).toBe(2);
        expect(out.stdout).toBe("");
        expect(out.stderr).toBe(`renown ${verb}: not yet installed (provided by ${pkg})\n`);
      }
    }
  });

  test("cli.ts loads verb modules only through computed specifiers read from the table", () => {
    const source = readFileSync(CLI, "utf8");
    // No string literal may sit inside an import() call (§2.1.2).
    expect(/import\(\s*["'`]/.test(source)).toBe(false);
    // No future package may be statically imported; each appears in the table.
    for (const [, pkg] of FUTURE) {
      expect(source.includes(pkg)).toBe(true);
      expect(new RegExp(`from\\s+["']${pkg}["']`).test(source)).toBe(false);
    }
  });
});

describe("identity flags and --profiles validation (§2.1.5–§2.1.6)", () => {
  test("--expand-same-as and --identity-class each delegate: the exact identity line while absent, never afterwards", async () => {
    const expected = "renown query: identity expansion requires @soverain/renown-identity (not yet installed)\n";
    const probeHome = mkdtempSync(join(tmpdir(), "r1-cli-idprobe-"));
    const expand = run(["query", "--expand-same-as", "acme", "--written", "^deadpan"], { cwd: scratch, home: probeHome });
    const cls = run(["query", "--identity-class", "orgs", "--written", "^deadpan"], { cwd: scratch, home: probeHome });
    expect(expand.code).toBe(2);
    expect(cls.code).toBe(2);
    if (await installed("@soverain/renown-identity")) {
      // Delegation reached the package: these invocations are its own usage
      // errors (bad threshold / unknown class), never the dangling line.
      expect(expand.stderr).not.toContain("not yet installed");
      expect(cls.stderr).not.toContain("not yet installed");
    } else {
      expect(expand.stderr).toBe(expected);
      expect(cls.stderr).toBe(expected);
    }
  });

  test("index --profiles accepts only the literal `code`: anything else is a usage error, exit 2", () => {
    const c = buildCorpus(false);
    expect(run(["index", c.root, "--db", c.db, "--profiles", "prose"], { home: c.home }).code).toBe(2);
    expect(run(["index", c.root, "--db", c.db, "--profiles", "ts-js"], { home: c.home }).code).toBe(2);
  });
});
