/**
 * Red-phase suite for packages/renown-index/src/cli.ts (unified `renown` front door)
 * Contract: specs/contracts/m2-interfaces.rn §2.5 (four verbs; check|strip
 * byte-identical to m1-interfaces §1.7 and to the renown-core bin; index/query
 * --json shapes; --scope path-filter sugar; `*` only with --dimension; walk-up
 * root discovery, RX003; exit codes 0/1/2) and §2.5's root-manifest pin: the
 * root `renown` script repoint is the single sanctioned root-manifest edit of
 * Wave B (architecture.rn §2.3 Discrepancy 2, §4 addendum 7).
 *
 * Single subtask: 12 tests must pass.
 */
import { describe, test, expect } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { RAG_AS_RULE_RN } from "../../../conformance/fixtures.ts";
import * as FIX from "../../../conformance/fixtures-m2.ts";

const CLI = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
const CORE_CLI = fileURLToPath(new URL("../../renown-core/src/cli.ts", import.meta.url));
const ROOT_MANIFEST = fileURLToPath(new URL("../../../package.json", import.meta.url));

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

const scratch = mkdtempSync(join(tmpdir(), "rx-cli-"));
const CLEAN = join(scratch, "clean.rn");
writeFileSync(CLEAN, "{<hello ^wink5>}\n");
const BROKEN = join(scratch, "broken.rn");
writeFileSync(BROKEN, "x {<never closed\n");

interface Corpus {
  readonly root: string;
  readonly home: string;
  readonly db: string;
}

function buildCorpus(withViolations: boolean): Corpus {
  const root = mkdtempSync(join(tmpdir(), "rx-cli-corpus-"));
  const home = mkdtempSync(join(tmpdir(), "rx-cli-home-"));
  mkdirSync(join(root, "sub"));
  writeFileSync(join(root, "sub", "worked-example.rn"), fixtureText("QUERY_WORKED_EXAMPLE"));
  writeFileSync(join(root, "modifiers.rn"), fixtureText("QUERY_MODIFIERS"));
  writeFileSync(join(root, "renown-registry.json"), fixtureText("QUERY_CORPUS_REGISTRY"));
  if (withViolations) writeFileSync(join(root, "violations.rn"), fixtureText("QUERY_VIOLATIONS"));
  return { root, home, db: join(home, "explicit.db") };
}

describe("check|strip — byte-identical to the renown-core bin (§2.5, m1 §1.7)", () => {
  test("check: clean exits 0, broken exits 1 with diagnostics in --json", () => {
    expect(run(["check", CLEAN]).code).toBe(0);
    const broken = run(["check", BROKEN, "--json"]);
    expect(broken.code).toBe(1);
    const parsed = JSON.parse(broken.stdout.trim()) as { ok: boolean; diagnostics: readonly unknown[] };
    expect(parsed.ok).toBe(false);
    expect(parsed.diagnostics.length).toBeGreaterThan(0);
  });

  test("check --json bytes equal the renown-core bin over fixture #1", () => {
    const fixture = fileURLToPath(RAG_AS_RULE_RN);
    const ours = run(["check", fixture, "--json"]);
    const core = runCore(["check", fixture, "--json"]);
    expect(ours.code).toBe(core.code);
    expect(ours.stdout).toBe(core.stdout);
  });

  test("strip raw bytes equal the renown-core bin over fixture #1", () => {
    const fixture = fileURLToPath(RAG_AS_RULE_RN);
    const ours = run(["strip", fixture]);
    const core = runCore(["strip", fixture]);
    expect(ours.code).toBe(core.code);
    expect(ours.stdout).toBe(core.stdout);
  });

  test("unknown verbs and missing files exit 2", () => {
    expect(run(["frobnicate", CLEAN]).code).toBe(2);
    expect(run(["check", join(scratch, "absent.rn")]).code).toBe(2);
  });
});

describe("renown index (§2.5)", () => {
  test("the unified CLI advertises both grammars and family querying", () => {
    const out = run(["capabilities", "--json"]);
    expect(out.code).toBe(0);
    expect(JSON.parse(out.stdout.trim())).toEqual({
      ok: true,
      schema: "renown-capabilities/1",
      grammarVersions: ["renown/1.0", "renown/1.1"],
      familyAlgorithm: "base_ascii_v1",
      familyQuery: true,
    });
  });

  test("indexes a corpus and reports json {ok, report, failedDocuments}", () => {
    const c = buildCorpus(false);
    const out = run(["index", c.root, "--db", c.db, "--json"], { home: c.home });
    expect(out.code).toBe(0);
    const parsed = JSON.parse(out.stdout.trim()) as {
      ok: boolean;
      report: { parsed: number; failed: number };
      failedDocuments: readonly unknown[];
    };
    expect(parsed.ok).toBe(true);
    expect(parsed.report.parsed).toBe(2);
    expect(parsed.failedDocuments).toEqual([] as never);
    expect(existsSync(join(c.root, "lexemes"))).toBe(false);
  });

  test("a second 1.1 exact form automatically materializes one lowercase family card", () => {
    const root = mkdtempSync(join(tmpdir(), "rx-cli-family-"));
    const home = mkdtempSync(join(tmpdir(), "rx-cli-family-home-"));
    const db = join(home, "family.db");
    writeFileSync(join(root, "renown-registry.json"), fixtureText("QUERY_CORPUS_REGISTRY"));
    writeFileSync(join(root, "forms.rn"), "#!renown/1.1\n{<forms ^Sarthak ^sarthak>}\n");
    const out = run(["index", root, "--db", db, "--json"], { home });
    expect(out.code).toBe(0);
    const path = join(root, "lexemes", "sarthak.rn");
    expect(existsSync(path)).toBe(true);
    const source = readFileSync(path, "utf8");
    expect(source.startsWith("#!renown/1.1\n")).toBe(true);
    const card = JSON.parse(source.slice("#!renown/1.1\n".length)) as {
      baseFamily: string;
      forms: readonly { id: string; exactName: string }[];
    };
    expect(card.baseFamily).toBe("sarthak");
    expect(card.forms).toEqual([
      { id: "form1", exactName: "Sarthak", language: null, script: null },
      { id: "form2", exactName: "sarthak", language: null, script: null },
    ]);
    const family = run(["query", "--family", "SARTHAK", "--root", root, "--db", db, "--json"], { home });
    expect(family.code).toBe(0);
    const envelope = JSON.parse(family.stdout.trim()) as {
      schema: string;
      baseFamily: string;
      occurrences: readonly { exactName: string; exactLexeme: string }[];
    };
    expect(envelope.schema).toBe("renown-family-query/1");
    expect(envelope.baseFamily).toBe("sarthak");
    expect(envelope.occurrences.map((occurrence) => occurrence.exactName)).toEqual(["Sarthak", "sarthak"]);
    expect(envelope.occurrences.map((occurrence) => occurrence.exactLexeme)).toEqual(["Sarthak", "sarthak"]);
  });

  test("exits 1 when documents fail, listing each failed path with its diagnostics", () => {
    const c = buildCorpus(true);
    const out = run(["index", c.root, "--db", c.db, "--json"], { home: c.home });
    expect(out.code).toBe(1);
    const parsed = JSON.parse(out.stdout.trim()) as {
      failedDocuments: readonly { path: string; diagnostics: readonly { code: string }[] }[];
    };
    expect(parsed.failedDocuments.map((f) => f.path)).toEqual(["violations.rn"]);
    expect(parsed.failedDocuments[0]!.diagnostics.some((d) => d.code === "RN006")).toBe(true);
  });
});

describe("renown query (§2.5)", () => {
  test("--written with --root and --db answers the worked example in the pinned json shape", () => {
    const c = buildCorpus(false);
    run(["index", c.root, "--db", c.db], { home: c.home });
    const out = run(["query", "--written", "^deadpan", "--root", c.root, "--db", c.db, "--json"], { home: c.home });
    expect(out.code).toBe(0);
    const parsed = JSON.parse(out.stdout.trim()) as {
      ok: boolean;
      kind: string;
      matches: readonly { sequenceId: string }[];
      coverage: unknown;
      corpus: { documents: number; failed: number };
    };
    expect(parsed.ok).toBe(true);
    expect(parsed.kind).toBe("written");
    expect(parsed.matches.length).toBe(2);
    expect(parsed.coverage).toBeNull();
    expect(parsed.corpus.documents).toBe(2);
    expect(parsed.corpus.failed).toBe(0);
  });

  test("--scope with a trailing-slash non-selector is --under sugar and needs --written or --inspect", () => {
    const c = buildCorpus(false);
    run(["index", c.root, "--db", c.db], { home: c.home });
    const sugar = run(["query", "--scope", "sub/", "--written", "^deadpan", "--root", c.root, "--db", c.db, "--json"], {
      home: c.home,
    });
    expect(sugar.code).toBe(0);
    const parsed = JSON.parse(sugar.stdout.trim()) as { kind: string; matches: readonly unknown[] };
    expect(parsed.kind).toBe("written");
    expect(parsed.matches.length).toBe(2);
    const alone = run(["query", "--scope", "sub/", "--root", c.root, "--db", c.db, "--json"], { home: c.home });
    expect(alone.code).toBe(2);
  });

  test("--scope with a selector lexeme runs scope search", () => {
    const c = buildCorpus(false);
    run(["index", c.root, "--db", c.db], { home: c.home });
    const out = run(["query", "--scope", "^deadpan", "--root", c.root, "--db", c.db, "--json"], { home: c.home });
    expect(out.code).toBe(0);
    const parsed = JSON.parse(out.stdout.trim()) as { kind: string; matches: readonly { sequenceId: string }[] };
    expect(parsed.kind).toBe("scope");
    expect(parsed.matches.length).toBe(1);
  });

  test("`*` rides the selector lexeme only with --dimension; without it the query is invalid", () => {
    const c = buildCorpus(false);
    run(["index", c.root, "--db", c.db], { home: c.home });
    const bad = run(["query", "--written", "*[0,0.2]", "--root", c.root, "--db", c.db, "--json"], { home: c.home });
    expect(bad.code).toBe(2);
    const good = run(
      ["query", "--written", "*[0,1]", "--dimension", "salience", "--root", c.root, "--db", c.db, "--json"],
      { home: c.home },
    );
    expect(good.code).toBe(0);
    const parsed = JSON.parse(good.stdout.trim()) as { ok: boolean; coverage: { declaredNames: readonly string[] } };
    expect(parsed.ok).toBe(true);
    expect(parsed.coverage.declaredNames).toEqual(["salience"]);
  });

  test("--root defaults to the nearest indexed ancestor of cwd; none is RX003 exit 2", () => {
    const c = buildCorpus(false);
    run(["index", c.root], { home: c.home }); // default db under $SOVERAIN_HOME/renown/index.db
    const fromInside = run(["query", "--written", "^deadpan", "--json"], { cwd: join(c.root, "sub"), home: c.home });
    expect(fromInside.code).toBe(0);
    expect((JSON.parse(fromInside.stdout.trim()) as { matches: readonly unknown[] }).matches.length).toBe(2);
    const nowhere = run(["query", "--written", "^deadpan", "--json"], {
      cwd: mkdtempSync(join(tmpdir(), "rx-cli-nowhere-")),
      home: c.home,
    });
    expect(nowhere.code).toBe(2);
  });
});

describe("the sanctioned root-manifest edit (§2.5, architecture.rn §4.7)", () => {
  test("the root `renown` script points at this package's cli", () => {
    const manifest = JSON.parse(readFileSync(ROOT_MANIFEST, "utf8")) as { scripts: Record<string, string> };
    expect(manifest.scripts.renown).toBe("bun run packages/renown-index/src/cli.ts");
    expect(manifest.scripts.hark).toBe("bun run packages/harkness-run/src/cli.ts");
    expect(manifest.scripts.writ).toBe("bun run packages/writ/src/cli.ts");
    expect(manifest.scripts.memore).toBe("bun run packages/memore/src/cli.ts");
  });
});
