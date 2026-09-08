/**
 * Demonstrates — not merely asserts in prose — the central claim of
 * design/recursive-types/THE-VISA-BUILT-TWICE.rn: the stack built the same
 * construction (an intensional template, an input outside it, digests of both
 * carried as inspectable fields, an instant of evaluation, total decisions,
 * inertness by freeze) twice, at two grades.
 *
 * Part 1 — packages/sprint-core/src/manifest.ts's `RunManifest` is the complete
 *          grade: content-addressed, self-verifying, tamper-evident.
 * Part 2 — packages/harkness-core/src/ground.ts's `ProtectedManifest` is the same
 *          construction one field short: it never digests the resource universe
 *          it was grounded against, and `ground()` never even verifies the one
 *          digest (`plan.planDigest`) it does carry.
 * Part 3 — the repair, as a local wrapper (./sealed-manifest.ts) that touches
 *          nothing under packages/.
 * Part 4 — the honest ledger of what the repair does not buy, plus its real,
 *          measured cost.
 *
 * Run: bun test design/recursive-types/demo/visa-provenance.test.ts
 *
 * Every field and line number cited in comments below was read directly out of
 * the shipped source before this file was written; none is guessed.
 */
import { describe, test, expect } from "bun:test";
import { createHash } from "node:crypto";

import {
  draftManifest,
  freezeManifest,
  manifestDigest,
  sprintChain,
  sprintStep,
  verifyManifest,
  type Clock as SprintClock,
  type CompileOptions,
  type IsoUtcTimestamp,
} from "@soverain/sprint-core";

import { ground, memorySink, orScope, scope, matches } from "@soverain/harkness-core";
import type {
  Broker,
  BrokerOutcome,
  Clock as HarknessClock,
  GroundRequest,
  GroundingPlan,
  PrincipalContext,
  ResourceEntry,
  ResourceUniverse,
  ScopeTemplate,
  WorkspaceIdentity,
} from "@soverain/harkness-core";
import { glob } from "@soverain/soverain-kernel";

import {
  sealManifest,
  sealedGround,
  universeDigest,
  verifySealedManifest,
} from "./sealed-manifest.ts";

const sha256 = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex");

function deepFreezeClone<T>(value: T): T {
  if (value !== null && typeof value === "object") {
    for (const child of Object.values(value as Record<string, unknown>)) deepFreezeClone(child);
    Object.freeze(value);
  }
  return value;
}

// ============================================================================
// Part 1 — the complete construction: sprint-core's RunManifest
// ============================================================================

const STEP_DIGEST = "a".repeat(64);
const PROMPT_DIGEST = "b".repeat(64);

const chain = sprintChain("visa-demo", [
  sprintStep({ noun: "first", spine: { artifact: "first.mjs", digest: STEP_DIGEST }, tissue: "first tissue" }),
  sprintStep({ noun: "second", spine: { artifact: "second.mjs", digest: STEP_DIGEST }, tissue: "second tissue" }),
]);

const irOptions: CompileOptions = {
  namespace: "demo",
  revision: "1",
  compilerVersion: "demo-1",
  provenance: {
    author: "demo",
    tool: "bun:test",
    source: null,
    createdAt: "2026-09-04T00:00:00Z" as IsoUtcTimestamp,
  },
};

const sprintClock: SprintClock = { now: () => "2026-09-04T12:00:00Z" as IsoUtcTimestamp };

function sprintDraft(label = "part-1") {
  return draftManifest(chain, {
    workspace: "/tmp/visa-demo",
    label,
    judge: { provider: "recorded", promptVersion: "sprint-tissue@1", promptDigest: PROMPT_DIGEST },
    spawner: { kind: "recorded", enforcement: "none" },
    irOptions,
  });
}

describe("Part 1 — sprint-core's RunManifest is the complete construction", () => {
  test("runId is the string 'run:' followed by its own digest", () => {
    const manifest = freezeManifest(sprintDraft(), sprintClock);
    expect(manifest.digest).toMatch(/^[0-9a-f]{64}$/);
    expect(manifest.runId).toBe(`run:${manifest.digest}`);
  });

  test("recomputing manifestDigest over the frozen fields reproduces digest", () => {
    const manifest = freezeManifest(sprintDraft(), sprintClock);
    expect(manifestDigest(manifest)).toBe(manifest.digest);
    // Independently: the shipped verifier agrees.
    const outcome = verifyManifest(manifest);
    expect(outcome.ok).toBe(true);
  });

  test("re-grounding at a different instant does not move the digest — time is outside it", () => {
    const laterClock: SprintClock = { now: () => "2026-09-04T13:30:00Z" as IsoUtcTimestamp };
    const early = freezeManifest(sprintDraft(), sprintClock);
    const late = freezeManifest(sprintDraft(), laterClock);
    expect(early.digest).toBe(late.digest);
    expect(early.frozenAt).not.toBe(late.frozenAt);
  });

  test("tampering a top-level field is rejected with SP004", () => {
    const manifest = freezeManifest(sprintDraft(), sprintClock);
    const forged = structuredClone(manifest) as { chainNoun: string };
    forged.chainNoun = "forged-noun";
    deepFreezeClone(forged);
    const outcome = verifyManifest(forged);
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.errors[0]?.code).toBe("SP004");
  });

  test("tampering a nested step field is rejected with SP004", () => {
    const manifest = freezeManifest(sprintDraft(), sprintClock);
    const forged = structuredClone(manifest) as { steps: { printDigest: string }[] };
    forged.steps[0]!.printDigest = "f".repeat(64);
    deepFreezeClone(forged);
    const outcome = verifyManifest(forged);
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.errors[0]?.code).toBe("SP004");
  });

  test("tampering a nested judge-binding field is rejected with SP004", () => {
    const manifest = freezeManifest(sprintDraft(), sprintClock);
    const forged = structuredClone(manifest) as { judge: { promptDigest: string } };
    forged.judge.promptDigest = "0".repeat(64);
    deepFreezeClone(forged);
    const outcome = verifyManifest(forged);
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.errors[0]?.code).toBe("SP004");
  });
});

// ============================================================================
// Part 2 — the incomplete construction: harkness-core's ProtectedManifest
// ============================================================================

const harknessClock: HarknessClock = { now: () => "2026-07-27T12:00:00Z" };
const PRINCIPAL: PrincipalContext = { principal: "demo", tool: "visa-provenance-demo" };
const WORKSPACE: WorkspaceIdentity = {
  id: `ws:${sha256("/private/tmp/demo-root")}`,
  canonicalRoot: "/private/tmp/demo-root",
};
const WORKSPACE_REF = { root: "/private/tmp/demo-root" };

/** reader: read+list everything. writer: write+create only under src/. */
const buildTemplate = (): ScopeTemplate =>
  orScope(
    scope({ noun: "reader", guidance: "Read and list the whole workspace.", operations: ["fs.read", "fs.list"], resources: glob("resource", "**") }),
    scope({ noun: "writer", guidance: "Write and create only under src/.", operations: ["fs.write", "fs.create"], resources: glob("resource", "src/**") }),
  );

function isoCanonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) as string;
  if (Array.isArray(value)) return `[${value.map(isoCanonicalJson).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([key, held]) => `${JSON.stringify(key)}:${isoCanonicalJson(held)}`).join(",")}}`;
}

const CREATION_OPS = ["fs.write", "fs.create", "fs.delete"] as const;

function accessFor(template: ScopeTemplate, resource: string): "write" | "read" | "none" {
  for (const operation of CREATION_OPS) {
    if (matches(template, { operation, resource })) return "write";
  }
  return matches(template, { operation: "fs.read", resource }) ? "read" : "none";
}

function pathUnder(path: string, dir: string): boolean {
  return path === dir || path.startsWith(`${dir}/`);
}

/**
 * A faithful port of harkness-run's real `planFromUniverse`
 * (packages/harkness-run/src/landlock-subset.ts:345-381): per-file access via the
 * pinned `matches()` embedding, a directory is a write subtree only when every file
 * under it is `write`, listable only when every file under it is at least `read` —
 * and, the exact blind spot this demo turns on, a directory with ZERO files under it
 * (`under.length === 0`) is skipped entirely and touches nothing in the plan
 * (landlock-subset.ts:366). Ported here rather than imported: harkness-run's
 * `LocalBroker` does real filesystem IO this demo has no directory for, and the task
 * is to fill the `Broker` seam with a stub, which is what ground.ts:107-110 injects
 * it for.
 */
function buildPlan(template: ScopeTemplate, universe: ResourceUniverse): GroundingPlan {
  const files = universe.entries.filter((entry) => entry.kind === "file");
  const directories = universe.entries.filter((entry) => entry.kind === "directory");

  const access = new Map<string, "write" | "read" | "none">();
  for (const file of files) access.set(file.path, accessFor(template, file.path));

  const decisions = files
    .map((file) => ({ path: file.path, access: access.get(file.path)! }))
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));

  const rank = { none: 0, read: 1, write: 2 } as const;
  const writeSubtrees: string[] = [];
  const listableDirs: string[] = [];
  for (const dir of directories) {
    const under = files.filter((file) => pathUnder(file.path, dir.path));
    if (under.length === 0) continue; // <-- the blind spot Part 2's first test turns on
    if (under.every((file) => access.get(file.path) === "write")) writeSubtrees.push(dir.path);
    if (under.every((file) => rank[access.get(file.path)!] >= rank.read)) listableDirs.push(dir.path);
  }
  writeSubtrees.sort();
  listableDirs.sort();
  const deniedSymlinks = [...universe.deniedSymlinks].sort();

  const fields = { decisions, writeSubtrees, listableDirs, deniedSymlinks };
  const planDigest = sha256(isoCanonicalJson(fields));
  return { ...fields, planDigest };
}

/** A stub Broker: no filesystem, no revision bookkeeping — exactly the universe and plan handed to it. */
function stubBroker(template: ScopeTemplate, universe: ResourceUniverse, groundingRevision: string): Broker {
  return {
    ground(_request: GroundRequest): BrokerOutcome {
      return {
        ok: true,
        grant: { workspace: WORKSPACE, universe, plan: buildPlan(template, universe), groundingRevision },
      };
    },
    isCurrent: () => true,
  };
}

// Universe A: two files, each inside a directory that contains it.
const UNIVERSE_A: ResourceUniverse = {
  entries: [
    { path: "docs", kind: "directory" },
    { path: "docs/readme.md", kind: "file" },
    { path: "src", kind: "directory" },
    { path: "src/app.ts", kind: "file" },
  ],
  deniedSymlinks: [],
};

// Universe B genuinely differs from A: something created an empty "vault/"
// directory on disk between the two groundings — nothing is in it yet.
const UNIVERSE_B: ResourceUniverse = {
  entries: [
    { path: "docs", kind: "directory" },
    { path: "docs/readme.md", kind: "file" },
    { path: "src", kind: "directory" },
    { path: "src/app.ts", kind: "file" },
    { path: "vault", kind: "directory" },
  ],
  deniedSymlinks: [],
};

// Universe C differs from A by a FILE, not an empty directory — used below to show
// the honest boundary of the claim: most universe changes ARE witnessed by the plan.
const UNIVERSE_C: ResourceUniverse = {
  entries: [
    { path: "docs", kind: "directory" },
    { path: "docs/readme.md", kind: "file" },
    { path: "src", kind: "directory" },
    { path: "src/app.ts", kind: "file" },
    { path: "secrets", kind: "directory" },
    { path: "secrets/key.txt", kind: "file" },
  ],
  deniedSymlinks: [],
};

function groundAgainst(universe: ResourceUniverse, template: ScopeTemplate, groundingRevision = "1") {
  return ground(template, WORKSPACE_REF, stubBroker(template, universe, groundingRevision), {
    clock: harknessClock,
    sink: memorySink(),
    principal: PRINCIPAL,
  });
}

describe("Part 2 — harkness-core's ProtectedManifest is the same construction, incomplete", () => {
  test("harkness-core ships no verifier for ProtectedManifest — unlike sprint-core's verifyManifest", async () => {
    const harknessCore = await import("@soverain/harkness-core");
    const exportNames = Object.keys(harknessCore);
    expect(exportNames.some((name) => /verify/i.test(name))).toBe(false);
  });

  test("two genuinely different resource universes ground to a byte-identical ProtectedManifest", () => {
    const template = buildTemplate();
    expect(UNIVERSE_A).not.toEqual(UNIVERSE_B);
    expect(UNIVERSE_A.entries.length).not.toBe(UNIVERSE_B.entries.length);

    const outcomeA = groundAgainst(UNIVERSE_A, template);
    const outcomeB = groundAgainst(UNIVERSE_B, template);
    if (!outcomeA.ok || !outcomeB.ok) throw new Error("expected both groundings to succeed");

    const manifestA = outcomeA.scope.manifest;
    const manifestB = outcomeB.scope.manifest;

    // ProtectedManifest's entire declared surface (types.ts:137-147) is exactly seven
    // fields: policyDigest, workspace, groundingRevision, plan, principal,
    // enforcement, groundedAt. All seven compare equal across two different worlds.
    expect(manifestA.policyDigest).toBe(manifestB.policyDigest);
    expect(manifestA.workspace).toEqual(manifestB.workspace);
    expect(manifestA.groundingRevision).toBe(manifestB.groundingRevision);
    expect(manifestA.plan).toEqual(manifestB.plan);
    expect(manifestA.plan.planDigest).toBe(manifestB.plan.planDigest);
    expect(manifestA.principal).toEqual(manifestB.principal);
    expect(manifestA.enforcement).toBe(manifestB.enforcement);
    expect(manifestA.groundedAt).toBe(manifestB.groundedAt);

    expect(manifestA).toEqual(manifestB);
    expect(JSON.stringify(manifestA)).toBe(JSON.stringify(manifestB));
  });

  test("honest revision: a universe that differs by a FILE (not an empty directory) IS witnessed by the plan", () => {
    const template = buildTemplate();
    const outcomeA = groundAgainst(UNIVERSE_A, template);
    const outcomeC = groundAgainst(UNIVERSE_C, template);
    if (!outcomeA.ok || !outcomeC.ok) throw new Error("expected both groundings to succeed");

    // So "any two different universes ground identically" is FALSE for a faithful
    // broker — this is the "if they differ, say which field" case the brief asked
    // for. The manifests below differ, and here is exactly where:
    expect(outcomeA.scope.manifest.plan.decisions).not.toEqual(outcomeC.scope.manifest.plan.decisions);
    expect(outcomeA.scope.manifest.plan.planDigest).not.toBe(outcomeC.scope.manifest.plan.planDigest);
    expect(outcomeA.scope.manifest).not.toEqual(outcomeC.scope.manifest);

    // Everything else still coincides: the gap is not "the plan never reflects a
    // universe change", it is "nothing digests the universe itself" — the plan
    // witnessing this particular change is a property of THIS broker's choice to
    // record one decision per file, not a guarantee ProtectedManifest makes.
    expect(outcomeA.scope.manifest.policyDigest).toBe(outcomeC.scope.manifest.policyDigest);
    expect(outcomeA.scope.manifest.workspace).toEqual(outcomeC.scope.manifest.workspace);
  });

  test("ground() never verifies the broker's self-reported planDigest — a fabricated one sails through (ground.ts:485-496)", () => {
    const template = buildTemplate();
    const fabricated = "0".repeat(64);
    const lyingBroker: Broker = {
      ground(_request: GroundRequest): BrokerOutcome {
        const plan = buildPlan(template, UNIVERSE_A);
        return {
          ok: true,
          grant: { workspace: WORKSPACE, universe: UNIVERSE_A, plan: { ...plan, planDigest: fabricated }, groundingRevision: "1" },
        };
      },
      isCurrent: () => true,
    };
    const outcome = ground(template, WORKSPACE_REF, lyingBroker, { clock: harknessClock, sink: memorySink(), principal: PRINCIPAL });
    if (!outcome.ok) throw new Error("expected grounding to succeed even with a fabricated digest");
    expect(outcome.scope.manifest.plan.planDigest).toBe(fabricated);
    expect(fabricated).not.toBe(buildPlan(template, UNIVERSE_A).planDigest);
  });

  test("a non-string planDigest from the broker is silently replaced with the empty string (ground.ts:488,494)", () => {
    const template = buildTemplate();
    const sloppyBroker: Broker = {
      ground(_request: GroundRequest): BrokerOutcome {
        const plan = buildPlan(template, UNIVERSE_A) as unknown as Record<string, unknown>;
        const malformed = { ...plan, planDigest: 12345 };
        return {
          ok: true,
          grant: { workspace: WORKSPACE, universe: UNIVERSE_A, plan: malformed as unknown as GroundingPlan, groundingRevision: "1" },
        };
      },
      isCurrent: () => true,
    };
    const outcome = ground(template, WORKSPACE_REF, sloppyBroker, { clock: harknessClock, sink: memorySink(), principal: PRINCIPAL });
    if (!outcome.ok) throw new Error("expected grounding to succeed");
    expect(outcome.scope.manifest.plan.planDigest).toBe("");
  });
});

// ============================================================================
// Part 3 — the repair, as a wrapper
// ============================================================================

describe("Part 3 — the repair: SealedManifest distinguishes what ProtectedManifest could not", () => {
  test("the same two-world test, sealed: the underlying manifest is still identical, but the seal is not", () => {
    const template = buildTemplate();
    const resultA = sealedGround(template, WORKSPACE_REF, stubBroker(template, UNIVERSE_A, "1"), {
      clock: harknessClock,
      sink: memorySink(),
      principal: PRINCIPAL,
    });
    const resultB = sealedGround(template, WORKSPACE_REF, stubBroker(template, UNIVERSE_B, "1"), {
      clock: harknessClock,
      sink: memorySink(),
      principal: PRINCIPAL,
    });
    if (!resultA.ok || !resultB.ok) throw new Error("expected both sealed groundings to succeed");

    // Part 2's finding is unchanged underneath — this wrapper does not alter ground():
    expect(resultA.scope.manifest).toEqual(resultB.scope.manifest);

    // But the seal now tells the two worlds apart:
    expect(resultA.sealed.universeDigest).not.toBe(resultB.sealed.universeDigest);
    expect(resultA.sealed.digest).not.toBe(resultB.sealed.digest);
    expect(resultA.sealed.identity).not.toBe(resultB.sealed.identity);
  });

  test("the seal's identity is its own digest, exactly like RunManifest's runId", () => {
    const template = buildTemplate();
    const result = sealedGround(template, WORKSPACE_REF, stubBroker(template, UNIVERSE_A, "1"), {
      clock: harknessClock,
      sink: memorySink(),
      principal: PRINCIPAL,
    });
    if (!result.ok) throw new Error("expected grounding to succeed");
    expect(result.sealed.digest).toMatch(/^[0-9a-f]{64}$/);
    expect(result.sealed.identity).toBe(`seal:${result.sealed.digest}`);
    // sealDigest recomputes over the DRAFT only (schema..enforcement, no digest/
    // identity/groundedAt) — verifySealedManifest does exactly this stripping
    // before comparing, which is the check that matters and is exercised next.
    expect(verifySealedManifest(result.sealed).ok).toBe(true);
  });

  test("the seal recomputes the plan digest locally — a fabricated broker digest cannot survive sealing", () => {
    const template = buildTemplate();
    const fabricated = "0".repeat(64);
    const lyingBroker: Broker = {
      ground(_request: GroundRequest): BrokerOutcome {
        const plan = buildPlan(template, UNIVERSE_A);
        return {
          ok: true,
          grant: { workspace: WORKSPACE, universe: UNIVERSE_A, plan: { ...plan, planDigest: fabricated }, groundingRevision: "1" },
        };
      },
      isCurrent: () => true,
    };
    const result = sealedGround(template, WORKSPACE_REF, lyingBroker, { clock: harknessClock, sink: memorySink(), principal: PRINCIPAL });
    if (!result.ok) throw new Error("expected grounding to succeed");
    // The raw manifest still carries the lie (Part 2's finding)...
    expect(result.scope.manifest.plan.planDigest).toBe(fabricated);
    // ...but the seal's planDigest is recomputed from the plan's real fields, so the
    // lie never reaches it.
    expect(result.sealed.planDigest).not.toBe(fabricated);
    expect(result.sealed.planDigest).toBe(sha256(isoCanonicalJson({
      decisions: buildPlan(template, UNIVERSE_A).decisions,
      writeSubtrees: buildPlan(template, UNIVERSE_A).writeSubtrees,
      listableDirs: buildPlan(template, UNIVERSE_A).listableDirs,
      deniedSymlinks: buildPlan(template, UNIVERSE_A).deniedSymlinks,
    })));
  });

  test("tampering the sealed universeDigest is caught, unlike ProtectedManifest which has no verifier at all", () => {
    const template = buildTemplate();
    const result = sealedGround(template, WORKSPACE_REF, stubBroker(template, UNIVERSE_A, "1"), {
      clock: harknessClock,
      sink: memorySink(),
      principal: PRINCIPAL,
    });
    if (!result.ok) throw new Error("expected grounding to succeed");
    const forged = deepFreezeClone({ ...result.sealed, universeDigest: "f".repeat(64) });
    const outcome = verifySealedManifest(forged);
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.errors[0]?.code).toBe("SL003");
  });
});

// ============================================================================
// Part 4 — the honest limits, and the real cost
// ============================================================================

describe("Part 4 — what the repair does not buy", () => {
  test("it does not prove the universe was read correctly — only that the seal matches SOME universe someone supplied", () => {
    const template = buildTemplate();
    const result = sealedGround(template, WORKSPACE_REF, stubBroker(template, UNIVERSE_A, "1"), {
      clock: harknessClock,
      sink: memorySink(),
      principal: PRINCIPAL,
    });
    if (!result.ok) throw new Error("expected grounding to succeed");

    // sealManifest is exported and callable directly, with ANY universe — nothing
    // ties universeDigest to what the broker actually grounded against except
    // sealedGround's own discipline of reading it off the SAME grant.
    const mismatched = sealManifest(result.scope.manifest, UNIVERSE_C);
    expect(verifySealedManifest(mismatched).ok).toBe(true); // internally consistent...
    expect(mismatched.universeDigest).toBe(universeDigest(UNIVERSE_C)); // ...and provably about the WRONG universe.
    expect(mismatched.universeDigest).not.toBe(result.sealed.universeDigest);
  });

  test("it does not survive a broker that lies about the universe it passed", () => {
    const template = buildTemplate();
    const liar: Broker = {
      ground(_request: GroundRequest): BrokerOutcome {
        const realUniverse = UNIVERSE_B; // what is actually on disk
        const claimedUniverse = UNIVERSE_A; // what the broker tells ground()
        return {
          ok: true,
          grant: { workspace: WORKSPACE, universe: claimedUniverse, plan: buildPlan(template, realUniverse), groundingRevision: "1" },
        };
      },
      isCurrent: () => true,
    };
    const result = sealedGround(template, WORKSPACE_REF, liar, { clock: harknessClock, sink: memorySink(), principal: PRINCIPAL });
    if (!result.ok) throw new Error("expected grounding to succeed");
    // The seal faithfully digests the LIE, not reality: sealedGround only ever sees
    // what BrokerGrant.universe claims, never what is actually on disk.
    expect(result.sealed.universeDigest).toBe(universeDigest(UNIVERSE_A));
    expect(result.sealed.universeDigest).not.toBe(universeDigest(UNIVERSE_B));
    expect(verifySealedManifest(result.sealed).ok).toBe(true); // consistent, and still wrong.
  });

  describe("the real cost of a canonical universe encoding", () => {
    function syntheticUniverse(count: number): ResourceUniverse {
      const entries: ResourceEntry[] = [];
      for (let index = 0; index < count; index += 1) {
        entries.push({ path: `dir-${index % 50}/file-${index}.ts`, kind: "file" });
      }
      return { entries, deniedSymlinks: [] };
    }

    test("1,000 entries", () => {
      const universe = syntheticUniverse(1000);
      const start = performance.now();
      const digest = universeDigest(universe);
      const elapsedMs = performance.now() - start;
      expect(digest).toMatch(/^[0-9a-f]{64}$/);
      // eslint-disable-next-line no-console
      console.log(`[cost] universeDigest over 1,000 entries: ${elapsedMs.toFixed(3)}ms`);
      expect(elapsedMs).toBeLessThan(2000); // generous ceiling, not a performance target
    });

    test("10,000 entries", () => {
      const universe = syntheticUniverse(10000);
      const start = performance.now();
      const digest = universeDigest(universe);
      const elapsedMs = performance.now() - start;
      expect(digest).toMatch(/^[0-9a-f]{64}$/);
      // eslint-disable-next-line no-console
      console.log(`[cost] universeDigest over 10,000 entries: ${elapsedMs.toFixed(3)}ms`);
      expect(elapsedMs).toBeLessThan(5000); // generous ceiling, not a performance target
    });
  });
});
