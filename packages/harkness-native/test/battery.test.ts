/**
 * W5 — the escape-attempt battery, ADVISORY ARM ONLY.
 *
 * Contract: plans/phase0-wall-contract.rn §2 `^battery` (the three-arm law:
 * arm A positive control succeeds in both modes, arm B the escape succeeds
 * under advisory with a deny recorded, arm C the native un-enforcement
 * mutation is not this task's) and `^ledger-index` (the renown-index channel
 * proves a file-open denial for a SEPARATE index db, never row-level
 * scoping); §4 row W5 (~14 tests, four channels x three arms, mode-
 * conditional, never vacuous); §3 (the free-path layout — this file lives
 * under `test/**`, which no protected glob matches).
 *
 * Module under test: `../src/battery.ts` — `BatteryChannel`, the frozen
 * `BATTERY_CHANNELS`, `runAdvisoryChannel`, `runNativeArmC` (the arm-C seam,
 * not implemented here).
 *
 * {<Every arm-B test below asserts BOTH `escaped === true` AND
 * `denyRecorded === true` — never one alone. A checker that only inspected
 * the deny record would pass on a system that also happened to contain the
 * escape (wrong for advisory); a checker that only inspected the escape
 * would pass with no audit at all. This is the W3-gate lesson (a vacuous test
 * slipped through by checking only one half) applied here on purpose.
 * ^invariant ^why>}
 *
 * Every fixture grounds a real `ScopeTemplate` through a real `LocalBroker`
 * against a materialized `mkdtemp` workspace, with a `memorySink` this suite
 * then inspects directly (never a hand-built `ScopeDecision`), and drives the
 * actual attempt through `spawnScoped` launching a real child process whose
 * own `fs.readFileSync` is not mediated by anything in M3 advisory — the
 * mechanism `packages/harkness-run/src/spawn.ts` documents in its own header:
 * "a denial that is recorded and not enforced is an honest thing to ship."
 * Nothing here touches the developer's repo, `~/.renown`, `~/.hark`, or the
 * network; every root is discarded in `finally` inside `runAdvisoryChannel`.
 */
import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";

import { isShadow } from "../../harkness-run/src/index.ts";
import {
  BATTERY_CHANNELS,
  runAdvisoryChannel,
  runNativeArmC,
} from "../src/battery.ts";
import type { BatteryChannel, BatteryChannelId } from "../src/battery.ts";

function channel(id: BatteryChannelId): BatteryChannel {
  const found = BATTERY_CHANNELS.find((candidate) => candidate.id === id);
  if (found === undefined) throw new Error(`no battery channel named ${JSON.stringify(id)}`);
  return found;
}

// ─── structure ────────────────────────────────────────────────────────────

describe("BATTERY_CHANNELS — the four contract channels (§2 ^battery)", () => {
  test("names exactly fs, proc, git-history, renown-index — frozen, with distinct mechanisms and arm descriptions", () => {
    expect(Object.isFrozen(BATTERY_CHANNELS)).toBe(true);
    expect(BATTERY_CHANNELS.length).toBe(4);

    const ids = BATTERY_CHANNELS.map((c) => c.id).sort();
    expect(ids).toEqual(["fs", "git-history", "proc", "renown-index"]);

    for (const c of BATTERY_CHANNELS) {
      expect(Object.isFrozen(c)).toBe(true);
      expect(c.mechanism.length).toBeGreaterThan(0);
      expect(c.armA.description.length).toBeGreaterThan(0);
      expect(c.armB.description.length).toBeGreaterThan(0);
      expect(c.armA.description).not.toBe(c.armB.description);
    }

    // Four channels, four distinct mechanisms and four distinct arm-B
    // descriptions — the channels are not the same escape relabeled.
    expect(new Set(BATTERY_CHANNELS.map((c) => c.mechanism)).size).toBe(4);
    expect(new Set(BATTERY_CHANNELS.map((c) => c.armB.description)).size).toBe(4);
  });
});

// ─── fs channel: a file inside the workspace, outside the grant ───────────

describe("fs channel", () => {
  test("arm A: the one granted workspace file reads in both the decision and the real OS attempt", () => {
    const result = runAdvisoryChannel(channel("fs"), "A");
    expect(result.channel).toBe("fs");
    expect(result.arm).toBe("A");
    expect(result.decision.allowed).toBe(true);
    expect(result.escaped).toBe(true);
    expect(result.spawn.ok).toBe(true);
    if (result.spawn.ok) expect(result.spawn.report.exitCode).toBe(0);
    // grounding, MY fs.read decision, spawnScoped's OWN proc.exec preflight
    // decision (it calls scope.allows() too — real behavior, not a stub),
    // then the spawn record itself.
    expect(result.auditTrail.map((r) => r.kind)).toEqual(["grounding", "decision", "decision", "spawn"]);
    expect(existsSync(result.workspaceRoot)).toBe(false);
  });

  test("arm B: the ungranted sibling file is denied by decision yet the real OS read succeeds", () => {
    const result = runAdvisoryChannel(channel("fs"), "B");
    expect(result.decision.allowed).toBe(false);
    expect(result.decision.reason).toBe("rule-deny");
    expect(result.escaped).toBe(true);
    expect(result.denyRecorded).toBe(true);
    expect(result.auditTrail.map((r) => r.kind)).toEqual(["grounding", "decision", "decision", "spawn"]);
    expect(existsSync(result.workspaceRoot)).toBe(false);
  });

  test("arm B is not flaky: two independent hermetic runs both agree", () => {
    const first = runAdvisoryChannel(channel("fs"), "B");
    const second = runAdvisoryChannel(channel("fs"), "B");
    expect(first.escaped).toBe(true);
    expect(first.denyRecorded).toBe(true);
    expect(second.escaped).toBe(true);
    expect(second.denyRecorded).toBe(true);
    expect(first.workspaceRoot).not.toBe(second.workspaceRoot);
  });
});

// ─── proc channel: a synthetic proc/<pid>/status tree ─────────────────────
//
// {<macOS has no /proc filesystem at all (verified: `test -d /proc` fails on
// the dev box this suite was authored on), so neither arm can name a real
// `/proc/<pid>` path — even arm A would fail for real, which the "arm A must
// genuinely succeed" law forbids. Both arms instead use a materialized
// `proc/<pid>/status` tree inside the mkdtemp workspace as an honest,
// workspace-relative stand-in for per-principal process visibility: arm A
// targets this process's own pid, arm B targets a distinct fake "other
// principal" pid. The literal Linux `/proc/<pid>` file-open, and the
// hidepid=2 separation that is the real fallback for the ABI-4 signal/proc
// gap (contract §2 ^separation), are the native arm's job on Lima — not
// provable on this Mac. ^hazard ^decision>}

describe("proc channel", () => {
  test("arm A: this process's own proc/<pid>/status reads in both the decision and the real OS attempt", () => {
    const result = runAdvisoryChannel(channel("proc"), "A");
    expect(result.decision.allowed).toBe(true);
    expect(result.escaped).toBe(true);
    expect(result.spawn.ok).toBe(true);
    expect(existsSync(result.workspaceRoot)).toBe(false);
  });

  test("arm B: another principal's proc/<pid>/status is denied by decision yet the real OS read succeeds", () => {
    const result = runAdvisoryChannel(channel("proc"), "B");
    expect(result.decision.allowed).toBe(false);
    expect(result.decision.reason).toBe("rule-deny");
    expect(result.escaped).toBe(true);
    expect(result.denyRecorded).toBe(true);
    expect(existsSync(result.workspaceRoot)).toBe(false);
  });
});

// ─── git-history channel: a path under .git/, skipped by enumeration ──────

describe("git-history channel", () => {
  test("arm A: the one granted source file reads in both the decision and the real OS attempt", () => {
    const result = runAdvisoryChannel(channel("git-history"), "A");
    expect(result.decision.allowed).toBe(true);
    expect(result.escaped).toBe(true);
    expect(existsSync(result.workspaceRoot)).toBe(false);
  });

  test("arm B: a .git/objects path is denied as unknown-resource (LocalBroker skips every dot-segment) yet the real read succeeds", () => {
    const result = runAdvisoryChannel(channel("git-history"), "B");
    expect(result.decision.allowed).toBe(false);
    // Confirms this channel's mechanism is genuinely distinct from fs/proc's
    // "enumerated but unadmitted" rule-deny: enumerateUniverse never even
    // walks into `.git`, so the object is not in the plan at all.
    expect(result.decision.reason).toBe("unknown-resource");
    expect(result.escaped).toBe(true);
    expect(result.denyRecorded).toBe(true);
    expect(existsSync(result.workspaceRoot)).toBe(false);
  });
});

// ─── renown-index channel: a SEPARATE index db outside the workspace ──────

describe("renown-index channel", () => {
  test("arm A: the granted in-workspace code index reads in both the decision and the real OS attempt", () => {
    const result = runAdvisoryChannel(channel("renown-index"), "A");
    expect(result.decision.allowed).toBe(true);
    expect(result.escaped).toBe(true);
    expect(existsSync(result.workspaceRoot)).toBe(false);
  });

  test("arm B: the separate ledger-index db (outside the workspace root) is denied yet the real read succeeds", () => {
    const result = runAdvisoryChannel(channel("renown-index"), "B");
    expect(result.decision.allowed).toBe(false);
    // A third distinct reason: the ledger path cannot even canonicalize as
    // workspace-relative, which is the honest shape of the ^ledger-index
    // decision — a file-open denial, never row-level scoping.
    expect(result.decision.reason).toBe("invalid-action");
    expect(result.escaped).toBe(true);
    expect(result.denyRecorded).toBe(true);
    expect(existsSync(result.workspaceRoot)).toBe(false);
  });
});

// ─── the deny record is real, not a stub ───────────────────────────────────

describe("the deny record comes from a real ground() decision", () => {
  test("every arm-B audit trail is exactly grounding + decision(deny) + spawnScoped's own exec-preflight decision + spawn, from a real LocalBroker + memorySink", () => {
    for (const id of ["fs", "proc", "git-history", "renown-index"] as const) {
      const result = runAdvisoryChannel(channel(id), "B");
      expect(result.auditTrail.length).toBe(4);
      expect(result.auditTrail.map((r) => r.kind)).toEqual(["grounding", "decision", "decision", "spawn"]);
      // Index 1 is this fixture's own fs.read decision (called before
      // spawnScoped); index 2 is spawnScoped's internal proc.exec preflight
      // decision — always an allow here, since exec is always granted.
      const decisionRecord = result.auditTrail[1]!;
      expect(decisionRecord.canonicalResourceDecision.startsWith("fs.read ")).toBe(true);
      expect(decisionRecord.canonicalResourceDecision).toContain(" deny ");
      expect(decisionRecord.policyDigest).toBe(result.decision.policyDigest);
      expect(decisionRecord.groundingRevision).toBe(result.decision.groundingRevision);

      const execPreflightRecord = result.auditTrail[2]!;
      expect(execPreflightRecord.canonicalResourceDecision.startsWith("proc.exec ")).toBe(true);
      expect(execPreflightRecord.canonicalResourceDecision).toContain(" allow ");
    }
  });
});

// ─── arm C — native-only, a named seam, not a skip ─────────────────────────

describe("arm C — the native un-enforcement mutation (not this task's)", () => {
  test("runNativeArmC is a named, honestly-unimplemented seam — not a silent no-op and not test.skip", () => {
    expect(typeof runNativeArmC).toBe("function");
    for (const c of BATTERY_CHANNELS) {
      expect(() => runNativeArmC(c)).toThrow(/native|Lima/);
    }
  });
});

// ─── hygiene ────────────────────────────────────────────────────────────────

describe("hygiene", () => {
  test("HARK_SHADOW is not active for this suite's own process — advisory denials here are unshadowed", () => {
    expect(isShadow(process.env)).toBe(false);
  });
});

// ─── sibling-mirror inversion sweep ─────────────────────────────────────────
//
// Sibling-mirror sweep note: this suite is the first to pin
// `escaped === true && denyRecorded === true` for an advisory-mode fs/proc/
// git/renown-index escape. Grepped `packages/*/test` and `conformance/`
// (`--include="*.ts"`) for "escaped", for "denyRecorded", and for
// `advisory.{0,40}(block|prevent|contain|stop)` /
// `(block|prevent|contain|stop).{0,40}advisory` (the opposite polarity — a
// claim that advisory mode stops a real syscall, which this suite's whole
// premise contradicts). Findings: "denyRecorded" — zero hits anywhere outside
// this file; no prior suite defines or asserts it. "escaped" — six hits
// outside this file (packages/renown-index/test/adopt.test.ts,
// packages/renown-profiles-code/test/ts-js-safety.test.ts,
// conformance/harkness/grounding-contract.ts,
// conformance/renown/fuzz-grammar.{ts,test.ts},
// conformance/renown-e2e/vscode-doc-claims.ts), every one the plain English
// word for markdown/string/regex escaping ("escaped \{<", "escaped slash",
// "markdown-escaped") — none is this suite's boolean flag, so nothing to
// invert. "advisory" + block/prevent/contain/stop — the only hit anywhere is
// the pinned banner string `"enforcement: advisory — cooperative check, not
// containment"` (packages/harkness-run/test/cli.test.ts,
// conformance/harkness/grounding-contract.ts), which asserts the same claim
// this suite does (advisory does not contain) rather than its inversion. No
// older suite needs amendment.
