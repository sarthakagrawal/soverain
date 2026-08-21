/**
 * Red-phase suite for packages/renown-lsp/src/server.ts — task 1 of the R3
 * lsp stream: stdio lifecycle, corpus state, conversions, the router seam.
 * Contract: specs/contracts/r3-interfaces.rn §1.1 (createServerState is
 * exported and pure-IO; identity state = effective environment + one
 * readCard outcome per declared handle + readLockFile + the near-atoms
 * envelope; position↔byte conversions over UTF-16/UTF-8; RenownDiagnostic
 * spans map to 0-based LSP ranges), §0.6 (the router subprocess seam:
 * routerEntry resolves the frozen router package dir off the ROOT export —
 * src/cli.ts under bun — and runRouter spawns it with the caller's env,
 * stdio piped, stdin closed), §0.2 (EOF-exit law: stdin EOF before
 * initialize → exit 0; the stdout law: nothing lands on stdout outside the
 * protocol). Fixtures: conformance/fixtures/renown-r3/corpus [ADR-0010]
 * (registry@2: e_acme-corp clarify chain def-v1→def-v2 active, e_widget,
 * prop_quarter-3-ship — the contract §5.1's "prop_q3-ship" respelled to a
 * grammar-valid rag name, recorded in the fixture commit — plus card-less
 * e_orphan and the drift vocabulary).
 *
 * The module under test is imported dynamically inside each test so the
 * pre-implementation red is a per-test missing-module failure, never a
 * suite load error (Ran N tests must equal N).
 *
 * Task 1, subtask 1 of 1: 10 tests.
 */
import { describe, test, expect } from "bun:test";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";

const SERVER_URL = new URL("../src/server.ts", import.meta.url);
const SERVER = fileURLToPath(SERVER_URL);
const ROUTER = fileURLToPath(new URL("../../renown-index/src/cli.ts", import.meta.url));
const CORPUS = fileURLToPath(new URL("../../../conformance/fixtures/renown-r3/corpus/", import.meta.url));

const ACME_V2 = "Acme Corporation, the US industrial holding company headquartered in Toledo.";

/** Dynamic import so a missing implementation reds each test, not the file load. */
async function mod(): Promise<Record<string, (...args: never[]) => unknown>> {
  return (await import(SERVER_URL.href)) as Record<string, (...args: never[]) => unknown>;
}

function corpusCopy(): { root: string; home: string; env: Record<string, string | undefined> } {
  const root = mkdtempSync(join(tmpdir(), "rl-server-corpus-"));
  cpSync(CORPUS, root, { recursive: true });
  const home = mkdtempSync(join(tmpdir(), "rl-server-home-"));
  return { root, home, env: { ...process.env, SOVERAIN_HOME: home } };
}

interface StateShape {
  corpusRoot: string;
  environment: { entities: ReadonlyMap<string, unknown>; propositions: ReadonlyMap<string, unknown> };
  cards: ReadonlyMap<string, { ok: boolean; card?: { versions: readonly { atom: string; active: boolean; text: string }[] } }>;
  lock: { ok: boolean; lock?: { handles: Record<string, { activeVersion: string | null }> } } | null;
  nearAtoms: { schema: string; pairs: readonly { a: string; b: string; cosineDistance: number }[] } | null;
}

describe("createServerState — the shared identity state (§1.1.4, §1.1.8)", () => {
  test("loads the effective environment and one card outcome per declared handle", async () => {
    const m = await mod();
    const { root, env } = corpusCopy();
    const state = (m["createServerState"] as (r: string, e: unknown) => StateShape)(root, env);
    expect(state.corpusRoot).toBe(root);
    expect([...state.environment.entities.keys()].sort()).toEqual(["e_acme-corp", "e_orphan", "e_widget"]);
    expect([...state.environment.propositions.keys()]).toEqual(["prop_quarter-3-ship"]);
    expect([...state.cards.keys()].sort()).toEqual(["e_acme-corp", "e_orphan", "e_widget", "prop_quarter-3-ship"]);
    const acme = state.cards.get("e_acme-corp");
    expect(acme?.ok).toBe(true);
    expect(acme?.card?.versions.length).toBe(2);
    const active = acme?.card?.versions.find((v) => v.active);
    expect(active?.atom).toBe("def-v2");
    expect(active?.text).toBe(ACME_V2);
  });

  test("a declared handle with no card file is an explicit non-ok outcome (e_orphan)", async () => {
    const m = await mod();
    const { root, env } = corpusCopy();
    const state = (m["createServerState"] as (r: string, e: unknown) => StateShape)(root, env);
    expect(state.cards.get("e_orphan")?.ok).toBe(false);
    expect(state.cards.get("e_widget")?.ok).toBe(true);
    expect(state.cards.get("prop_quarter-3-ship")?.ok).toBe(true);
  });

  test("the lock: absent → null; a written lock loads through readLockFile", async () => {
    const m = await mod();
    const { root, env } = corpusCopy();
    const create = m["createServerState"] as (r: string, e: unknown) => StateShape;
    expect(create(root, env).lock).toBeNull();
    const refreshed = spawnSync(process.execPath, [ROUTER, "entities", "refresh", "--root", root, "--json"], {
      encoding: "utf8",
      env,
    });
    expect(refreshed.status).toBe(0);
    const withLock = create(root, env);
    expect(withLock.lock?.ok).toBe(true);
    expect(withLock.lock?.lock?.handles["e_acme-corp"]?.activeVersion).toBe("def-v2");
  });

  test("near-atoms: the fixture envelope parses; an invalid or absent file degrades to null, never an error", async () => {
    const m = await mod();
    const create = m["createServerState"] as (r: string, e: unknown) => StateShape;
    const good = corpusCopy();
    const withAtoms = create(good.root, good.env);
    expect(withAtoms.nearAtoms?.schema).toBe("renown-near-atoms/1");
    expect(withAtoms.nearAtoms?.pairs.length).toBe(2);
    expect(withAtoms.nearAtoms?.pairs[0]).toEqual({ a: "ship-confidence", b: "ship_confidence", cosineDistance: 0.18 });

    const garbage = corpusCopy();
    writeFileSync(join(garbage.root, ".renown", "near-atoms.json"), "{ this is not json");
    expect(create(garbage.root, garbage.env).nearAtoms).toBeNull();

    const wrongSchema = corpusCopy();
    writeFileSync(join(wrongSchema.root, ".renown", "near-atoms.json"), JSON.stringify({ ok: true, schema: "not-near-atoms/1", pairs: [] }));
    expect(create(wrongSchema.root, wrongSchema.env).nearAtoms).toBeNull();

    const absent = corpusCopy();
    rmSync(join(absent.root, ".renown", "near-atoms.json"));
    expect(create(absent.root, absent.env).nearAtoms).toBeNull();
  });
});

describe("position↔byte conversions (§1.1.5)", () => {
  test("ASCII documents degenerate to the identity mapping", async () => {
    const m = await mod();
    const text = "ab\ncd\n";
    const toByte = m["positionToByteOffset"] as (t: string, p: { line: number; character: number }) => number;
    const toPos = m["byteOffsetToPosition"] as (t: string, b: number) => { line: number; character: number };
    expect(toByte(text, { line: 0, character: 0 })).toBe(0);
    expect(toByte(text, { line: 1, character: 1 })).toBe(4);
    expect(toPos(text, 4)).toEqual({ line: 1, character: 1 });
    expect(toPos(text, 0)).toEqual({ line: 0, character: 0 });
  });

  test("multibyte: LSP characters are UTF-16 code units, renown offsets are UTF-8 bytes", async () => {
    const m = await mod();
    const text = "a\u{1F642}b\ncafé d\n";
    const toByte = m["positionToByteOffset"] as (t: string, p: { line: number; character: number }) => number;
    const toPos = m["byteOffsetToPosition"] as (t: string, b: number) => { line: number; character: number };
    // The emoji is 2 UTF-16 units and 4 UTF-8 bytes: position after it is
    // {0,3} at byte 5.
    expect(toByte(text, { line: 0, character: 3 })).toBe(5);
    expect(toPos(text, 5)).toEqual({ line: 0, character: 3 });
    // é is 1 UTF-16 unit and 2 UTF-8 bytes: line 1 "café d" position {1,4}
    // sits at byte 7 (line 0) + 5 = 12.
    expect(toByte(text, { line: 1, character: 4 })).toBe(12);
    expect(toPos(text, 12)).toEqual({ line: 1, character: 4 });
  });

  test("renownDiagnosticToRange maps byte spans to 0-based positions; a null span is the zero range", async () => {
    const m = await mod();
    const toRange = m["renownDiagnosticToRange"] as (
      t: string,
      d: { code: string; severity: string; message: string; span: { documentId: string; startByte: number; endByte: number; startLine: number; endLine: number } | null },
    ) => { start: { line: number; character: number }; end: { line: number; character: number } };
    const text = "x\u{1F642}\n{<A note. ^binds>}\n";
    const start = Buffer.byteLength(text.slice(0, text.indexOf("binds")), "utf8");
    const diag = {
      code: "RN006",
      severity: "error",
      message: "m",
      span: { documentId: "d", startByte: start, endByte: start + 5, startLine: 2, endLine: 2 },
    };
    expect(toRange(text, diag)).toEqual({
      start: { line: 1, character: text.split("\n")[1]!.indexOf("binds") },
      end: { line: 1, character: text.split("\n")[1]!.indexOf("binds") + 5 },
    });
    expect(toRange(text, { ...diag, span: null })).toEqual({
      start: { line: 0, character: 0 },
      end: { line: 0, character: 0 },
    });
  });
});

describe("the router subprocess seam (§0.6)", () => {
  test("routerEntry resolves the frozen router off the renown-index root export (src/cli.ts under bun)", async () => {
    const m = await mod();
    const entry = (m["routerEntry"] as () => string)();
    expect(isAbsolute(entry)).toBe(true);
    expect(entry.endsWith(join("renown-index", "src", "cli.ts"))).toBe(true);
    expect(existsSync(entry)).toBe(true);
  });

  test("runRouter drives the real router with the caller's env: entities refresh writes the lock and returns its envelope", async () => {
    const m = await mod();
    const { root, env } = corpusCopy();
    const run = m["runRouter"] as (a: readonly string[], e: unknown) => Promise<{ exitCode: number; stdout: string; stderr: string }>;
    const out = await run(["entities", "refresh", "--root", root, "--json"], env);
    expect(out.exitCode).toBe(0);
    const envelope = JSON.parse(out.stdout.trim()) as { schema?: string; ok?: boolean };
    expect(envelope.schema).toBe("renown-entities-refresh/1");
    expect(envelope.ok).toBe(true);
    expect(existsSync(join(root, ".renown", "lock.json"))).toBe(true);

    const bad = await run(["frobnicate"], env);
    expect(bad.exitCode).toBe(2);
    expect(bad.stderr.length).toBeGreaterThan(0);
  });
});

describe("the EOF-exit and stdout laws (§0.2)", () => {
  test("stdin EOF before initialize: the spawned server exits 0 with a byte-silent stdout", async () => {
    if (!existsSync(SERVER)) throw new Error("red: packages/renown-lsp/src/server.ts is not implemented yet");
    const proc = Bun.spawn([process.execPath, SERVER], { stdin: "pipe", stdout: "pipe", stderr: "pipe" });
    proc.stdin.end();
    const exit = await Promise.race([
      proc.exited,
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error("server did not exit on stdin EOF")), 10_000)),
    ]);
    expect(exit).toBe(0);
    expect(await new Response(proc.stdout).text()).toBe("");
  }, 15_000);
});
