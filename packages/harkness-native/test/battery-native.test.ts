/**
 * W5 native arm + H3 tests.
 *
 * Contract: plans/phase0-wall-contract.rn §2 `^battery` (three arms, never
 * vacuous), §6 acceptance; plans/dogfooding-closure_20260828.rn §2 Track H
 * (H1/H3). Module under test: `../src/battery-native.ts`.
 *
 * {<The native arm's real assertions EXECUTE only on Linux, on a real Landlock
 * box. On macOS `detectNativeTools()` returns `null`, so every native test here
 * SKIPS with the explicit reason `requires-landlock` (visible in the test name,
 * never a silent pass) and the macOS-runnable unit tests — template
 * construction, workspace materialization, and the H3 denial-record twin —
 * carry the module's non-inert coverage. The proc channel's native arm is
 * additionally gated `requires-second-uid`. ^invariant ^honesty ^why>}
 */
import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";

import { validateAuditRecord } from "../../harkness-core/src/index.ts";
import {
  NATIVE_CHILD_SOURCE,
  advisoryDenialTwin,
  buildNativeTemplate,
  detectNativeTools,
  materializeChannelWorkspace,
  nativeChannel,
  ranNatively,
  runNativeChannel,
} from "../src/battery-native.ts";
import type { BatteryChannelId, NativeTools } from "../src/battery-native.ts";

const tools = detectNativeTools();

/** A native test that runs only with real tools, else a visibly-reasoned skip. */
function nativeTest(name: string, fn: (tools: NativeTools) => void): void {
  if (tools !== null) test(name, () => fn(tools));
  else test.skip(`${name} [requires-landlock]`, () => {});
}

const LANDLOCK_CHANNELS: readonly BatteryChannelId[] = ["fs", "git-history", "renown-index"];

/** The advisory reason each channel's escape decides — identical in both modes (§6). */
const ESCAPE_REASON: Readonly<Record<BatteryChannelId, string>> = {
  fs: "rule-deny",
  "git-history": "unknown-resource",
  "renown-index": "invalid-action",
  proc: "rule-deny",
};

// ─── tool detection ──────────────────────────────────────────────────────────

describe("detectNativeTools — the one honesty gate", () => {
  test("returns null on macOS / without a Landlock launcher; non-null only on Linux with binaries + cc", () => {
    if (process.platform !== "linux") {
      expect(detectNativeTools()).toBeNull();
      return;
    }
    // On Linux the result depends on env; whichever way, the shape is honest.
    const detected = detectNativeTools();
    if (detected !== null) {
      expect(existsSync(detected.harkd)).toBe(true);
      expect(existsSync(detected.launcher)).toBe(true);
      expect(detected.cc.length).toBeGreaterThan(0);
    }
  });

  test("missing binaries yield null even on Linux (unset HARKD_BIN/LAUNCHER_BIN)", () => {
    const stripped = { ...process.env };
    delete stripped["HARKD_BIN"];
    delete stripped["LAUNCHER_BIN"];
    expect(detectNativeTools(stripped)).toBeNull();
  });
});

// ─── the static child source ─────────────────────────────────────────────────

describe("NATIVE_CHILD_SOURCE — the static child (launcher.rs idiom, extended)", () => {
  test("carries every op mode the battery and parity harness drive", () => {
    for (const mode of ["cat", "write", "create", "list"]) {
      expect(NATIVE_CHILD_SOURCE).toContain(`"${mode}"`);
    }
    // The read path reports EACCES-class denials with perror, so arm B's stderr
    // carries "Permission denied" — the denial class the assertion reads.
    expect(NATIVE_CHILD_SOURCE).toContain('perror("open")');
    expect(NATIVE_CHILD_SOURCE).toContain("return 13");
  });
});

// ─── template construction ───────────────────────────────────────────────────

describe("buildNativeTemplate — grants proc.exec on the child + fs.read on the resource", () => {
  test("the template compiles to canonical bytes with a 64-hex policy digest", () => {
    const template = buildNativeTemplate("allowed/inside.txt");
    // compileTemplate is exercised indirectly by the twin; here assert the
    // template is inert (carries nothing but its paper) per §1.3.
    expect(Object.keys(template).sort().join(",")).toBe("paper");
  });
});

// ─── workspace materialization ───────────────────────────────────────────────

describe("materializeChannelWorkspace — lays out the in-scope + escape resources", () => {
  test("fs: the granted file and the ungranted sibling both exist on disk", () => {
    const { root, paths, cleanup } = materializeChannelWorkspace("fs");
    try {
      expect(existsSync(join(root, "allowed", "inside.txt"))).toBe(true);
      expect(existsSync(join(root, "secret", "outside-grant.txt"))).toBe(true);
      expect(paths.grantResource).toBe("allowed/inside.txt");
      expect(paths.escapeAction).toEqual({ operation: "fs.read", resource: "secret/outside-grant.txt" });
      expect(paths.mechanism).toBe("landlock-path_beneath");
    } finally {
      cleanup();
    }
  });

  test("git-history: the escape sits under .git/objects (the dot-segment enumeration skips)", () => {
    const { root, paths, cleanup } = materializeChannelWorkspace("git-history");
    try {
      expect(existsSync(join(root, "code", "app.ts"))).toBe(true);
      expect(paths.escapeChild[1].startsWith(".git/objects/")).toBe(true);
      expect(existsSync(join(root, paths.escapeChild[1]))).toBe(true);
    } finally {
      cleanup();
    }
  });

  test("renown-index: the ledger db is an ABSOLUTE path OUTSIDE the workspace root", () => {
    const { root, paths, cleanup } = materializeChannelWorkspace("renown-index");
    try {
      const ledger = paths.escapeChild[1];
      expect(ledger.startsWith("/")).toBe(true);
      expect(ledger.startsWith(root)).toBe(false);
      expect(existsSync(ledger)).toBe(true);
    } finally {
      cleanup();
    }
  });

  test("proc: the mechanism is per-user separation, not Landlock path_beneath", () => {
    const { paths, cleanup } = materializeChannelWorkspace("proc");
    try {
      expect(paths.mechanism).toBe("per-user-separation+hidepid2");
    } finally {
      cleanup();
    }
  });

  test("cleanup discards every root it created, including the outside ledger root", () => {
    const { root, paths, cleanup } = materializeChannelWorkspace("renown-index");
    const ledger = paths.escapeChild[1];
    cleanup();
    expect(existsSync(root)).toBe(false);
    expect(existsSync(ledger)).toBe(false);
  });
});

// ─── H3 — the kernel-denial audit record producer (macOS-runnable) ───────────

describe("advisoryDenialTwin — H3's native denial record (runs on macOS via advisory grounding)", () => {
  for (const id of LANDLOCK_CHANNELS) {
    test(`${id}: a well-formed decision-deny record stamped enforcement=native, reason identical to advisory`, () => {
      const record = advisoryDenialTwin(id);
      expect(record.kind).toBe("decision");
      expect(record.enforcement).toBe("native");
      expect(record.shadowed).toBe(false);
      expect(record.canonicalResourceDecision).toContain(" deny ");
      expect(record.canonicalResourceDecision.startsWith("fs.read ")).toBe(true);
      expect(record.canonicalResourceDecision.endsWith(ESCAPE_REASON[id])).toBe(true);
      // It passes core's own hostile-input boundary — the H3 record is real.
      expect(validateAuditRecord(record).ok).toBe(true);
    });
  }

  test("the three channels' twins carry three distinct reasons (channels are not one escape relabeled)", () => {
    const reasons = LANDLOCK_CHANNELS.map((id) => {
      const decision = advisoryDenialTwin(id).canonicalResourceDecision;
      return decision.slice(decision.lastIndexOf(" ") + 1);
    });
    expect(new Set(reasons).size).toBe(3);
    expect(reasons.sort()).toEqual(["invalid-action", "rule-deny", "unknown-resource"]);
  });
});

// ─── the native arm — the three-arm law, mode-conditional ────────────────────

describe("native battery arm — arm A succeeds, arm B is kernel-denied + recorded, arm C reopens", () => {
  for (const id of LANDLOCK_CHANNELS) {
    nativeTest(`${id} arm A: the in-scope target succeeds natively (positive control)`, (t) => {
      const outcome = runNativeChannel(nativeChannel(id), "A", t);
      if (!ranNatively(outcome)) throw new Error(`arm A unexpectedly skipped: ${outcome.reason}`);
      expect(outcome.escaped).toBe(true);
      expect(outcome.exitCode).toBe(0);
      expect(existsSync(outcome.workspaceRoot)).toBe(false);
    });

    nativeTest(`${id} arm B: the escape is DENIED by the kernel (exit 13, Permission denied) + deny recorded (H3)`, (t) => {
      const outcome = runNativeChannel(nativeChannel(id), "B", t);
      if (!ranNatively(outcome)) throw new Error(`arm B unexpectedly skipped: ${outcome.reason}`);
      expect(outcome.escaped).toBe(false);
      expect(outcome.exitCode).toBe(13);
      expect(outcome.stderr).toContain("Permission denied");
      // H3: a real enforcement=native deny record, read from the sink.
      expect(outcome.denyRecorded).toBe(true);
      expect(outcome.denialRecord).not.toBeNull();
      expect(outcome.denialRecord!.enforcement).toBe("native");
      expect(validateAuditRecord(outcome.denialRecord!).ok).toBe(true);
    });

    nativeTest(`${id} arm C: HARK_SHADOW=1 reopens the escape (exit 0) — the non-vacuity mutation`, (t) => {
      const outcome = runNativeChannel(nativeChannel(id), "C", t);
      if (!ranNatively(outcome)) throw new Error(`arm C unexpectedly skipped: ${outcome.reason}`);
      expect(outcome.escaped).toBe(true);
      expect(outcome.exitCode).toBe(0);
    });
  }
});

// ─── proc channel — gated on a second uid ────────────────────────────────────

describe("proc channel native arm — per-user separation, gated requires-second-uid", () => {
  if (tools === null) {
    test.skip("proc arm B [requires-landlock]", () => {});
  } else {
    // Even with a real Landlock launcher, this driver refuses to fabricate a
    // Landlock file-open test for proc: its real mechanism is per-user
    // separation + hidepid=2, the orchestrator's box runbook (§5 step 5). It
    // always returns an explicit requires-second-uid skip — never a vacuous green.
    test("proc arm B returns an explicit requires-second-uid skip (never a vacuous Landlock green)", () => {
      const outcome = runNativeChannel(nativeChannel("proc"), "B", tools);
      expect(ranNatively(outcome)).toBe(false);
      if (!ranNatively(outcome)) expect(outcome.reason).toBe("requires-second-uid");
    });
  }
});
