/**
 * Red-phase suite for packages/harkness-run/src/cli.ts (dev CLI `hark`)
 * Contract: specs/contracts/m3-interfaces.rn §2.5 (ground|explain|audit verbs,
 * template modules by default export, the §2.4.4 banner on every human
 * output, exit codes 0/1/2, not exported from index) and the index.ts flat
 * surface (§0, `[ADR-0006]`) plus scopes/dev/{builder,read-only}.ts shipped by
 * this task (architecture.rn §2.3 M3 table). Normative: authority-model-1.0.md
 * §3 (advisory honesty — the pinned banner).
 *
 * Single subtask: 11 tests must pass.
 */
import { describe, test, expect } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const CLI = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
const REPO_ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const BUILDER = join(REPO_ROOT, "scopes", "dev", "builder.ts");
const READ_ONLY = join(REPO_ROOT, "scopes", "dev", "read-only.ts");
const BANNER = "enforcement: advisory — cooperative check, not containment";

function workspace(): string {
  const root = mkdtempSync(join(tmpdir(), "hark-cli-ws-"));
  mkdirSync(join(root, "src"));
  writeFileSync(join(root, "src", "app.ts"), "export const app = 1;\n");
  writeFileSync(join(root, "readme.md"), "# scratch\n");
  return root;
}

function hark(args: readonly string[], home: string, cwd?: string) {
  const out = spawnSync(process.execPath, [CLI, ...args], {
    encoding: "utf8",
    cwd: cwd ?? REPO_ROOT,
    env: { ...process.env, SOVERAIN_HOME: home },
  });
  return { code: out.status, stdout: out.stdout ?? "", stderr: out.stderr ?? "" };
}

const home = () => mkdtempSync(join(tmpdir(), "hark-cli-home-"));

describe("scopes/dev templates (§2.5 — shipped by this task)", () => {
  test("builder.ts default-exports a scope template", async () => {
    const module = (await import(BUILDER)) as { default?: { paper?: unknown } };
    expect(module.default).toBeDefined();
    expect(module.default!.paper).toBeDefined();
  });

  test("read-only.ts default-exports a template that admits reads and refuses writes", async () => {
    const module = (await import(READ_ONLY)) as { default: unknown };
    const core = (await import("@soverain/harkness-core")) as {
      matches(t: unknown, a: { operation: string; resource: string }): boolean;
    };
    expect(core.matches(module.default, { operation: "fs.read", resource: "src/app.ts" })).toBe(true);
    expect(core.matches(module.default, { operation: "fs.write", resource: "src/app.ts" })).toBe(false);
  });
});

describe("hark ground (§2.5)", () => {
  test("grounds builder against a scratch workspace and prints the pinned json fields", () => {
    const out = hark(["ground", BUILDER, "--workspace", workspace(), "--json"], home());
    expect(out.code).toBe(0);
    const parsed = JSON.parse(out.stdout.trim()) as Record<string, unknown>;
    expect(parsed.ok).toBe(true);
    expect(String(parsed.policyDigest)).toMatch(/^[0-9a-f]{64}$/);
    expect(String(parsed.workspaceId)).toMatch(/^ws:[0-9a-f]{64}$/);
    expect(parsed.groundingRevision).toBe("1");
    expect(String(parsed.planDigest)).toMatch(/^[0-9a-f]{64}$/);
    expect(parsed.enforcement).toBe("advisory");
    expect(typeof parsed.decisions).toBe("number");
    expect(Array.isArray(parsed.writeSubtrees)).toBe(true);
    expect(Array.isArray(parsed.deniedSymlinks)).toBe(true);
  });

  test("every human-readable output begins with the §2.4.4 banner", () => {
    const out = hark(["ground", BUILDER, "--workspace", workspace()], home());
    expect(out.code).toBe(0);
    expect(out.stdout.split("\n")[0]).toContain(BANNER);
  });

  test("a failed grounding reports the HK issues and exits 1", () => {
    const out = hark(["ground", BUILDER, "--workspace", join(tmpdir(), "hark-absent-ws-xyz"), "--json"], home());
    expect(out.code).toBe(1);
    const parsed = JSON.parse(out.stdout.trim()) as { ok: boolean; errors?: readonly { code: string }[] };
    expect(parsed.ok).toBe(false);
  });
});

describe("hark explain (§2.5)", () => {
  test("prints the ScopeExplanation for one action", () => {
    const out = hark(
      ["explain", BUILDER, "--workspace", workspace(), "--operation", "fs.read", "--resource", "readme.md", "--json"],
      home(),
    );
    expect(out.code).toBe(0);
    const parsed = JSON.parse(out.stdout.trim()) as { decision: { allowed: boolean; enforcement: string }; rule: unknown };
    expect(parsed.decision.allowed).toBe(true);
    expect(parsed.decision.enforcement).toBe("advisory");
    expect(parsed.rule).not.toBeNull();
  });
});

describe("hark audit (§2.5)", () => {
  test("audit tail returns the grounding trail newest first", () => {
    const h = home();
    hark(["ground", BUILDER, "--workspace", workspace(), "--json"], h);
    const out = hark(["audit", "tail", "-n", "5", "--json"], h);
    expect(out.code).toBe(0);
    const records = JSON.parse(out.stdout.trim()) as readonly { kind: string }[];
    expect(records.length).toBeGreaterThanOrEqual(1);
    expect(records.some((r) => r.kind === "grounding")).toBe(true);
  });
});

describe("usage and exit codes (§2.5)", () => {
  test("no verb and unknown verbs exit 2", () => {
    expect(hark([], home()).code).toBe(2);
    expect(hark(["frobnicate"], home()).code).toBe(2);
  });

  test("ground without --workspace exits 2", () => {
    expect(hark(["ground", BUILDER], home()).code).toBe(2);
  });
});

describe("src/index.ts — the guarded flat surface (§0, [ADR-0006])", () => {
  test("re-exports the §2.1–§2.4 surface flat and keeps the cli out", async () => {
    const index = (await import("../src/index.ts")) as Record<string, unknown>;
    for (const name of [
      "validateRepresentable",
      "globHasWildcard",
      "isSubtreeGlob",
      "admitsCreation",
      "planFromUniverse",
      "LocalBroker",
      "AUDIT_MIGRATIONS",
      "SqliteAuditStore",
      "ENV_ALLOWLIST",
      "spawnScoped",
      "superviseAgent",
      "isShadow",
    ]) {
      expect(index[name]).toBeDefined();
    }
    expect(index["cli"]).toBeUndefined();
    expect(index["main"]).toBeUndefined();
  });

  test("exports no lift or rebranding surface (invariant 5 negative boundary)", async () => {
    const index = (await import("../src/index.ts")) as Record<string, unknown>;
    for (const name of ["liftDesk", "deskToScope", "rebrand", "asPaper"]) {
      expect(index[name]).toBeUndefined();
    }
  });
});
