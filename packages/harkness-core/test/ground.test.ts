/**
 * Red-phase suite for packages/harkness-core/src/ground.ts
 * Contract: specs/contracts/m3-interfaces.md §1.3 (state machine with no
 * skips; compiled Definition pins — id, namespace, revision, provenance,
 * clauses, requiredEffects, sourceDigest; allows() decision order a–e with
 * fs.list plan-decided; deep-frozen manifests; audit on every call), §1.5
 * (determinism pins), §4 (HK003/HK004 vs fail-closed denials). Normative:
 * authority-model-1.0.md §2 (the broker re-decodes the canonical text — bytes
 * cross the seam), §4 (fail-closed), §7 invariants 6–7.
 *
 * The broker here is a hand-built fake: ground() is core-pure and reaches the
 * OS only through the injected Broker (§0 purity).
 *
 * Single subtask: 14 tests must pass.
 */
import { describe, test, expect } from "bun:test";
import { createHash } from "node:crypto";
import { glob, prefix, encodeFormExprCanonical } from "@soverain/soverain-kernel";
import { decodeDefinition } from "@soverain/soverain-ir";
import { scope, andScope, orScope, neutralScope } from "../src/scope.ts";
import * as M from "../src/ground.ts";

const sha256 = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex");

const clock: { now(): string } = { now: () => "2026-07-27T12:00:00Z" };

function sink() {
  const records: { kind: string; timestamp: string; [key: string]: unknown }[] = [];
  return { records, append: (record: never) => void records.push(record) };
}

const PRINCIPAL = { principal: "alice", tool: "test-harness" };

const builder = () =>
  orScope(
    scope({ noun: "builder-read", guidance: "Read and list the whole workspace.", operations: ["fs.read", "fs.list"], resources: glob("resource", "**") }),
    scope({ noun: "builder-write", guidance: "Write and create only under src/.", operations: ["fs.write", "fs.create"], resources: glob("resource", "src/**") }),
  );

/** The grounding plan the run-side planner would derive for the skeleton workspace under builder. */
const PLAN = {
  decisions: [
    { path: "docs/readme.md", access: "read" },
    { path: "secrets/key.txt", access: "read" },
    { path: "src/app.ts", access: "write" },
    { path: "src/lib/util.ts", access: "write" },
  ],
  writeSubtrees: ["src", "src/lib"],
  listableDirs: ["docs", "secrets", "src", "src/lib"],
  deniedSymlinks: ["link-to-secret"],
  planDigest: sha256("fake-plan"),
} as const;

const WORKSPACE = { id: `ws:${sha256("/private/tmp/fake-root")}`, canonicalRoot: "/private/tmp/fake-root" } as const;

function fakeBroker() {
  const seen: M.GroundRequest[] = [];
  const broker = {
    seen,
    ground(request: M.GroundRequest) {
      seen.push(request);
      return {
        ok: true as const,
        grant: { workspace: WORKSPACE, universe: { entries: [], deniedSymlinks: PLAN.deniedSymlinks }, plan: PLAN, groundingRevision: "1" },
      };
    },
    isCurrent: () => true,
  };
  return broker;
}

function grounded(template = builder(), audit = sink()) {
  const broker = fakeBroker();
  const outcome = M.ground(template, { root: "/private/tmp/fake-root" }, broker as never, {
    clock,
    sink: audit,
    principal: PRINCIPAL,
  });
  if (!outcome.ok) throw new Error(`expected ok grounding: ${JSON.stringify(outcome.errors)}`);
  return { scope: outcome.scope, broker, audit };
}

describe("compileTemplate (§1.3.2, §1.5.1)", () => {
  test("is deterministic: same template, byte-identical canonical, equal digest", () => {
    const a = M.compileTemplate(builder());
    const b = M.compileTemplate(builder());
    expect(a.canonical).toBe(b.canonical);
    expect(a.digest).toBe(b.digest);
    expect(a.digest).toMatch(/^[0-9a-f]{64}$/);
  });

  test("compiles to the pinned scope Definition envelope", () => {
    const template = scope({
      noun: "read-src",
      guidance: "Read and list sources under src/.",
      operations: ["fs.read", "fs.list"],
      resources: prefix("resource", "src/"),
    });
    const compiled = M.compileTemplate(template);
    const decoded = decodeDefinition(compiled.canonical);
    if (!decoded.ok) throw new Error("canonical text does not decode");
    const d = decoded.definition as {
      kind: string;
      id: string;
      namespace: string;
      revision: string;
      schemaVersion: string;
      compilerVersion: string;
      sourceDigest: string;
      importGraph: readonly unknown[];
      requiredEffects: readonly string[];
      provenance: { author: string; tool: string; source: null; createdAt: string };
      guidance: readonly { clauseId: string; source: string; priority: string; text: string }[];
    };
    expect(d.kind).toBe("scope");
    expect(d.id).toBe("scope/read-src");
    expect(d.namespace).toBe("harkness.local");
    expect(d.revision).toBe("0");
    expect(d.schemaVersion).toBe("soverain/definition@1");
    expect(d.compilerVersion).toBe("m3");
    expect(d.importGraph).toEqual([] as never);
    expect(d.provenance).toEqual({ author: "harkness", tool: "harkness-core@m3", source: null, createdAt: "2026-07-27T00:00:00Z" });
    expect(d.guidance).toEqual([
      { clauseId: "atom:0", source: "read-src", priority: "0", text: "Read and list sources under src/." },
    ] as never);
    expect(d.requiredEffects).toEqual(["fs-read"]);
    expect(d.sourceDigest).toBe(sha256(encodeFormExprCanonical(template.paper)));
  });

  test("requiredEffects derive from admissible operations, sorted and unique", () => {
    const compiled = M.compileTemplate(
      orScope(
        scope({ noun: "writer", guidance: "Write src.", operations: ["fs.write", "fs.delete"], resources: glob("resource", "src/**") }),
        scope({ noun: "runner", guidance: "Run node.", operations: ["proc.exec"], resources: prefix("resource", "node") }),
      ),
    );
    const decoded = decodeDefinition(compiled.canonical);
    if (!decoded.ok) throw new Error("canonical text does not decode");
    expect((decoded.definition as { requiredEffects: readonly string[] }).requiredEffects).toEqual(["fs-write", "spawn"]);
  });
});

describe("ground() — the authority transition (§1.3.1)", () => {
  test("passes the canonical text — bytes, not objects — across the broker seam", () => {
    const { broker } = grounded();
    expect(broker.seen.length).toBe(1);
    expect(typeof broker.seen[0]!.definition).toBe("string");
    expect(broker.seen[0]!.definition).toBe(M.compileTemplate(builder()).canonical);
    expect(broker.seen[0]!.principal).toEqual(PRINCIPAL);
  });

  test("freezes the ProtectedManifest deeply, stamped advisory with the broker grant", () => {
    const { scope: g } = grounded();
    const manifest = g.manifest;
    expect(manifest.policyDigest).toBe(M.compileTemplate(builder()).digest);
    expect(manifest.workspace).toEqual(WORKSPACE);
    expect(manifest.groundingRevision).toBe("1");
    expect(manifest.enforcement).toBe("advisory");
    expect(manifest.principal).toEqual(PRINCIPAL);
    expect(manifest.groundedAt).toBe("2026-07-27T12:00:00Z");
    expect(Object.isFrozen(manifest)).toBe(true);
    expect(Object.isFrozen(manifest.plan)).toBe(true);
    expect(Object.isFrozen(manifest.plan.decisions)).toBe(true);
    expect(Object.isFrozen(manifest.plan.decisions[0])).toBe(true);
    expect(Object.isFrozen(manifest.workspace)).toBe(true);
    expect(Object.isFrozen(manifest.principal)).toBe(true);
  });

  test("a template containing the neutral element fails closed: HK003 plus one grounding-denied audit", () => {
    const audit = sink();
    const broker = fakeBroker();
    const outcome = M.ground(andScope(builder(), neutralScope), { root: "/x" }, broker as never, {
      clock,
      sink: audit,
      principal: PRINCIPAL,
    });
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.errors.some((e) => e.code === "HK003")).toBe(true);
    expect(audit.records.filter((r) => r.kind === "grounding-denied").length).toBe(1);
  });

  test("a broker refusal is an outcome with a grounding-denied audit, never a throw", () => {
    const audit = sink();
    const refusing = {
      ground: () => ({ ok: false as const, errors: [{ code: "HK005", path: [], message: "no such workspace" }] }),
      isCurrent: () => false,
    };
    const outcome = M.ground(builder(), { root: "/nope" }, refusing as never, { clock, sink: audit, principal: PRINCIPAL });
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.errors[0]!.code).toBe("HK005");
    expect(audit.records.filter((r) => r.kind === "grounding-denied").length).toBe(1);
  });
});

describe("allows() — decision order over the frozen plan (§1.3.3)", () => {
  test("plan ∧ rule allows reads, writes, and creation under writeSubtrees", () => {
    const { scope: g } = grounded();
    expect(g.allows({ operation: "fs.read", resource: "docs/readme.md" }).allowed).toBe(true);
    expect(g.allows({ operation: "fs.write", resource: "src/app.ts" }).allowed).toBe(true);
    const creation = g.allows({ operation: "fs.create", resource: "src/new-file.ts" });
    expect(creation.allowed).toBe(true);
    expect(creation.reason).toBe("rule-allow");
  });

  test("denies with the pinned reasons: rule-deny, unknown-resource, symlink-denied", () => {
    const { scope: g } = grounded();
    const ruleDeny = g.allows({ operation: "fs.write", resource: "docs/readme.md" });
    expect(ruleDeny.allowed).toBe(false);
    expect(ruleDeny.reason).toBe("rule-deny");
    const unknown = g.allows({ operation: "fs.create", resource: "docs/new.md" });
    expect(unknown.allowed).toBe(false);
    expect(unknown.reason).toBe("unknown-resource");
    const symlink = g.allows({ operation: "fs.read", resource: "link-to-secret" });
    expect(symlink.allowed).toBe(false);
    expect(symlink.reason).toBe("symlink-denied");
  });

  test("shape and vocabulary come first: invalid-action and unknown-operation", () => {
    const { scope: g } = grounded();
    const escape = g.allows({ operation: "fs.read", resource: "../outside" });
    expect(escape.allowed).toBe(false);
    expect(escape.reason).toBe("invalid-action");
    expect(escape.canonical).toBeNull();
    const absolute = g.allows({ operation: "fs.read", resource: "/etc/passwd" });
    expect(absolute.reason).toBe("invalid-action");
    const net = g.allows({ operation: "net.fetch", resource: "src/app.ts" });
    expect(net.allowed).toBe(false);
    expect(net.reason).toBe("unknown-operation");
  });

  test("resource paths canonicalize lexically before plan resolution (§1.5.3)", () => {
    const { scope: g } = grounded();
    for (const spelled of ["./src/app.ts", "src//app.ts", "src/./app.ts"]) {
      const decision = g.allows({ operation: "fs.write", resource: spelled });
      expect(decision.allowed).toBe(true);
      expect(decision.canonical).toEqual({ operation: "fs.write", resource: "src/app.ts" } as never);
    }
  });

  test("fs.list is plan-decided: member allows, universe dir denies, unknown dir is unknown-resource", () => {
    const { scope: g } = grounded();
    const listable = g.allows({ operation: "fs.list", resource: "secrets" });
    expect(listable.allowed).toBe(true);
    expect(listable.reason).toBe("rule-allow");
    const unknownDir = g.allows({ operation: "fs.list", resource: "no-such-dir" });
    expect(unknownDir.allowed).toBe(false);
    expect(unknownDir.reason).toBe("unknown-resource");
  });

  test("every call appends one advisory decision record through the bound sink and clock", () => {
    const audit = sink();
    const { scope: g } = grounded(builder(), audit);
    const before = audit.records.length;
    g.allows({ operation: "fs.read", resource: "docs/readme.md" });
    g.allows({ operation: "net.fetch", resource: "x" });
    expect(audit.records.length).toBe(before + 2);
    const record = audit.records[audit.records.length - 1]!;
    expect(record.kind).toBe("decision");
    expect(record.timestamp).toBe("2026-07-27T12:00:00Z");
    expect(record["enforcement"]).toBe("advisory");
    expect(record["shadowed"]).toBe(false);
    expect(record["workspaceIdentity"]).toBe(WORKSPACE.id);
  });
});

describe("explain() and decision determinism (§1.3.5, invariant 6)", () => {
  test("repeated decisions and explanations are deep-equal; pre-rule denials carry rule: null", () => {
    const { scope: g } = grounded();
    const action = { operation: "fs.read", resource: "docs/readme.md" };
    expect(g.allows(action)).toEqual(g.allows(action));
    expect(g.explain(action)).toEqual(g.explain(action));
    expect(g.explain(action).rule).not.toBeNull();
    expect(g.explain({ operation: "fs.read", resource: "../escape" }).rule).toBeNull();
  });
});
