/**
 * Red-phase suite for packages/renown-identity/src/expand.ts — query
 * integration through the R1 seam (+ this task writes src/index.ts
 * [ADR-0008], so the router's identity-flag delegation starts resolving).
 * Contract: specs/contracts/r2-interfaces.rn §2.6 (base fidelity byte-equal
 * to the native router; --expand-same-as with canonical-decimal threshold,
 * one-edge expansion read from all cards in both directions, competing
 * judgments never pooled (G15), no transitive closure; --identity-class
 * filtering with unbound occurrences excluded and counted; the two flags
 * mutually exclusive; RI008 usage errors; the FROZEN renown-identity-query/1
 * envelope), §2.8 (DRIFT_VOCABULARY export), §0.5 (single index.ts writer).
 *
 * Single subtask: 7 tests must pass.
 */
import { describe, test, expect } from "bun:test";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROUTER = fileURLToPath(new URL("../../renown-index/src/cli.ts", import.meta.url));
const CORPUS = fileURLToPath(new URL("../../../conformance/fixtures/renown-identity/entity-corpus/", import.meta.url));
const VOCAB = fileURLToPath(new URL("../../../conformance/fixtures/renown-identity/drift-vocabulary.json", import.meta.url));

function session() {
  const root = mkdtempSync(join(tmpdir(), "ri-expand-corpus-"));
  cpSync(CORPUS, root, { recursive: true });
  // A fresh document (appended file — existing fixture offsets untouched)
  // gives the expansion target its own corpus occurrence, proving the merge.
  writeFileSync(join(root, "docs", "extra-us.md"), "{<The successor company update. ^e_acme-corp-us>}\n");
  const home = mkdtempSync(join(tmpdir(), "ri-expand-home-"));
  const db = join(home, "identity.db");
  const indexed = spawnSync(process.execPath, [ROUTER, "index", root, "--db", db], {
    encoding: "utf8",
    env: { ...process.env, SOVERAIN_HOME: home },
  });
  if (indexed.status !== 0 && indexed.status !== 1) throw new Error(`index failed: ${indexed.stderr}`);
  return { root, home, db };
}

const s = session();
const base = ["--root", s.root, "--db", s.db, "--json"] as const;

function run(args: readonly string[]) {
  const out = spawnSync(process.execPath, [ROUTER, ...args], {
    encoding: "utf8",
    env: { ...process.env, SOVERAIN_HOME: s.home },
  });
  return { code: out.status, stdout: out.stdout ?? "", stderr: out.stderr ?? "" };
}

interface IdentityQueryEnvelope {
  ok: boolean;
  schema: string;
  base: { ok: boolean; kind: string; matches: readonly { sequenceId: string; span: { path: string; startByte: number } }[] };
  identity: {
    bindingBasis: string;
    expansions: readonly { from: string; to: string; likelihood: string; judge: string | null; basis: string | null; card: string }[];
    classFilter: { handle: string; class: string; excludedUnbound: number } | null;
  };
}

describe("base fidelity (§2.6.1)", () => {
  test("a flagless query through the delegate reproduces the native router byte-for-byte", () => {
    const driver = join(mkdtempSync(join(tmpdir(), "ri-expand-driver-")), "driver.ts");
    const pkgIndex = fileURLToPath(new URL("../src/index.ts", import.meta.url));
    writeFileSync(
      driver,
      `const m = await import(${JSON.stringify(pkgIndex)});\nprocess.exit(await m.runCli(process.argv.slice(2), process.env));\n`,
    );
    const native = run(["query", "--written", "^e_acme-corp", ...base]);
    expect(native.code).toBe(0);
    const delegated = spawnSync(process.execPath, [driver, "query", "--written", "^e_acme-corp", ...base], {
      encoding: "utf8",
      env: { ...process.env, SOVERAIN_HOME: s.home },
    });
    expect(delegated.status).toBe(0);
    expect(delegated.stdout).toBe(native.stdout);
  });
});

describe("--expand-same-as (§2.6.2)", () => {
  test("at 0.8 only the 0.85 edge clears: expansion itemized, results merged in m2 order", () => {
    const out = run(["query", "--expand-same-as", "0.8", "--written", "^e_acme-corp", ...base]);
    expect(out.code).toBe(0);
    const envelope = JSON.parse(out.stdout.trim()) as IdentityQueryEnvelope;
    expect(envelope.schema).toBe("renown-identity-query/1");
    expect(envelope.identity.expansions).toEqual([
      {
        from: "e_acme-corp",
        to: "e_acme-corp-us",
        likelihood: "0.85",
        judge: "model-x_2026-08",
        basis: null,
        card: "entities/e_acme-corp.rn",
      },
    ] as never);
    // Merged universe: acme's three uses plus the us occurrence, m2 ordering.
    const paths = envelope.base.matches.map((m) => m.span.path);
    expect(paths).toEqual(["docs/extra-us.md", "docs/field-log.md", "docs/notes.md", "docs/notes.md"]);
    for (let i = 1; i < envelope.base.matches.length; i++) {
      const a = envelope.base.matches[i - 1]!.span;
      const b = envelope.base.matches[i]!.span;
      expect(a.path < b.path || (a.path === b.path && a.startByte < b.startByte)).toBe(true);
    }
  });

  test("at 0.3 both edges clear and every clearing judgment is itemized — never pooled (G15)", () => {
    const out = run(["query", "--expand-same-as", "0.3", "--written", "^e_acme-corp", ...base]);
    expect(out.code).toBe(0);
    const envelope = JSON.parse(out.stdout.trim()) as IdentityQueryEnvelope;
    const to = envelope.identity.expansions.map((e) => e.to).sort();
    expect(to).toEqual(["e_acme-corp-eu", "e_acme-corp-us"]);
    const likelihoods = envelope.identity.expansions.map((e) => e.likelihood).sort();
    expect(likelihoods).toEqual(["0.35", "0.85"]);
  });

  test("symmetry: the edge lives on acme's card but expands from the counterpart too", () => {
    const out = run(["query", "--expand-same-as", "0.8", "--written", "^e_acme-corp-us", ...base]);
    expect(out.code).toBe(0);
    const envelope = JSON.parse(out.stdout.trim()) as IdentityQueryEnvelope;
    expect(envelope.identity.expansions.length).toBe(1);
    expect(envelope.identity.expansions[0]!.from).toBe("e_acme-corp-us");
    expect(envelope.identity.expansions[0]!.to).toBe("e_acme-corp");
    expect(envelope.identity.expansions[0]!.card).toBe("entities/e_acme-corp.rn");
    // One edge only — no transitive closure to e_acme-corp-eu at any threshold here.
    expect(envelope.identity.expansions.some((e) => e.to === "e_acme-corp-eu")).toBe(false);
  });
});

describe("--identity-class (§2.6.3)", () => {
  test("in a no-git corpus only the pinned use binds; unbound occurrences are excluded and counted", () => {
    const out = run(["query", "--identity-class", "def-v1", "--written", "^e_acme-corp", ...base]);
    expect(out.code).toBe(0);
    const envelope = JSON.parse(out.stdout.trim()) as IdentityQueryEnvelope;
    expect(envelope.identity.bindingBasis).toBe("pins-only");
    expect(envelope.identity.classFilter).toEqual({ handle: "e_acme-corp", class: "def-v1", excludedUnbound: 2 } as never);
    expect(envelope.base.matches.length).toBe(1);
    expect(envelope.base.matches[0]!.span.path).toBe("docs/notes.md");
    expect(envelope.identity.expansions).toEqual([] as never);
    // An unknown class label and a non-scope/written combination are RI008 usage errors.
    expect(run(["query", "--identity-class", "def-v9", "--written", "^e_acme-corp", ...base]).code).toBe(2);
    expect(run(["query", "--identity-class", "def-v1", "--inspect", "docs/notes.md#b74-85", ...base]).code).toBe(2);
  });
});

describe("usage errors and the package surface (§2.6.2, §0.5)", () => {
  test("bad thresholds, non-handle selectors, and both identity flags together are exit 2", () => {
    for (const args of [
      ["query", "--expand-same-as", "acme", "--written", "^e_acme-corp", ...base],
      ["query", "--expand-same-as", "1.5", "--written", "^e_acme-corp", ...base],
      ["query", "--expand-same-as", ".5", "--written", "^e_acme-corp", ...base],
      ["query", "--expand-same-as", "0.8", "--written", "^deadpan", ...base],
      ["query", "--expand-same-as", "0.8", "--identity-class", "def-v1", "--written", "^e_acme-corp", ...base],
    ] as const) {
      const out = run(args as readonly string[]);
      expect(out.code).toBe(2);
    }
  });

  test("the package root exports the full §2 surface including the frozen drift vocabulary", async () => {
    const surface = (await import("@soverain/renown-identity")) as Record<string, unknown>;
    for (const name of [
      "runCli",
      "readCard",
      "scaffoldCardSource",
      "computeLock",
      "encodeLock",
      "parseLock",
      "readLockFile",
      "writeLockFile",
      "lintIdentity",
      "systemGitHistory",
      "createBindingResolver",
      "recordedFixtureProvider",
      "claudeCliProvider",
      "canonicalRequestKey",
      "validateJudgeOutput",
      "DRIFT_VOCABULARY",
      "DRIFT_VOCABULARY_VERSION",
    ]) {
      expect(surface[name]).toBeDefined();
    }
    expect(surface["DRIFT_VOCABULARY_VERSION"]).toBe("renown-drift-vocabulary@1");
    const vocabulary = JSON.parse(readFileSync(VOCAB, "utf8")) as { dimensions: Record<string, unknown>; tags: Record<string, unknown> };
    const layer = surface["DRIFT_VOCABULARY"] as { dimensions: readonly { name: string }[]; tags: readonly { name: string }[] };
    expect(layer.dimensions.map((d) => d.name).sort()).toEqual(Object.keys(vocabulary.dimensions).sort());
    expect(layer.tags.map((t) => t.name).sort()).toEqual(Object.keys(vocabulary.tags).sort());
  });
});
