/**
 * Red-phase suite for packages/renown-identity/src/cli.ts — subtask 1: the
 * `renown entities` verbs (list | scaffold | refresh | report).
 * Contract: specs/contracts/r2-interfaces.md §2.5 (verb split: scaffold and
 * refresh need files + registry only, list/report/audit need the index —
 * RX003 exit 2 otherwise; scaffold creates missing cards, merges the §2.8
 * drift vocabulary into <root>/renown-registry.json — creating as registry@2
 * when absent, adding only missing declarations, erroring on a same-name
 * different-shape declaration, never overwriting; refresh is idempotent and
 * timestamp-free; the FROZEN renown-entities-report/1 envelope), §2.8.
 * cli.ts exports runCli(argv, env) with argv = [verb, ...] (r1 §2.1.2 seam
 * shape); the root index.ts re-export lands with the expand task.
 *
 * Subtask 1 of 2: 6 tests must pass (11 for the task).
 */
import { describe, test, expect } from "bun:test";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { readCard } from "../src/cards.ts";
import { parseRegistryFile, mergeRegistryLayers } from "@soverain/renown-index";

const CLI = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
const ROUTER = fileURLToPath(new URL("../../renown-index/src/cli.ts", import.meta.url));
const CORPUS = fileURLToPath(new URL("../../../conformance/fixtures/renown-identity/entity-corpus/", import.meta.url));
const VOCAB = fileURLToPath(new URL("../../../conformance/fixtures/renown-identity/drift-vocabulary.json", import.meta.url));

const scratch = mkdtempSync(join(tmpdir(), "ri-cli-driver-"));
const DRIVER = join(scratch, "driver.ts");
writeFileSync(
  DRIVER,
  `const m = await import(${JSON.stringify(CLI)});\nprocess.exit(await m.runCli(process.argv.slice(2), process.env));\n`,
);

function run(args: readonly string[], home: string) {
  const out = spawnSync(process.execPath, [DRIVER, ...args], {
    encoding: "utf8",
    env: { ...process.env, SOVERAIN_HOME: home },
  });
  return { code: out.status, stdout: out.stdout ?? "", stderr: out.stderr ?? "" };
}

function freshCorpus(): { root: string; home: string; db: string } {
  const root = mkdtempSync(join(tmpdir(), "ri-cli-corpus-"));
  cpSync(CORPUS, root, { recursive: true });
  const home = mkdtempSync(join(tmpdir(), "ri-cli-home-"));
  return { root, home, db: join(home, "identity.db") };
}

function indexCorpus(root: string, home: string, db: string): void {
  const out = spawnSync(process.execPath, [ROUTER, "index", root, "--db", db], {
    encoding: "utf8",
    env: { ...process.env, SOVERAIN_HOME: home },
  });
  if (out.status !== 0 && out.status !== 1) throw new Error(`index failed: ${out.stderr}`);
}

describe("scaffold (§2.5 — files + registry only)", () => {
  test("creates missing cards, merges the vocabulary, and is idempotent at exit 0", () => {
    const root = mkdtempSync(join(tmpdir(), "ri-scaffold-"));
    writeFileSync(
      join(root, "renown-registry.json"),
      JSON.stringify({
        schemaVersion: "renown/registry@2",
        dimensions: {},
        tags: {},
        entities: { e_gauge: { card: "entities/e_gauge.rn" } },
      }),
    );
    const home = mkdtempSync(join(tmpdir(), "ri-scaffold-home-"));
    const first = run(["entities", "scaffold", "--root", root, "--json"], home);
    expect(first.code).toBe(0);
    const envelope = JSON.parse(first.stdout.trim()) as { ok: boolean; schema: string };
    expect(envelope.ok).toBe(true);
    expect(envelope.schema).toBe("renown-entities-scaffold/1");
    expect(existsSync(join(root, "entities", "e_gauge.rn"))).toBe(true);
    const registry = JSON.parse(readFileSync(join(root, "renown-registry.json"), "utf8")) as {
      schemaVersion: string;
      dimensions: Record<string, unknown>;
      tags: Record<string, unknown>;
      entities: Record<string, unknown>;
    };
    expect(registry.schemaVersion).toBe("renown/registry@2");
    const vocabulary = JSON.parse(readFileSync(VOCAB, "utf8")) as { dimensions: Record<string, unknown>; tags: Record<string, unknown> };
    for (const name of Object.keys(vocabulary.dimensions)) expect(registry.dimensions[name]).toEqual(vocabulary.dimensions[name]);
    for (const name of Object.keys(vocabulary.tags)) expect(registry.tags[name]).toEqual(vocabulary.tags[name]);
    expect(registry.entities["e_gauge"]).toEqual({ card: "entities/e_gauge.rn" });
    // The scaffolded card reads back as a one-version active card.
    const layer = parseRegistryFile(readFileSync(join(root, "renown-registry.json"), "utf8"));
    if (!layer.ok) throw new Error("scaffolded registry unparseable");
    const merged = mergeRegistryLayers([layer.layer]);
    if (!merged.ok) throw new Error("scaffolded environment invalid");
    const card = readCard(readFileSync(join(root, "entities", "e_gauge.rn"), "utf8"), "entities/e_gauge.rn", "e_gauge" as never, merged.environment);
    expect(card.ok).toBe(true);
    // Idempotent second run: nothing new, still exit 0, registry bytes stable.
    const bytes = readFileSync(join(root, "renown-registry.json"), "utf8");
    const second = run(["entities", "scaffold", "--root", root, "--json"], home);
    expect(second.code).toBe(0);
    expect(readFileSync(join(root, "renown-registry.json"), "utf8")).toBe(bytes);
  });

  test("a registry-less corpus gains renown-registry.json as registry@2; a same-name declaration with a different shape is an error and never overwritten", () => {
    const bare = mkdtempSync(join(tmpdir(), "ri-scaffold-empty-"));
    const bareHome = mkdtempSync(join(tmpdir(), "ri-scaffold-empty-home-"));
    const created = run(["entities", "scaffold", "--root", bare, "--json"], bareHome);
    expect(created.code).toBe(0);
    const fresh = JSON.parse(readFileSync(join(bare, "renown-registry.json"), "utf8")) as {
      schemaVersion: string;
      tags: Record<string, unknown>;
    };
    expect(fresh.schemaVersion).toBe("renown/registry@2");
    expect(Object.keys(fresh.tags)).toContain("scope-narrowed");
    expect(Object.keys(fresh.tags)).toContain("same-as");
    const root = mkdtempSync(join(tmpdir(), "ri-scaffold-conflict-"));
    const conflicting = JSON.stringify({
      schemaVersion: "renown/registry@2",
      dimensions: { "binds-likelihood": { scale: "ordinal", integersOnly: true, pool: "none" } },
      tags: { binds: { dimension: "binds-likelihood" } },
    });
    writeFileSync(join(root, "renown-registry.json"), conflicting);
    const home = mkdtempSync(join(tmpdir(), "ri-scaffold-conflict-home-"));
    const out = run(["entities", "scaffold", "--root", root, "--json"], home);
    expect(out.code).toBe(2);
    expect(readFileSync(join(root, "renown-registry.json"), "utf8")).toBe(conflicting);
  });
});

describe("refresh (§2.5, §7.2)", () => {
  test("recomputes .renown/lock.json byte-idempotently with no timestamps", () => {
    const { root, home } = freshCorpus();
    const first = run(["entities", "refresh", "--root", root, "--json"], home);
    expect(first.code).toBe(0);
    expect(JSON.parse(first.stdout.trim()).schema).toBe("renown-entities-refresh/1");
    const lockPath = join(root, ".renown", "lock.json");
    expect(existsSync(lockPath)).toBe(true);
    const bytes = readFileSync(lockPath, "utf8");
    const lock = JSON.parse(bytes) as { schema: string; handles: Record<string, { activeVersion: string | null; frozen: boolean }> };
    expect(lock.schema).toBe("renown-lock/1");
    expect(lock.handles["e_acme-corp"]!.activeVersion).toBe("def-v3");
    expect(lock.handles["e_river-lab"]!.frozen).toBe(true);
    expect(bytes).not.toMatch(/generatedAt|servedAt|indexedAt/);
    const second = run(["entities", "refresh", "--root", root, "--json"], home);
    expect(second.code).toBe(0);
    expect(readFileSync(lockPath, "utf8")).toBe(bytes);
  });
});

describe("list and report over the index (§2.5)", () => {
  test("list rows carry kind, versions, active, classes, frozen, and index occurrence counts", () => {
    const { root, home, db } = freshCorpus();
    indexCorpus(root, home, db);
    const out = run(["entities", "list", "--root", root, "--db", db, "--json"], home);
    expect(out.code).toBe(0);
    const envelope = JSON.parse(out.stdout.trim()) as {
      ok: boolean;
      schema: string;
      handles: readonly { handle: string; kind: string | null; versions: number; active: string | null; classes: number | readonly unknown[]; frozen: boolean; occurrences: number }[];
    };
    expect(envelope.schema).toBe("renown-entities-list/1");
    const byHandle = new Map(envelope.handles.map((h) => [h.handle, h]));
    expect(byHandle.get("e_acme-corp")!.kind).toBe("org");
    expect(byHandle.get("e_acme-corp")!.versions).toBe(3);
    expect(byHandle.get("e_acme-corp")!.active).toBe("def-v3");
    expect(byHandle.get("e_acme-corp")!.occurrences).toBe(3);
    expect(byHandle.get("e_river-lab")!.frozen).toBe(true);
    expect(byHandle.get("e_river-lab")!.occurrences).toBe(2);
    expect(byHandle.get("prop_lab-replicates")!.versions).toBe(0);
    expect(byHandle.get("prop_lab-replicates")!.occurrences).toBe(0);
    expect(byHandle.get("prop_acme-ships-2026")!.occurrences).toBe(1);
  });

  test("report is the frozen envelope: pins-only basis without git, pinned and raw occurrences", () => {
    const { root, home, db } = freshCorpus();
    indexCorpus(root, home, db);
    const out = run(["entities", "report", "--root", root, "--db", db, "--json"], home);
    expect(out.code).toBe(0);
    const envelope = JSON.parse(out.stdout.trim()) as {
      ok: boolean;
      schema: string;
      bindingBasis: string;
      handles: readonly {
        handle: string;
        frozen: boolean;
        activeVersion: string | null;
        occurrences: readonly { ragId: string; document: string; binding: string | null; basis: string | null; class: string | null; reason: string | null }[];
      }[];
    };
    expect(envelope.schema).toBe("renown-entities-report/1");
    expect(envelope.bindingBasis).toBe("pins-only");
    const acme = envelope.handles.find((h) => h.handle === "e_acme-corp")!;
    const pinned = acme.occurrences.find((o) => o.ragId === "docs/notes.md#b144-155")!;
    expect(pinned.binding).toBe("def-v1");
    expect(pinned.basis).toBe("pin");
    expect(pinned.class).toBe("def-v1");
    expect(pinned.reason).toBeNull();
    const raw = acme.occurrences.find((o) => o.ragId === "docs/notes.md#b74-85")!;
    expect(raw.binding).toBeNull();
    expect(raw.reason).toBe("no-git");
    // --handle restricts the report.
    const only = run(["entities", "report", "--handle", "e_river-lab", "--root", root, "--db", db, "--json"], home);
    const restricted = JSON.parse(only.stdout.trim()) as { handles: readonly { handle: string }[] };
    expect(restricted.handles.map((h) => h.handle)).toEqual(["e_river-lab"]);
  });
});

describe("the verb split (§2.5)", () => {
  test("list, report, and audit refuse an unindexed corpus with exit 2", () => {
    const { root, home, db } = freshCorpus();
    for (const verb of [
      ["entities", "list"],
      ["entities", "report"],
      ["entities", "audit"],
    ] as const) {
      const out = run([...verb, "--root", root, "--db", db, "--json"], home);
      expect(out.code).toBe(2);
    }
  });
});
