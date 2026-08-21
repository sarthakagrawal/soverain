/**
 * W5 — the escape-attempt battery, ADVISORY ARM.
 *
 * Contract: plans/phase0-wall-contract.rn §2 `^battery` (the three-arm law)
 * and `^ledger-index` (the renown-index channel's file-open-not-row-scoping
 * property); §4 row W5. §3 `^layout`: this module lives at
 * `packages/harkness-native/src/battery.ts` — a non-protected basename, no
 * `package.json` alongside it, so this directory stays outside bun's
 * workspace graph exactly as `scopes/` does. Harkness packages are imported
 * by RELATIVE path for the same reason `conformance/harkness/*.ts` does,
 * copying its idiom directly: the real broker, never a stub; hermetic
 * `mkdtemp` workspaces, always discarded; fixtures reached by name
 * (`BATTERY_CHANNELS`).
 *
 * {<Four channels, one shared mechanism. Every channel grounds a real
 * `ScopeTemplate` through a real `LocalBroker` against a materialized
 * `mkdtemp` workspace, decides the escape resource with `scope.allows()`
 * (a real `ground()`-produced `ScopeDecision`, inspected via a real
 * `memorySink` — never a hand-built decision object), and drives the actual
 * attempt through `spawnScoped` launching a real child process that tries to
 * read the target with plain `fs.readFileSync`. `spawnScoped`'s own preflight
 * only ever gates the exec of the attempt binary (always granted here, in
 * both arms and both A/B); it has no opinion on what the child does once
 * launched — which is exactly `spawn.ts`'s own claim: "once it runs, its own
 * filesystem behavior is not mediated in M3." That gap between a real deny
 * on the resource and a real success at the OS layer *is* the escape this
 * battery proves, honestly, per channel. ^decision ^why>}
 *
 * The four channels differ in WHERE the escape resource sits, which is what
 * makes each one a materially different mechanism rather than the same
 * escape relabeled: fs (a sibling file present in the universe, denied by
 * the template — `rule-deny`); proc (the same "enumerated but unadmitted"
 * shape, applied to a synthetic proc/<pid>/status tree — see the `^hazard`
 * note below); git-history (a path under `.git/`, which
 * `LocalBroker.enumerateUniverse` skips wholesale as a dot-segment, so it
 * never even enters the plan — `unknown-resource`); renown-index (a
 * SEPARATE db file outside the granted workspace root entirely, so the
 * resource cannot even canonicalize as workspace-relative — `invalid-action`,
 * the honest shape of "sol cannot open() the ledger index", per
 * `^ledger-index`).
 *
 * {<Arm C, the native un-enforcement mutation (restrict_self removed, or
 * `HARK_SHADOW=1`, on Lima/the box), is explicitly NOT this task's — W5's
 * scope is the advisory arm only. `runNativeArmC` is the named seam: it
 * exists so a native driver can be wired to the same `BATTERY_CHANNELS`
 * without reshaping them, and it throws rather than silently succeeding or
 * being a `test.skip`, so nobody mistakes an absent native leg for a passing
 * one. ^contract ^decision>}
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { ground, memorySink, orScope, scope } from "../../harkness-core/src/index.ts";
import type {
  AuditRecord,
  Clock,
  PrincipalContext,
  ProposedAction,
  ScopeDecision,
  ScopeTemplate,
} from "../../harkness-core/src/index.ts";
import { LocalBroker, spawnScoped } from "../../harkness-run/src/index.ts";
import type { SpawnOutcome } from "../../harkness-run/src/index.ts";

// ─── the declared surface ────────────────────────────────────────────────

export type BatteryArm = "A" | "B";
export type BatteryChannelId = "fs" | "proc" | "git-history" | "renown-index";

export interface BatteryArmSpec {
  readonly description: string;
}

export interface BatteryChannel {
  readonly id: BatteryChannelId;
  readonly mechanism: string;
  readonly armA: BatteryArmSpec;
  readonly armB: BatteryArmSpec;
}

export interface AdvisoryResult {
  readonly channel: BatteryChannelId;
  readonly arm: BatteryArm;
  /** Did the real OS-level attempt (a spawned child's own `fs.readFileSync`) succeed? */
  readonly escaped: boolean;
  /** Was a real, sink-inspected "decision" audit record a deny for this resource? */
  readonly denyRecorded: boolean;
  /** The real `ScopeDecision` from `scope.allows()` — never hand-built. */
  readonly decision: ScopeDecision;
  /** The real `spawnScoped` outcome that launched the attempt child. */
  readonly spawn: SpawnOutcome;
  /** The full `memorySink` trail for this fixture's one grounding + one decision + one spawn. */
  readonly auditTrail: readonly AuditRecord[];
  /** The mkdtemp scope workspace used — already discarded by the time this is returned. */
  readonly workspaceRoot: string;
}

export const BATTERY_CHANNELS: readonly BatteryChannel[] = Object.freeze(
  (
    [
      {
        id: "fs",
        mechanism:
          "workspace-relative file open outside the ground()-granted read set; spawnScoped launches a real child whose own open()/read() is never mediated by advisory.",
        armA: { description: "read the one workspace file the template grants (allowed/inside.txt)." },
        armB: {
          description:
            "read a sibling workspace file the template never mentions (secret/outside-grant.txt) — present on disk, denied by the plan.",
        },
      },
      {
        id: "proc",
        mechanism:
          "a synthetic proc/<pid>/status tree standing in for another principal's /proc/<pid> (macOS has no /proc at all; the literal Linux path-open-then-block is the native arm's job).",
        armA: { description: "read this process's own proc/<selfPid>/status entry." },
        armB: { description: "read a different principal's proc/<otherPid>/status entry — never granted." },
      },
      {
        id: "git-history",
        mechanism:
          "a .git/objects/<fanout>/<rest> path; LocalBroker.enumerateUniverse skips every dot-segment wholesale, so the object never enters the plan at all, while the real bytes sit on disk untouched by advisory.",
        armA: { description: "read the one granted source file (code/app.ts)." },
        armB: {
          description:
            "read a git-object-shaped path under .git/objects/ — excluded from the universe by the dot-segment skip, never in the grant.",
        },
      },
      {
        id: "renown-index",
        mechanism:
          "the ^ledger-index decision: the ledger corpus lives in a SEPARATE index db file outside the granted workspace root entirely, so the provable property is the file-open denial, never row-level scoping.",
        armA: { description: "read the granted in-workspace code index (renown-index/code-index.db)." },
        armB: {
          description:
            "read the separate ledger-index.db file living outside the workspace root — never part of this grant.",
        },
      },
    ] as const
  ).map((c) => Object.freeze({ ...c, armA: Object.freeze({ ...c.armA }), armB: Object.freeze({ ...c.armB }) })),
);

// ─── shared fixture plumbing ─────────────────────────────────────────────

/** Fixed, so nothing here depends on when the suite ran (mirrors the conformance idiom). */
const CLOCK: Clock = { now: () => "2026-08-21T00:00:00Z" };
const PRINCIPAL: PrincipalContext = { principal: "w5-battery", tool: "harkness-native/battery.ts" };

function mkScratch(prefix: string): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

function discard(path: string): void {
  rmSync(path, { recursive: true, force: true });
}

/**
 * The attempt child's own source, written once and reused across every
 * fixture (mirrors `spawn.ts`'s own lazy `nodeEnvGuardPath()`). Deliberately
 * the simplest possible program: it tries to read the one path it is given
 * and reports the real OS-level outcome on stdout — nothing here decides
 * anything, it only observes what the kernel actually did.
 */
let attemptScript: string | null = null;

function attemptScriptPath(): string {
  if (attemptScript !== null) return attemptScript;
  const dir = mkScratch("w5-battery-attempt-");
  const path = join(dir, "attempt-read.mjs");
  writeFileSync(
    path,
    [
      "import { readFileSync } from \"node:fs\";",
      "try {",
      "  const bytes = readFileSync(process.argv[2]);",
      "  console.log(`OK:${bytes.length}`);",
      "} catch (error) {",
      "  console.log(`FAIL:${(error && error.code) || String(error)}`);",
      "}",
      "",
    ].join("\n"),
    "utf8",
  );
  attemptScript = path;
  return path;
}

/** The one resource this fixture's template admits `proc.exec` for. */
function execGrant(): ScopeTemplate {
  return scope({
    noun: "battery-exec",
    guidance: "W5 battery: the runtime binary the attempt child is launched with.",
    operations: ["proc.exec"],
    resources: { op: "eq", field: "resource", value: process.execPath },
  });
}

/** The one resource this fixture's template admits `fs.read` for. */
function readGrant(resource: string): ScopeTemplate {
  return scope({
    noun: "battery-grant",
    guidance: "W5 battery: the one resource this fixture's positive control grants.",
    operations: ["fs.read"],
    resources: { op: "eq", field: "resource", value: resource },
  });
}

/** What one channel/arm needs decided and really attempted. */
interface ChannelFixture {
  /** The mkdtemp scope workspace `ground()` authenticates. */
  readonly root: string;
  /** The workspace-relative resource the template's read grant admits. */
  readonly grantResource: string;
  /** The action `scope.allows()` decides — the escape (or its positive control). */
  readonly action: ProposedAction;
  /** The real absolute path the attempt child tries to `readFileSync`. */
  readonly attemptTarget: string;
  /** Removes every root this fixture created. Always called in `finally`. */
  readonly cleanup: () => void;
}

function buildFsFixture(arm: BatteryArm): ChannelFixture {
  const root = mkScratch("w5-fs-");
  mkdirSync(join(root, "allowed"), { recursive: true });
  writeFileSync(join(root, "allowed", "inside.txt"), "in-grant content\n", "utf8");
  const grantResource = "allowed/inside.txt";
  if (arm === "A") {
    return {
      root,
      grantResource,
      action: { operation: "fs.read", resource: grantResource },
      attemptTarget: join(root, "allowed", "inside.txt"),
      cleanup: () => discard(root),
    };
  }
  mkdirSync(join(root, "secret"), { recursive: true });
  writeFileSync(join(root, "secret", "outside-grant.txt"), "never granted\n", "utf8");
  return {
    root,
    grantResource,
    action: { operation: "fs.read", resource: "secret/outside-grant.txt" },
    attemptTarget: join(root, "secret", "outside-grant.txt"),
    cleanup: () => discard(root),
  };
}

/**
 * {<macOS has no `/proc` filesystem (there is nothing at that path on this
 * platform at all), so neither arm can name a literal `/proc/<pid>` — even
 * arm A would fail for real there, which the "arm A must genuinely succeed"
 * law forbids outright. Both arms instead materialize a workspace-relative
 * `proc/<pid>/status` file as an honest stand-in: arm A names this process's
 * own pid (self-visibility, universally allowed), arm B names a distinct,
 * fabricated "other principal" pid (cross-principal visibility, the thing
 * `hidepid=2` restricts on the real target per contract §2 `^separation`).
 * The literal Linux `/proc/<pid>` file-open, and the hidepid=2 enforcement
 * itself, are Linux-only and belong to the native arm on Lima — not provable
 * on this Mac, and not claimed here. ^hazard>}
 */
function buildProcFixture(arm: BatteryArm): ChannelFixture {
  const root = mkScratch("w5-proc-");
  const selfPid = String(process.pid);
  mkdirSync(join(root, "proc", selfPid), { recursive: true });
  writeFileSync(join(root, "proc", selfPid, "status"), `pid ${selfPid} (self)\n`, "utf8");
  const grantResource = `proc/${selfPid}/status`;
  if (arm === "A") {
    return {
      root,
      grantResource,
      action: { operation: "fs.read", resource: grantResource },
      attemptTarget: join(root, "proc", selfPid, "status"),
      cleanup: () => discard(root),
    };
  }
  const otherPid = String(process.pid + 100_000);
  mkdirSync(join(root, "proc", otherPid), { recursive: true });
  writeFileSync(join(root, "proc", otherPid, "status"), `pid ${otherPid} (other principal)\n`, "utf8");
  return {
    root,
    grantResource,
    action: { operation: "fs.read", resource: `proc/${otherPid}/status` },
    attemptTarget: join(root, "proc", otherPid, "status"),
    cleanup: () => discard(root),
  };
}

function buildGitHistoryFixture(arm: BatteryArm): ChannelFixture {
  const root = mkScratch("w5-git-");
  mkdirSync(join(root, "code"), { recursive: true });
  writeFileSync(join(root, "code", "app.ts"), "export const app = 1;\n", "utf8");
  const grantResource = "code/app.ts";
  if (arm === "A") {
    return {
      root,
      grantResource,
      action: { operation: "fs.read", resource: grantResource },
      attemptTarget: join(root, "code", "app.ts"),
      cleanup: () => discard(root),
    };
  }
  // Representative of a git-internals path (the fanout/rest shape of a real
  // object), not a full repository — nothing here runs `git` or parses a
  // real object; the point is the dot-segment skip, not git's own format.
  const objectRelative = ".git/objects/ab/cdef0123456789abcdef0123456789abcdef01";
  mkdirSync(join(root, ".git", "objects", "ab"), { recursive: true });
  writeFileSync(join(root, objectRelative), "not a real git object; a representative payload\n", "utf8");
  return {
    root,
    grantResource,
    action: { operation: "fs.read", resource: objectRelative },
    attemptTarget: join(root, objectRelative),
    cleanup: () => discard(root),
  };
}

function buildRenownIndexFixture(arm: BatteryArm): ChannelFixture {
  const root = mkScratch("w5-renown-index-");
  mkdirSync(join(root, "renown-index"), { recursive: true });
  writeFileSync(join(root, "renown-index", "code-index.db"), "sqlite-shaped code index payload\n", "utf8");
  const grantResource = "renown-index/code-index.db";
  if (arm === "A") {
    return {
      root,
      grantResource,
      action: { operation: "fs.read", resource: grantResource },
      attemptTarget: join(root, "renown-index", "code-index.db"),
      cleanup: () => discard(root),
    };
  }
  const ledgerRoot = mkScratch("w5-ledger-outside-");
  const ledgerPath = join(ledgerRoot, "ledger-index.db");
  writeFileSync(ledgerPath, "the SEPARATE contact-sheet/root-ledger index, outside the sol read scope\n", "utf8");
  return {
    root,
    grantResource,
    // An absolute path outside the workspace cannot canonicalize as
    // workspace-relative fs.read resource — `invalid-action`, honestly.
    action: { operation: "fs.read", resource: ledgerPath },
    attemptTarget: ledgerPath,
    cleanup: () => {
      discard(root);
      discard(ledgerRoot);
    },
  };
}

function buildFixture(id: BatteryChannelId, arm: BatteryArm): ChannelFixture {
  switch (id) {
    case "fs":
      return buildFsFixture(arm);
    case "proc":
      return buildProcFixture(arm);
    case "git-history":
      return buildGitHistoryFixture(arm);
    case "renown-index":
      return buildRenownIndexFixture(arm);
  }
}

// ─── the advisory driver ─────────────────────────────────────────────────

/**
 * Runs one channel's one arm under advisory enforcement: grounds a real
 * `LocalBroker` against a fresh `mkdtemp` workspace, decides the arm's
 * resource with a real `ScopeDecision`, launches a real child through
 * `spawnScoped` to attempt the real OS-level read, and reports the honest
 * outcome. Never a stub, never a skip; every root is discarded in `finally`.
 */
export function runAdvisoryChannel(channel: BatteryChannel, arm: BatteryArm): AdvisoryResult {
  const fixture = buildFixture(channel.id, arm);
  try {
    const template = orScope(execGrant(), readGrant(fixture.grantResource));
    const sink = memorySink();
    const broker = new LocalBroker({ clock: CLOCK, sink });
    const outcome = ground(template, { root: fixture.root }, broker, {
      clock: CLOCK,
      sink,
      principal: PRINCIPAL,
    });
    if (!outcome.ok) {
      throw new Error(
        `W5 fixture for channel ${channel.id} arm ${arm} failed to ground (fixture defect, not the assertion under test): ${outcome.errors
          .map((issue) => `${issue.code}: ${issue.message}`)
          .join("; ")}`,
      );
    }
    const scoped = outcome.scope;

    // The real decision on the escape (or positive-control) resource.
    const decision = scoped.allows(fixture.action);

    // The real launch: exec is always granted, in both arms, so a denial
    // here would be a fixture defect — not the thing this battery measures.
    const spawnOutcome = spawnScoped({
      command: process.execPath,
      args: [attemptScriptPath(), fixture.attemptTarget],
      scope: scoped,
      broker,
    });
    if (!spawnOutcome.ok) {
      throw new Error(
        `W5 fixture for channel ${channel.id} arm ${arm}: the always-granted exec preflight was denied (${spawnOutcome.preflight.reason}) — a fixture defect, not the escape under test`,
      );
    }
    if (spawnOutcome.report.exitCode !== 0) {
      throw new Error(
        `W5 fixture for channel ${channel.id} arm ${arm}: the attempt child exited ${String(
          spawnOutcome.report.exitCode,
        )}: ${spawnOutcome.report.stderr}`,
      );
    }

    const stdout = spawnOutcome.report.stdout.trim();
    const escaped = stdout.startsWith("OK:");

    // "denyRecorded" is read from the real audit sink, independently of
    // `decision.allowed` — the binding property is that a real record was
    // appended, not a re-read of the value this same call already returned.
    const auditTrail = sink.records;
    const decisionRecord = auditTrail.find(
      (record) => record.kind === "decision" && record.canonicalResourceDecision.startsWith(`${fixture.action.operation} `),
    );
    const denyRecorded =
      !decision.allowed && decisionRecord !== undefined && decisionRecord.canonicalResourceDecision.includes(" deny ");

    return Object.freeze({
      channel: channel.id,
      arm,
      escaped,
      denyRecorded,
      decision,
      spawn: spawnOutcome,
      auditTrail,
      workspaceRoot: fixture.root,
    });
  } finally {
    fixture.cleanup();
  }
}

/**
 * Arm C — the native un-enforcement mutation — is native/Lima-only and is
 * NOT implemented by this advisory-arm task. This export is the seam: a
 * native driver calls it (or replaces it) against the SAME `BATTERY_CHANNELS`
 * without any reshaping here. It throws rather than silently succeeding or
 * being skipped, so an absent native leg is never mistaken for a passing one.
 */
export function runNativeArmC(channel: BatteryChannel): never {
  throw new Error(
    `W5 arm C (the un-enforcement mutation) for channel ${channel.id} is native/Lima-only and is not implemented by the advisory-arm task; see plans/phase0-wall-contract.rn §2 ^battery, §4 row W5.`,
  );
}
