/**
 * Red-phase suite for packages/writ-core/src/codegen.ts
 * Contract: specs/contracts/m4-interfaces.rn §4 (the store is the source of
 * truth; canonical store bytes — 2-space pretty JSON, schema key order, desks
 * sorted, LF, trailing newline; rules re-validate through kernel parseRule on
 * read; the pinned generated-module template, byte-deterministic and
 * idempotent; WR007 on malformed stores). Normative: m4 §8.1 (the module
 * golden is deliberately not frozen — idempotence + typecheck replace it).
 *
 * Single subtask: 10 tests must pass.
 */
import { describe, test, expect } from "bun:test";
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { initLibrary, systemGitRunner, type Library } from "../src/git.ts";
import { desk } from "../src/desk.ts";
import * as M from "../src/codegen.ts";

function library(): Library {
  const root = mkdtempSync(join(tmpdir(), "writ-codegen-"));
  const outcome = initLibrary(root, systemGitRunner);
  if (!outcome.ok) throw new Error("init failed");
  return outcome.library;
}

const readmes = () => desk({ name: "readmes", pattern: "**/README.md", guidance: "Files of desk readmes." });
const specs = () => desk({ name: "specs", pattern: "specs/**", guidance: "Files of desk specs." });

const okStore = (lib: Library): M.DeskStore => {
  const outcome = M.readDeskStore(lib);
  if (!outcome.ok) throw new Error(`store rejected: ${JSON.stringify(outcome.errors)}`);
  return outcome.store;
};

describe("constants (§4)", () => {
  test("the store and module live at the pinned repo-relative paths", () => {
    expect(M.DESK_STORE_PATH).toBe("writ/desks.json");
    expect(M.DESKS_MODULE_PATH).toBe("writ/desks.ts");
  });
});

describe("readDeskStore / writeDeskStore (§4.1–§4.2)", () => {
  test("a missing store file reads as the empty store", () => {
    const store = okStore(library());
    expect(store.schemaVersion).toBe("writ/desks@1");
    expect(store.desks).toEqual([] as never);
  });

  test("write→read round-trips deep-equal", () => {
    const lib = library();
    const store = M.upsertDesk(M.upsertDesk(okStore(lib), readmes()), specs());
    M.writeDeskStore(lib, store);
    expect(okStore(lib)).toEqual(store);
  });

  test("canonical bytes: 2-space pretty JSON, LF only, trailing newline, byte-identical across writes", () => {
    const lib = library();
    const store = M.upsertDesk(okStore(lib), readmes());
    M.writeDeskStore(lib, store);
    const first = readFileSync(join(lib.root, "writ", "desks.json"), "utf8");
    M.writeDeskStore(lib, store);
    const second = readFileSync(join(lib.root, "writ", "desks.json"), "utf8");
    expect(second).toBe(first);
    expect(first.endsWith("\n")).toBe(true);
    expect(first.includes("\r")).toBe(false);
    expect(first.indexOf('"schemaVersion"')).toBeLessThan(first.indexOf('"desks"'));
    expect(first).toContain('  "');
  });

  test("malformed stores are WR007: bad JSON, duplicate names, kernel-rejected rules", () => {
    const lib = library();
    mkdirSync(join(lib.root, "writ"), { recursive: true });
    writeFileSync(join(lib.root, "writ", "desks.json"), "{broken");
    const bad = M.readDeskStore(lib);
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.errors[0]!.code).toBe("WR007");

    const dupe = {
      schemaVersion: "writ/desks@1",
      desks: [
        { name: "a", rule: { op: "glob", field: "resource", pattern: "**" }, guidance: "g." },
        { name: "a", rule: { op: "glob", field: "resource", pattern: "**" }, guidance: "g." },
      ],
    };
    writeFileSync(join(lib.root, "writ", "desks.json"), JSON.stringify(dupe));
    const dupeOutcome = M.readDeskStore(lib);
    expect(dupeOutcome.ok).toBe(false);
    if (!dupeOutcome.ok) expect(dupeOutcome.errors[0]!.code).toBe("WR007");

    const badRule = {
      schemaVersion: "writ/desks@1",
      desks: [{ name: "a", rule: { op: "frobnicate" }, guidance: "g." }],
    };
    writeFileSync(join(lib.root, "writ", "desks.json"), JSON.stringify(badRule));
    const ruleOutcome = M.readDeskStore(lib);
    expect(ruleOutcome.ok).toBe(false);
    if (!ruleOutcome.ok) expect(ruleOutcome.errors[0]!.code).toBe("WR007");
  });
});

describe("upsertDesk (§4)", () => {
  test("inserts sorted by name and replaces by name without mutating the input", () => {
    const empty: M.DeskStore = { schemaVersion: "writ/desks@1", desks: [] };
    const withSpecs = M.upsertDesk(empty, specs());
    const withBoth = M.upsertDesk(withSpecs, readmes());
    expect(withBoth.desks.map((d) => d.name)).toEqual(["readmes", "specs"]);
    expect(withSpecs.desks.length).toBe(1);
    expect(empty.desks.length).toBe(0);
    const replacement = desk({ name: "readmes", pattern: "README.md", guidance: "Only the root readme." });
    const replaced = M.upsertDesk(withBoth, replacement);
    expect(replaced.desks.length).toBe(2);
    expect(replaced.desks.find((d) => d.name === "readmes")!.guidance).toBe("Only the root readme.");
  });
});

describe("generateDesksModule (§4.3 — pinned template)", () => {
  const store = (): M.DeskStore => {
    const empty: M.DeskStore = { schemaVersion: "writ/desks@1", desks: [] };
    return M.upsertDesk(M.upsertDesk(empty, specs()), readmes());
  };

  test("begins with the pinned header and import lines", () => {
    const module = M.generateDesksModule(store());
    const lines = module.split("\n");
    expect(lines[0]).toBe("// Generated by @soverain/writ-core (writ/desks@1). Do not edit.");
    expect(module).toContain('import { desk, type DeskDefinition } from "@soverain/writ-core";');
    expect(module).toContain("export const desks: Readonly<Record<string, DeskDefinition>> = {");
  });

  test("renders one desk({ … }) entry per store desk, sorted by name", () => {
    const module = M.generateDesksModule(store());
    expect(module.indexOf('"readmes"')).toBeGreaterThan(-1);
    expect(module.indexOf('"readmes"')).toBeLessThan(module.indexOf('"specs"'));
    expect(module).toContain('desk({');
    expect(module).toContain('"**/README.md"');
    expect(module.endsWith("\n")).toBe(true);
    expect(module.includes("\r")).toBe(false);
  });

  test("regeneration is byte-idempotent for equal stores", () => {
    expect(M.generateDesksModule(store())).toBe(M.generateDesksModule(store()));
  });

  test("the generated module round-trips through the store it was generated from", () => {
    const lib = library();
    M.writeDeskStore(lib, store());
    writeFileSync(join(lib.root, "writ", "desks.ts"), M.generateDesksModule(store()));
    expect(existsSync(join(lib.root, M.DESKS_MODULE_PATH))).toBe(true);
    expect(okStore(lib)).toEqual(store());
  });
});
