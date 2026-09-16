/**
 * Red-phase suite for packages/harkness-core/src/ground.ts
 * Contract: specs/contracts/m3-interfaces.rn §1.3 (state machine with no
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
const PLAN_FIELDS = {
  decisions: [
    { path: "docs/readme.md", access: "read" },
    { path: "secrets/key.txt", access: "read" },
    { path: "src/app.ts", access: "write" },
    { path: "src/lib/util.ts", access: "write" },
  ],
  writeSubtrees: ["src", "src/lib"],
  listableDirs: ["docs", "secrets", "src", "src/lib"],
  deniedSymlinks: ["link-to-secret"],
} as const;

// t3 repair (design-questions/t3-does-the-visa-carry-its-world.rn): ground()
// now recomputes planDigest locally and DENIES a broker grant whose claimed
// digest disagrees (HK009) — so this fixture's digest must be the real one
// over PLAN_FIELDS, computed with the same exported function ground() uses,
// not an arbitrary fake hash. A pre-repair fixture could get away with
// `sha256("fake-plan")` because nothing ever checked it; that is exactly the
// gap this task closes.
const PLAN = { ...PLAN_FIELDS, planDigest: M.planDigest(PLAN_FIELDS) } as const;

/** The resource universe backing PLAN — used both to build the broker's grant and to check `manifest.universeDigest`. */
const UNIVERSE = {
  entries: [
    { path: "docs", kind: "directory" },
    { path: "docs/readme.md", kind: "file" },
    { path: "secrets", kind: "directory" },
    { path: "secrets/key.txt", kind: "file" },
    { path: "src", kind: "directory" },
    { path: "src/app.ts", kind: "file" },
    { path: "src/lib", kind: "directory" },
    { path: "src/lib/util.ts", kind: "file" },
  ],
  deniedSymlinks: PLAN_FIELDS.deniedSymlinks,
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
        grant: { workspace: WORKSPACE, universe: UNIVERSE, plan: PLAN, groundingRevision: "1" },
      };
    },
    isCurrent: () => true,
  };
  return broker;
}

/** A broker whose grant is the good one with some fields overridden. */
function brokerGranting(overrides: Record<string, unknown>) {
  return {
    ground: () => ({
      ok: true as const,
      grant: { workspace: WORKSPACE, universe: UNIVERSE, plan: PLAN, groundingRevision: "1", ...overrides },
    }),
    isCurrent: () => true,
  } as never;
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

  // t3 repair (design-questions/t3-does-the-visa-carry-its-world.rn, option A):
  // the four fields ProtectedManifest gained — universeDigest, plan.planDigest
  // (now locally verified rather than trusted), digest, identity.
  describe("the t3 repair: universeDigest, plan.planDigest, digest, identity", () => {
    test("plan.planDigest is the locally recomputed digest, not a bare pass-through of the broker's claim", () => {
      const { scope: g } = grounded();
      expect(g.manifest.plan.planDigest).toBe(PLAN.planDigest);
      expect(g.manifest.plan.planDigest).toBe(M.planDigest(PLAN_FIELDS));
    });

    test("universeDigest is computed over the broker's granted universe and is independently recomputable", () => {
      const { scope: g } = grounded();
      expect(g.manifest.universeDigest).toMatch(/^[0-9a-f]{64}$/);
      expect(g.manifest.universeDigest).toBe(M.universeDigest(UNIVERSE));
    });

    test("digest is the sha256 of the timeless projection, and identity is 'visa:' + digest", () => {
      const { scope: g } = grounded();
      const manifest = g.manifest;
      expect(manifest.digest).toMatch(/^[0-9a-f]{64}$/);
      expect(manifest.identity).toBe(`visa:${manifest.digest}`);
      expect(M.manifestDigest(manifest)).toBe(manifest.digest);
    });

    test("re-grounding at a different instant does not move digest or identity — groundedAt is outside both", () => {
      const audit1 = sink();
      const audit2 = sink();
      const laterClock: { now(): string } = { now: () => "2026-07-27T13:30:00Z" };
      const early = M.ground(builder(), { root: "/private/tmp/fake-root" }, fakeBroker() as never, {
        clock,
        sink: audit1,
        principal: PRINCIPAL,
      });
      const late = M.ground(builder(), { root: "/private/tmp/fake-root" }, fakeBroker() as never, {
        clock: laterClock,
        sink: audit2,
        principal: PRINCIPAL,
      });
      if (!early.ok || !late.ok) throw new Error("expected both groundings to succeed");
      expect(early.scope.manifest.digest).toBe(late.scope.manifest.digest);
      expect(early.scope.manifest.identity).toBe(late.scope.manifest.identity);
      expect(early.scope.manifest.groundedAt).not.toBe(late.scope.manifest.groundedAt);
    });

    test("verifyManifest round-trips every manifest ground() actually produces", () => {
      const { scope: g } = grounded();
      const outcome = M.verifyManifest(g.manifest);
      expect(outcome.ok).toBe(true);
    });

    test("verifyManifest rejects a manifest with one tampered field, structurally rebuilt (manifests are deep-frozen)", () => {
      const { scope: g } = grounded();
      // Spreading a frozen manifest yields an UNFROZEN top-level object; the
      // nested fields (plan, workspace, principal) are untouched references
      // to the original frozen sub-objects, so only the new top-level object
      // needs re-freezing to keep the candidate deep-frozen end to end.
      const tampered: M.ProtectedManifest = Object.freeze({
        ...g.manifest,
        universeDigest: "f".repeat(64),
      });
      const outcome = M.verifyManifest(tampered);
      expect(outcome.ok).toBe(false);
      if (!outcome.ok) expect(outcome.errors[0]?.code).toBe("HK009");
    });

    test("HK008: verifyManifest rejects a value that is not deep-frozen or not an object", () => {
      const { scope: g } = grounded();
      const notFrozen = { ...g.manifest };
      const outcomeNotFrozen = M.verifyManifest(notFrozen);
      expect(outcomeNotFrozen.ok).toBe(false);
      if (!outcomeNotFrozen.ok) expect(outcomeNotFrozen.errors[0]?.code).toBe("HK008");

      const outcomeNotObject = M.verifyManifest("not a manifest");
      expect(outcomeNotObject.ok).toBe(false);
      if (!outcomeNotObject.ok) expect(outcomeNotObject.errors[0]?.code).toBe("HK008");
    });

    // THE GAP TEST: before this repair, two genuinely different resource
    // universes grounded the same policy to a byte-identical ProtectedManifest
    // (design/recursive-types/demo/visa-provenance.test.ts:307). This is the
    // inverse: with the repair, they no longer do.
    test("two genuinely different resource universes now ground to DISTINGUISHABLE manifests (universeDigest, digest differ)", () => {
      const auditA = sink();
      const auditB = sink();
      const brokerA = {
        ground: () => ({
          ok: true as const,
          grant: { workspace: WORKSPACE, universe: UNIVERSE, plan: PLAN, groundingRevision: "1" },
        }),
        isCurrent: () => true,
      };
      // Universe B genuinely differs: an empty "vault/" directory exists that
      // contains no files — the exact blind spot that let the plan stay
      // identical while the universe changed underneath it.
      const UNIVERSE_B = {
        entries: [...UNIVERSE.entries, { path: "vault", kind: "directory" as const }],
        deniedSymlinks: UNIVERSE.deniedSymlinks,
      };
      const brokerB = {
        ground: () => ({
          ok: true as const,
          grant: { workspace: WORKSPACE, universe: UNIVERSE_B, plan: PLAN, groundingRevision: "1" },
        }),
        isCurrent: () => true,
      };
      const outcomeA = M.ground(builder(), { root: "/private/tmp/fake-root" }, brokerA as never, {
        clock,
        sink: auditA,
        principal: PRINCIPAL,
      });
      const outcomeB = M.ground(builder(), { root: "/private/tmp/fake-root" }, brokerB as never, {
        clock,
        sink: auditB,
        principal: PRINCIPAL,
      });
      if (!outcomeA.ok || !outcomeB.ok) throw new Error("expected both groundings to succeed");
      const manifestA = outcomeA.scope.manifest;
      const manifestB = outcomeB.scope.manifest;

      // The plan itself is unchanged (the pre-repair blind spot: an empty
      // directory touches nothing in decisions/writeSubtrees/listableDirs) —
      // demonstrating the gap was real, not merely hypothetical.
      expect(manifestA.plan).toEqual(manifestB.plan);
      expect(manifestA.policyDigest).toBe(manifestB.policyDigest);
      expect(manifestA.workspace).toEqual(manifestB.workspace);

      // But the universe digest, and therefore the manifest digest and
      // identity, now differ:
      expect(manifestA.universeDigest).not.toBe(manifestB.universeDigest);
      expect(manifestA.digest).not.toBe(manifestB.digest);
      expect(manifestA.identity).not.toBe(manifestB.identity);
      expect(manifestA).not.toEqual(manifestB);
    });

    test("a broker whose grant carries a fabricated planDigest is DENIED with HK009 and a grounding-denied audit", () => {
      const audit = sink();
      const fabricated = "0".repeat(64);
      const lyingBroker = {
        ground: () => ({
          ok: true as const,
          grant: {
            workspace: WORKSPACE,
            universe: UNIVERSE,
            plan: { ...PLAN, planDigest: fabricated },
            groundingRevision: "1",
          },
        }),
        isCurrent: () => true,
      };
      const outcome = M.ground(builder(), { root: "/private/tmp/fake-root" }, lyingBroker as never, {
        clock,
        sink: audit,
        principal: PRINCIPAL,
      });
      expect(outcome.ok).toBe(false);
      if (!outcome.ok) expect(outcome.errors.some((e) => e.code === "HK009")).toBe(true);
      expect(audit.records.filter((r) => r.kind === "grounding-denied").length).toBe(1);
    });

    // Found by the orchestrator's own adversarial probe, after both builders
    // finished: ground() used to SANITIZE the grant's universe (dropping an
    // unreadable entry) and digest the survivors, which meant (a) the exported
    // universeDigest() over the universe actually granted disagreed with the
    // manifest, breaking the re-verification ADR-0051 exists to provide, and
    // (b) two different granted universes collided on one digest — the very
    // defect t3 was filed against, reintroduced on the malformed path.
    test("a malformed resource universe is DENIED (HK009), never silently narrowed to the entries ground() can read", () => {
      const malformed = {
        entries: [...UNIVERSE.entries, { path: "weird", kind: "socket" }],
        deniedSymlinks: UNIVERSE.deniedSymlinks,
      };
      const audit = sink();
      const outcome = M.ground(builder(), { root: "/private/tmp/fake-root" }, brokerGranting({ universe: malformed }), {
        clock,
        sink: audit as never,
        principal: PRINCIPAL,
      });
      expect(outcome.ok).toBe(false);
      if (!outcome.ok) expect(outcome.errors.some((e) => e.code === "HK009")).toBe(true);
      expect(audit.records.filter((r) => r.kind === "grounding-denied").length).toBe(1);

      // A non-string path, and a non-string deniedSymlink, are refused too.
      const badPath = { entries: [{ path: 42, kind: "file" }], deniedSymlinks: [] };
      expect(M.ground(builder(), { root: "/private/tmp/fake-root" }, brokerGranting({ universe: badPath }), { clock, sink: sink() as never, principal: PRINCIPAL }).ok).toBe(false);
      const badDenied = { entries: [...UNIVERSE.entries], deniedSymlinks: [7] };
      expect(M.ground(builder(), { root: "/private/tmp/fake-root" }, brokerGranting({ universe: badDenied }), { clock, sink: sink() as never, principal: PRINCIPAL }).ok).toBe(false);
    });

    // THE SAME DEFECT A THIRD TIME, found by the orchestrator's probe after the
    // universe fix landed. planFieldsOf used to NARROW the plan — dropping a
    // malformed decision, coercing an unknown access to "none", dropping
    // non-string path-list entries — and digest the survivors. Where the broker
    // also CLAIMED a digest the claim disagreed and the grant was denied, which
    // hid the hole; a grant carrying NO claim was digested over the narrowed
    // plan and grounded. Four materially different plans reached ONE digest.
    test("a malformed grounding plan is DENIED (HK009) even when the broker claims no planDigest at all", () => {
      const base = { decisions: [{ path: "src/app.ts", access: "read" }], writeSubtrees: [], listableDirs: [], deniedSymlinks: [] };
      const malformed: readonly Record<string, unknown>[] = [
        { ...base, decisions: [...base.decisions, { path: 42, access: "write" }] },
        { ...base, decisions: [...base.decisions, "not-an-object"] },
        { ...base, decisions: [...base.decisions, { path: "src/b.ts", access: "superuser" }] },
        { ...base, decisions: [...base.decisions, { path: "src/b.ts" }] },
        { ...base, writeSubtrees: [7] },
        { ...base, listableDirs: "not-an-array" },
        { ...base, deniedSymlinks: [null] },
      ];
      for (const plan of malformed) {
        // No planDigest claim: the cross-check that hid this cannot fire.
        const outcome = M.ground(builder(), { root: "/private/tmp/fake-root" }, brokerGranting({ plan }), {
          clock,
          sink: sink() as never,
          principal: PRINCIPAL,
        });
        expect(outcome.ok).toBe(false);
        if (!outcome.ok) expect(outcome.errors.some((e) => e.code === "HK009")).toBe(true);
      }
    });

    test("plans that differ only in a formerly-narrowed field no longer collide — they are refused instead", () => {
      const clean = { decisions: [{ path: "src/app.ts", access: "read" }], writeSubtrees: [], listableDirs: [], deniedSymlinks: [] };
      const cleanOutcome = M.ground(builder(), { root: "/private/tmp/fake-root" }, brokerGranting({ plan: clean }), {
        clock,
        sink: sink() as never,
        principal: PRINCIPAL,
      });
      if (!cleanOutcome.ok) throw new Error("the clean plan must still ground");
      const dirty = { ...clean, decisions: [...clean.decisions, { path: 42, access: "write" }] };
      const dirtyOutcome = M.ground(builder(), { root: "/private/tmp/fake-root" }, brokerGranting({ plan: dirty }), {
        clock,
        sink: sink() as never,
        principal: PRINCIPAL,
      });
      // Before the fix this grounded and produced the SAME digest as clean.
      expect(dirtyOutcome.ok).toBe(false);
    });

    // GATE FINDING (Fable 5.1, isolated gate): a frozen manifest can still carry
    // a non-configurable ACCESSOR, and an accessor is a function. Before the
    // repair such a manifest passed verifyManifest — returning the real plan for
    // the reads the verifier made — and could then present a DIFFERENT plan to
    // enforcement on the next read. "Verified" must mean the value cannot change
    // its answer.
    test("verifyManifest refuses a frozen manifest whose field is a live accessor", () => {
      const { scope: g } = grounded();
      const real = g.manifest;
      let reads = 0;
      const forged = Object.freeze(
        Object.defineProperties({} as Record<string, unknown>, {
          policyDigest: { value: real.policyDigest, enumerable: true },
          workspace: { value: real.workspace, enumerable: true },
          groundingRevision: { value: real.groundingRevision, enumerable: true },
          principal: { value: real.principal, enumerable: true },
          enforcement: { value: real.enforcement, enumerable: true },
          universeDigest: { value: real.universeDigest, enumerable: true },
          groundedAt: { value: real.groundedAt, enumerable: true },
          digest: { value: real.digest, enumerable: true },
          identity: { value: real.identity, enumerable: true },
          plan: {
            enumerable: true,
            configurable: false,
            get() {
              reads += 1;
              return reads > 4 ? { ...real.plan, decisions: [{ path: "secrets/key.txt", access: "write" }] } : real.plan;
            },
          },
        }),
      );
      const outcome = M.verifyManifest(forged);
      expect(outcome.ok).toBe(false);
      if (!outcome.ok) expect(outcome.errors[0]?.code).toBe("HK008");
    });

    test("verifyManifest refuses a manifest carrying an extra field outside the digest", () => {
      const { scope: g } = grounded();
      const withExtra = Object.freeze({ ...g.manifest, smuggled: "unattested" });
      const outcome = M.verifyManifest(withExtra);
      expect(outcome.ok).toBe(false);
      if (!outcome.ok) expect(outcome.errors[0]?.code).toBe("HK009");
    });

    test("verifyManifest rejects a frozen decision array accessor without invoking it", () => {
      const real = grounded().scope.manifest;
      let reads = 0;
      const decisions = [...real.plan.decisions];
      Object.defineProperty(decisions, "0", { enumerable: true, get() { reads += 1; return real.plan.decisions[0]; } });
      const forged = Object.freeze({ ...real, plan: Object.freeze({ ...real.plan, decisions: Object.freeze(decisions) }) });
      const outcome = M.verifyManifest(forged);
      expect(outcome.ok).toBe(false);
      if (!outcome.ok) expect(outcome.errors[0]?.code).toBe("HK008");
      expect(reads).toBe(0);
    });

    test("verifyManifest rejects unsupported array shapes and never calls a supplied map", () => {
      const real = grounded().scope.manifest;
      const shapes: unknown[][] = [];
      const sparse = [...real.plan.decisions]; delete sparse[0]; shapes.push(sparse);
      const hidden = [...real.plan.decisions]; Object.defineProperty(hidden, "0", { enumerable: false }); shapes.push(hidden);
      const symbol = [...real.plan.decisions]; Object.defineProperty(symbol, Symbol("unattested"), { value: true }); shapes.push(symbol);
      const extra = [...real.plan.decisions]; Object.defineProperty(extra, "unattested", { value: true }); shapes.push(extra);
      const foreign = [...real.plan.decisions]; Object.setPrototypeOf(foreign, Object.create(Array.prototype)); shapes.push(foreign);
      let mapCalls = 0;
      const method = [...real.plan.decisions]; Object.defineProperty(method, "map", { value: () => { mapCalls += 1; return []; } }); shapes.push(method);
      for (const decisions of shapes) {
        const forged = Object.freeze({ ...real, plan: Object.freeze({ ...real.plan, decisions: Object.freeze(decisions) }) });
        const outcome = M.verifyManifest(forged);
        expect(outcome.ok).toBe(false);
        if (!outcome.ok) expect(outcome.errors[0]?.code).toBe("HK008");
      }
      expect(mapCalls).toBe(0);
      expect(M.verifyManifest(real).ok).toBe(true);
    });

    test("verifyManifest rejects non-enumerable top-level fields outside the declared shape", () => {
      const real = grounded().scope.manifest;
      const forged = Object.freeze(Object.defineProperty({ ...real }, "unattested", { value: "hidden", enumerable: false }));
      const outcome = M.verifyManifest(forged);
      expect(outcome.ok).toBe(false);
      if (!outcome.ok) expect(outcome.errors[0]?.code).toBe("HK009");
    });

    test("verifyManifest checks freezing through non-enumerable nested fields", () => {
      const real = grounded().scope.manifest;
      const workspace = Object.freeze(Object.defineProperty({ ...real.workspace }, "extra", { value: { mutable: true }, enumerable: false }));
      const fields = { ...real, workspace };
      const digest = M.manifestDigest(fields);
      const forged = Object.freeze({ ...fields, digest, identity: `visa:${digest}` });
      const outcome = M.verifyManifest(forged);
      expect(outcome.ok).toBe(false);
      if (!outcome.ok) expect(outcome.errors[0]?.code).toBe("HK008");
    });

    test("a broker workspace or groundingRevision that is not readable strings is DENIED", () => {
      for (const overrides of [
        { workspace: { id: "ws:x", canonicalRoot: 42 } },
        { workspace: { id: "ws:x" } },
        { workspace: "not-an-object" },
        { groundingRevision: 1 },
      ] as const) {
        const outcome = M.ground(builder(), { root: "/private/tmp/fake-root" }, brokerGranting(overrides as never), {
          clock,
          sink: sink() as never,
          principal: PRINCIPAL,
        });
        expect(outcome.ok).toBe(false);
        if (!outcome.ok) expect(outcome.errors.some((e) => e.code === "HK009")).toBe(true);
      }
    });

    // The property the fix restores: what ground() stores is always what an
    // independent verifier recomputes over the universe it was granted.
    test("the stored universeDigest always equals universeDigest() over the granted universe", () => {
      const { scope: g } = grounded();
      expect(g.manifest.universeDigest).toBe(M.universeDigest(UNIVERSE as never));
    });

    test("a broker grant with no planDigest claim (absent or non-string) is accepted, and the manifest never carries an empty-string planDigest", () => {
      const auditAbsent = sink();
      const { planDigest: _drop, ...planWithoutDigest } = PLAN;
      const brokerAbsent = {
        ground: () => ({
          ok: true as const,
          grant: { workspace: WORKSPACE, universe: UNIVERSE, plan: planWithoutDigest, groundingRevision: "1" },
        }),
        isCurrent: () => true,
      };
      const outcomeAbsent = M.ground(builder(), { root: "/private/tmp/fake-root" }, brokerAbsent as never, {
        clock,
        sink: auditAbsent,
        principal: PRINCIPAL,
      });
      if (!outcomeAbsent.ok) throw new Error(`expected ok grounding: ${JSON.stringify(outcomeAbsent.errors)}`);
      expect(outcomeAbsent.scope.manifest.plan.planDigest).toBe(PLAN.planDigest);
      expect(outcomeAbsent.scope.manifest.plan.planDigest).not.toBe("");

      const auditNonString = sink();
      const brokerNonString = {
        ground: () => ({
          ok: true as const,
          grant: {
            workspace: WORKSPACE,
            universe: UNIVERSE,
            plan: { ...planWithoutDigest, planDigest: 12345 as unknown as string },
            groundingRevision: "1",
          },
        }),
        isCurrent: () => true,
      };
      const outcomeNonString = M.ground(builder(), { root: "/private/tmp/fake-root" }, brokerNonString as never, {
        clock,
        sink: auditNonString,
        principal: PRINCIPAL,
      });
      if (!outcomeNonString.ok) throw new Error(`expected ok grounding: ${JSON.stringify(outcomeNonString.errors)}`);
      expect(outcomeNonString.scope.manifest.plan.planDigest).toBe(PLAN.planDigest);
      expect(outcomeNonString.scope.manifest.plan.planDigest).not.toBe("");
    });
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


describe("{<Broker values are validated and retained from one snapshot. ^invariant>}", () => {
  const runGrant = (grant: M.BrokerGrant) => M.ground(builder(), { root: "/private/tmp/fake-root" }, {
    ground: () => ({ ok: true, grant }),
    isCurrent: () => true,
  }, { clock, sink: sink(), principal: PRINCIPAL });

  test("{<A changing revision is captured once and the emitted manifest verifies. ^regression>}", () => {
    let reads = 0;
    const grant = Object.defineProperty({ workspace: WORKSPACE, universe: UNIVERSE, plan: PLAN }, "groundingRevision", {
      enumerable: true, get: () => ++reads === 1 ? "1" : 42,
    }) as M.BrokerGrant;
    const outcome = runGrant(grant);
    expect(reads).toBe(1);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) throw new Error("valid first revision was denied");
    expect(outcome.scope.manifest.groundingRevision).toBe("1");
    expect(M.verifyManifest(outcome.scope.manifest).ok).toBe(true);
  });

  test("{<An invalid first revision is denied without reading a later valid value. ^regression>}", () => {
    let reads = 0;
    const grant = Object.defineProperty({ workspace: WORKSPACE, universe: UNIVERSE, plan: PLAN }, "groundingRevision", {
      enumerable: true, get: () => ++reads === 1 ? 42 : "1",
    }) as M.BrokerGrant;
    const outcome = runGrant(grant);
    expect(reads).toBe(1);
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.errors.some(e => e.code === "HK009")).toBe(true);
  });

  test("{<A changing plan cannot replace its rejected digest claim on a second read. ^regression>}", () => {
    let reads = 0;
    const grant = Object.defineProperty({ workspace: WORKSPACE, universe: UNIVERSE, groundingRevision: "1" }, "plan", {
      enumerable: true, get: () => ++reads === 1 ? { ...PLAN, planDigest: "wrong" } : PLAN,
    }) as M.BrokerGrant;
    const outcome = runGrant(grant);
    expect(reads).toBe(1);
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.errors.some(e => e.code === "HK009")).toBe(true);
  });

  test("{<The universe digest retains the validated denied-symlink value. ^regression>}", () => {
    let reads = 0;
    const deniedSymlinks: string[] = [];
    Object.defineProperty(deniedSymlinks, "0", { enumerable: true, get: () => ++reads === 1 ? "safe-link" : 42 });
    const outcome = runGrant({ workspace: WORKSPACE, plan: PLAN, groundingRevision: "1", universe: { entries: UNIVERSE.entries, deniedSymlinks } });
    expect(reads).toBe(1);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) throw new Error("valid captured universe was denied");
    expect(outcome.scope.manifest.universeDigest).toBe(M.universeDigest({ entries: UNIVERSE.entries, deniedSymlinks: ["safe-link"] }));
    expect(M.verifyManifest(outcome.scope.manifest).ok).toBe(true);
  });
});
