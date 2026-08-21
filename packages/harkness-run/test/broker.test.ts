/**
 * Red-phase suite for packages/harkness-run/src/broker.ts
 * Contract: specs/contracts/m3-interfaces.rn §2.2 (LocalBroker: hostile-input
 * re-decode, workspace authentication by realpath identity, deterministic
 * sorted enumeration, ground sequence with monotone per-workspace revisions,
 * isCurrent/revoke staleness), §4 (HK004/HK005/HK006 as outcomes with audit).
 * Normative: authority-model-1.0.md §2 (a path string is never a capability;
 * canonical identity, not a spelled path), §3 (reject, never approximate).
 *
 * Single subtask: 11 tests must pass.
 */
import { describe, test, expect } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { scope, orScope, compileTemplate, memorySink } from "@soverain/harkness-core";
import * as M from "../src/broker.ts";

const sha256 = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex");
const clock = { now: () => "2026-07-27T12:00:00Z" };
const PRINCIPAL = { principal: "alice", tool: "test" };

function skeleton(): string {
  const root = mkdtempSync(join(tmpdir(), "hk-ws-"));
  for (const dir of ["src", "src/lib", "docs", "secrets", ".git", "node_modules"]) {
    mkdirSync(join(root, dir), { recursive: true });
  }
  writeFileSync(join(root, "src", "app.ts"), "export const app = 1;\n");
  writeFileSync(join(root, "src", "lib", "util.ts"), "export const util = 2;\n");
  writeFileSync(join(root, "docs", "readme.md"), "# workspace\n");
  writeFileSync(join(root, "secrets", "key.txt"), "do-not-read\n");
  writeFileSync(join(root, ".git", "config"), "[core]\n");
  writeFileSync(join(root, "node_modules", "dep.js"), "module.exports = 1;\n");
  symlinkSync(join(root, "secrets", "key.txt"), join(root, "link-to-secret"));
  return root;
}

const builder = () =>
  orScope(
    scope({ noun: "builder-read", guidance: "Read and list the whole workspace.", operations: ["fs.read", "fs.list"], resources: { op: "glob", field: "resource", pattern: "**" } as never }),
    scope({ noun: "builder-write", guidance: "Write and create only under src/.", operations: ["fs.write", "fs.create"], resources: { op: "glob", field: "resource", pattern: "src/**" } as never }),
  );

const extWrite = () =>
  scope({ noun: "ext-write", guidance: "Write TypeScript files anywhere under src/.", operations: ["fs.write"], resources: { op: "glob", field: "resource", pattern: "src/**/*.ts" } as never });

function newBroker() {
  const sink = memorySink();
  const broker = new M.LocalBroker({ clock, sink });
  return { broker, sink };
}

const groundRequest = (root: string, template = builder()) => ({
  definition: compileTemplate(template).canonical,
  workspace: { root },
  principal: PRINCIPAL,
});

describe("authenticateWorkspace (§2.2.2)", () => {
  test("identity is the realpath: id = ws: + sha256(canonicalRoot)", () => {
    const { broker } = newBroker();
    const root = skeleton();
    const outcome = broker.authenticateWorkspace({ root });
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      const canonical = realpathSync(root);
      expect(outcome.workspace.canonicalRoot).toBe(canonical);
      expect(outcome.workspace.id).toBe(`ws:${sha256(canonical)}`);
    }
  });

  test("symlinked spellings of the same root authenticate to the same identity", () => {
    const { broker } = newBroker();
    const root = skeleton();
    const holder = mkdtempSync(join(tmpdir(), "hk-alias-"));
    const alias = join(holder, "alias");
    symlinkSync(root, alias);
    const direct = broker.authenticateWorkspace({ root });
    const viaAlias = broker.authenticateWorkspace({ root: alias });
    expect(direct.ok && viaAlias.ok).toBe(true);
    if (direct.ok && viaAlias.ok) {
      expect(viaAlias.workspace.id).toBe(direct.workspace.id);
      expect(viaAlias.workspace.canonicalRoot).toBe(direct.workspace.canonicalRoot);
    }
  });

  test("missing roots and non-directories fail HK005", () => {
    const { broker } = newBroker();
    const missing = broker.authenticateWorkspace({ root: join(tmpdir(), "hk-definitely-absent-xyz") });
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.errors[0]!.code).toBe("HK005");
    const filePath = join(skeleton(), "docs", "readme.md");
    const file = broker.authenticateWorkspace({ root: filePath });
    expect(file.ok).toBe(false);
    if (!file.ok) expect(file.errors[0]!.code).toBe("HK005");
  });
});

describe("enumerateUniverse (§2.2.3)", () => {
  test("walks deterministically sorted, skips dot-segments and node_modules, records symlinks as denied", () => {
    const { broker } = newBroker();
    const root = skeleton();
    const auth = broker.authenticateWorkspace({ root });
    if (!auth.ok) throw new Error("workspace did not authenticate");
    const outcome = broker.enumerateUniverse(auth.workspace);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    const paths = outcome.universe.entries.map((e) => e.path);
    expect(paths).toEqual([...paths].sort());
    expect(paths).toContain("src/app.ts");
    expect(paths).toContain("docs");
    expect(paths.some((p) => p.startsWith(".git"))).toBe(false);
    expect(paths.some((p) => p.startsWith("node_modules"))).toBe(false);
    expect(paths).not.toContain("link-to-secret");
    expect(outcome.universe.deniedSymlinks).toContain("link-to-secret");
    const dirs = outcome.universe.entries.filter((e) => e.kind === "directory").map((e) => e.path);
    expect(dirs).toContain("src");
    expect(dirs).toContain("src/lib");
  });
});

describe("ground — the full §2.2.4 sequence", () => {
  test("authenticates, re-decodes, validates, plans, and allocates revision 1 with a grounding audit", () => {
    const { broker, sink } = newBroker();
    const root = skeleton();
    const outcome = broker.ground(groundRequest(root));
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.grant.groundingRevision).toBe("1");
      expect(outcome.grant.workspace.id).toBe(`ws:${sha256(realpathSync(root))}`);
      expect(outcome.grant.plan.writeSubtrees).toContain("src");
      expect(outcome.grant.plan.deniedSymlinks).toContain("link-to-secret");
      expect(outcome.grant.plan.planDigest).toMatch(/^[0-9a-f]{64}$/);
    }
    const grounding = sink.records.filter((r) => r.kind === "grounding");
    expect(grounding.length).toBe(1);
    expect(grounding[0]!.policyDigest).toBe(compileTemplate(builder()).digest);
    expect(grounding[0]!.enforcement).toBe("advisory");
    expect(grounding[0]!.principalContext).toEqual(PRINCIPAL);
  });

  test("revisions are monotone canonical integers per workspace identity", () => {
    const { broker } = newBroker();
    const first = skeleton();
    const second = skeleton();
    const a1 = broker.ground(groundRequest(first));
    const a2 = broker.ground(groundRequest(first));
    const b1 = broker.ground(groundRequest(second));
    if (!a1.ok || !a2.ok || !b1.ok) throw new Error("grounding failed");
    expect(a1.grant.groundingRevision).toBe("1");
    expect(a2.grant.groundingRevision).toBe("2");
    expect(b1.grant.groundingRevision).toBe("1");
  });

  test("isCurrent tracks the latest revision and revoke() bumps it", () => {
    const { broker } = newBroker();
    const root = skeleton();
    const first = broker.ground(groundRequest(root));
    if (!first.ok) throw new Error("grounding failed");
    const wsId = first.grant.workspace.id;
    expect(broker.isCurrent(wsId, "1")).toBe(true);
    const second = broker.ground(groundRequest(root));
    if (!second.ok) throw new Error("regrounding failed");
    expect(broker.isCurrent(wsId, "1")).toBe(false);
    expect(broker.isCurrent(wsId, "2")).toBe(true);
    broker.revoke(wsId);
    expect(broker.isCurrent(wsId, "2")).toBe(false);
  });

  test("hostile definitions are re-decoded, not trusted: garbage text is HK004 with a grounding-denied audit", () => {
    const { broker, sink } = newBroker();
    const outcome = broker.ground({ definition: "not a definition", workspace: { root: skeleton() }, principal: PRINCIPAL });
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.errors.some((e) => e.code === "HK004")).toBe(true);
    expect(sink.records.filter((r) => r.kind === "grounding-denied").length).toBe(1);
  });

  test("unrepresentable policies are rejected HK006, never approximated — in advisory mode too", () => {
    const { broker, sink } = newBroker();
    const outcome = broker.ground(groundRequest(skeleton(), extWrite()));
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.errors.some((e) => e.code === "HK006")).toBe(true);
    expect(sink.records.filter((r) => r.kind === "grounding-denied").length).toBe(1);
  });

  test("workspace authentication failure grounds to HK005 with a grounding-denied audit", () => {
    const { broker, sink } = newBroker();
    const outcome = broker.ground(groundRequest(join(tmpdir(), "hk-absent-root-xyz")));
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.errors.some((e) => e.code === "HK005")).toBe(true);
    expect(sink.records.filter((r) => r.kind === "grounding-denied").length).toBe(1);
  });

  test("grounding failures never throw through the broker surface (§0 fail-closed)", () => {
    const { broker } = newBroker();
    expect(() => broker.ground({ definition: "{}", workspace: { root: join(tmpdir(), "hk-absent-2") }, principal: PRINCIPAL })).not.toThrow();
  });
});
