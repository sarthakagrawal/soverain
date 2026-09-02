/**
 * Red-phase suite for packages/harkness-run/src/spawn.ts
 * Contract: specs/contracts/m3-interfaces.md §2.4 (preflight order — HK001 on
 * templates, stale-revision denial, audited proc.exec decision; hygiene: cwd
 * pinned to canonicalRoot, ENV_ALLOWLIST exactly, HARKNESS_* variables;
 * HARK_SHADOW observe-only; superviseAgent through the same seam), §2.2.5
 * (staleness at preflight), §4 (fail-closed denials vs HK codes). Normative:
 * authority-model-1.0.md §3 (advisory is a cooperative check), §4.1.
 * Hermetic: tiny `node -e` children only, never the network, never an agent.
 *
 * Single subtask: 13 tests must pass.
 */
import { describe, test, expect } from "bun:test";
import { mkdtempSync, writeFileSync, existsSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { scope, orScope, ground, memorySink, UNGROUNDED_SCOPE_ERROR } from "@soverain/harkness-core";
import { LocalBroker } from "../src/broker.ts";
import * as M from "../src/spawn.ts";

const clock = { now: () => "2026-07-27T12:00:00Z" };
const PRINCIPAL = { principal: "alice", tool: "test" };

const readAll = () =>
  scope({ noun: "reader", guidance: "Read and list everything.", operations: ["fs.read", "fs.list"], resources: { op: "glob", field: "resource", pattern: "**" } as never });

const execNode = () =>
  scope({ noun: "node-runner", guidance: "Execute the node interpreter.", operations: ["proc.exec"], resources: { op: "eq", field: "resource", value: "node" } as never });

const runnerTemplate = () => orScope(readAll(), execNode());

function workspace(): string {
  const root = mkdtempSync(join(tmpdir(), "hk-spawn-"));
  writeFileSync(join(root, "marker.txt"), "present\n");
  return root;
}

function groundedScope(template = runnerTemplate(), root = workspace()) {
  const sink = memorySink();
  const broker = new LocalBroker({ clock, sink });
  const outcome = ground(template, { root }, broker, { clock, sink, principal: PRINCIPAL });
  if (!outcome.ok) throw new Error(`grounding failed: ${JSON.stringify(outcome.errors)}`);
  return { scope: outcome.scope, broker, sink, root };
}

describe("constants (§2.4)", () => {
  test("ENV_ALLOWLIST is exactly the pinned eight variables", () => {
    expect([...M.ENV_ALLOWLIST].sort()).toEqual(
      ["HARK_SHADOW", "HOME", "LANG", "LC_ALL", "PATH", "SOVERAIN_HOME", "TERM", "TMPDIR"].sort(),
    );
    expect(M.ENV_ALLOWLIST.length).toBe(8);
  });

  test("isShadow reads HARK_SHADOW === '1' only", () => {
    expect(M.isShadow({ HARK_SHADOW: "1" })).toBe(true);
    expect(M.isShadow({ HARK_SHADOW: "0" })).toBe(false);
    expect(M.isShadow({})).toBe(false);
  });
});

describe("preflight (§2.4.1)", () => {
  test("a template reaching spawnScoped throws HK001 with the exact contractual string", () => {
    let caught: unknown = null;
    try {
      M.spawnScoped({ command: "node", args: ["-e", "1"], scope: runnerTemplate() as never, broker: null as never });
    } catch (error) {
      caught = error;
    }
    expect(caught).not.toBeNull();
    expect((caught as { code?: string }).code).toBe("HK001");
    expect((caught as Error).message).toBe(UNGROUNDED_SCOPE_ERROR);
  });

  test("a scope without a proc.exec grant denies the spawn, audits spawn-denied, and nothing runs", () => {
    const { scope: g, broker, sink, root } = groundedScope(readAll());
    const evidence = join(root, "should-not-exist.txt");
    const outcome = M.spawnScoped({
      command: "node",
      args: ["-e", `require("node:fs").writeFileSync(${JSON.stringify(evidence)}, "ran")`],
      scope: g,
      broker,
    });
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.preflight.allowed).toBe(false);
    expect(existsSync(evidence)).toBe(false);
    expect(sink.records.filter((r) => r.kind === "spawn-denied").length).toBe(1);
  });

  test("a revoked grounding denies with stale-revision at preflight (§2.2.5)", () => {
    const { scope: g, broker, sink } = groundedScope();
    broker.revoke(g.manifest.workspace.id);
    const outcome = M.spawnScoped({ command: "node", args: ["-e", "1"], scope: g, broker });
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) {
      expect(outcome.preflight.allowed).toBe(false);
      expect(outcome.preflight.reason).toBe("stale-revision");
    }
    expect(sink.records.filter((r) => r.kind === "spawn-denied").length).toBe(1);
  });
});

describe("hygiene (§2.4.2)", () => {
  test("cwd is pinned to the canonical workspace root", () => {
    const { scope: g, broker, root } = groundedScope();
    const outcome = M.spawnScoped({ command: "node", args: ["-e", "console.log(process.cwd())"], scope: g, broker });
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.report.exitCode).toBe(0);
      expect(outcome.report.stdout.trim()).toBe(realpathSync(root));
    }
  });

  test("the child environment is exactly the allowlist plus the four HARKNESS variables", () => {
    const { scope: g, broker } = groundedScope();
    const outcome = M.spawnScoped({
      command: "node",
      args: ["-e", "console.log(JSON.stringify(Object.keys(process.env).sort()))"],
      scope: g,
      broker,
      env: { LEAKED_SECRET: "boom" },
    });
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    const keys = JSON.parse(outcome.report.stdout.trim()) as readonly string[];
    expect(keys).not.toContain("LEAKED_SECRET");
    for (const key of keys) {
      const sanctioned =
        (M.ENV_ALLOWLIST as readonly string[]).includes(key) ||
        ["HARKNESS_WORKSPACE", "HARKNESS_POLICY_DIGEST", "HARKNESS_ENFORCEMENT", "HARKNESS_REVISION"].includes(key);
      if (!sanctioned) throw new Error(`unsanctioned child env var: ${key}`);
    }
  });

  test("the HARKNESS_* variables bind the manifest", () => {
    const { scope: g, broker } = groundedScope();
    const outcome = M.spawnScoped({
      command: "node",
      args: [
        "-e",
        "console.log([process.env.HARKNESS_WORKSPACE, process.env.HARKNESS_POLICY_DIGEST, process.env.HARKNESS_ENFORCEMENT, process.env.HARKNESS_REVISION].join('|'))",
      ],
      scope: g,
      broker,
    });
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    const [ws, digest, mode, revision] = outcome.report.stdout.trim().split("|");
    expect(ws).toBe(g.manifest.workspace.canonicalRoot);
    expect(digest).toBe(g.manifest.policyDigest);
    expect(mode).toBe("advisory");
    expect(revision).toBe(g.manifest.groundingRevision);
  });

  test("pipe stdio captures stdout and stderr; a successful spawn audits kind spawn", () => {
    const { scope: g, broker, sink } = groundedScope();
    const outcome = M.spawnScoped({
      command: "node",
      args: ["-e", "console.log('out'); console.error('err')"],
      scope: g,
      broker,
    });
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.report.stdout).toContain("out");
      expect(outcome.report.stderr).toContain("err");
      expect(outcome.report.preflight.allowed).toBe(true);
    }
    expect(sink.records.filter((r) => r.kind === "spawn").length).toBe(1);
    expect(sink.records.filter((r) => r.kind === "decision").length).toBeGreaterThanOrEqual(1);
  });
});

describe("HARK_SHADOW — observe-only (§2.4.3)", () => {
  test("a denied preflight proceeds under shadow, audited shadowed:true with allowed unchanged", () => {
    const { scope: g, broker, sink, root } = groundedScope(readAll());
    const evidence = join(root, "shadow-ran.txt");
    const outcome = M.spawnScoped({
      command: "node",
      args: ["-e", `require("node:fs").writeFileSync(${JSON.stringify(evidence)}, "ran")`],
      scope: g,
      broker,
      env: { HARK_SHADOW: "1" },
    });
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.report.preflight.allowed).toBe(false);
      expect(outcome.report.preflight.shadowed).toBe(true);
    }
    expect(existsSync(evidence)).toBe(true);
    expect(sink.records.some((r) => r.shadowed === true)).toBe(true);
  });

  test("allows are unchanged under shadow", () => {
    const { scope: g, broker } = groundedScope();
    const outcome = M.spawnScoped({
      command: "node",
      args: ["-e", "console.log('fine')"],
      scope: g,
      broker,
      env: { HARK_SHADOW: "1" },
    });
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.report.preflight.allowed).toBe(true);
      expect(outcome.report.preflight.shadowed).toBe(false);
    }
  });
});

describe("superviseAgent (§2.4.5)", () => {
  test("wraps spawnScoped with the agent command and default args ['-p', prompt]", () => {
    const { scope: g, broker } = groundedScope();
    const outcome = M.superviseAgent({ prompt: "1+1", agentCommand: "node", scope: g, broker });
    expect(outcome.ok).toBe(true);
    if (outcome.ok) expect(outcome.report.stdout.trim()).toBe("2");
  });

  test("agentArgs override the default argument shape", () => {
    const { scope: g, broker } = groundedScope();
    const outcome = M.superviseAgent({
      prompt: "ignored",
      agentCommand: "node",
      agentArgs: ["-e", "console.log('agent-ran')"],
      scope: g,
      broker,
    });
    expect(outcome.ok).toBe(true);
    if (outcome.ok) expect(outcome.report.stdout.trim()).toBe("agent-ran");
  });
});
