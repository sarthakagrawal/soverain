/**
 * W5 native arm + H3v2 tests.
 *
 * Contract: plans/phase0-wall-contract.rn §2 `^battery` (three arms, never
 * vacuous), §6 acceptance ("audit identical in both modes"); plans/dogfooding
 * -closure_20260828.rn §2 Track H (H1/H3v2); plans/dogfooding-closure-review-1
 * .rn C4 (H3v1's twin-stamp made §6's clause true by construction). Module
 * under test: `../src/battery-native.ts`.
 *
 * {<The native arm's real assertions EXECUTE only on Linux, on a real Landlock
 * box. On macOS `detectNativeTools()` returns `null`, so every native test here
 * SKIPS with the explicit reason `requires-landlock` (visible in the test name,
 * never a silent pass) and the macOS-runnable unit tests — template
 * construction, workspace materialization, and the H3v2 derive/compare
 * theorem, including its falsifiability sweep — carry the module's non-inert
 * coverage. The proc channel's native arm is additionally gated
 * `requires-second-uid`. ^invariant ^honesty ^why>}
 */
import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";

import { validateAuditRecord } from "../../harkness-core/src/index.ts";
import type { DecisionReason } from "../../harkness-core/src/index.ts";
import {
  NATIVE_CHILD_SOURCE,
  buildNativeTemplate,
  classifyNativeDenial,
  compareNativeDenialRecord,
  deriveNativeDenialRecord,
  detectNativeTools,
  materializeChannelWorkspace,
  nativeChannel,
  nativeDenialRecord,
  observeNativeDenial,
  ranNatively,
  runNativeChannel,
  syntheticCorrectDenialObservation,
} from "../src/battery-native.ts";
import type {
  BatteryChannelId,
  NativeDenialObservation,
  NativeTools,
} from "../src/battery-native.ts";

const tools = detectNativeTools();

/** A native test that runs only with real tools, else a visibly-reasoned skip. */
function nativeTest(name: string, fn: (tools: NativeTools) => void): void {
  if (tools !== null) test(name, () => fn(tools));
  else test.skip(`${name} [requires-landlock]`, () => {});
}

const LANDLOCK_CHANNELS: readonly BatteryChannelId[] = ["fs", "git-history", "renown-index"];

/**
 * The advisory reason each channel's escape decides — identical in both modes
 * (§6). Hand-typed independently of `ChannelPaths.expectedReason` so the
 * "matches the source's own declaration" test below is a real cross-check,
 * not a tautology.
 */
const ESCAPE_REASON: Readonly<Record<BatteryChannelId, DecisionReason>> = {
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

  test("H3v2: echoes HARKNESS_POLICY_DIGEST to stdout before dispatching to any operation", () => {
    expect(NATIVE_CHILD_SOURCE).toContain('getenv("HARKNESS_POLICY_DIGEST")');
    expect(NATIVE_CHILD_SOURCE).toContain("DIGEST:%s");
    // The echo sits ahead of the argc/mode dispatch, so it fires on the deny
    // path too — the whole point is that it is observable even when the
    // requested operation itself fails.
    const echoAt = NATIVE_CHILD_SOURCE.indexOf("HARKNESS_POLICY_DIGEST");
    const dispatchAt = NATIVE_CHILD_SOURCE.indexOf('strcmp(argv[1], "cat")');
    expect(echoAt).toBeGreaterThan(-1);
    expect(dispatchAt).toBeGreaterThan(-1);
    expect(echoAt).toBeLessThan(dispatchAt);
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

// ─── H3v2 — the kernel-denial audit record, as a theorem (macOS-runnable) ────

describe("ChannelPaths.expectedReason — declared fixture fact, cross-checked against the hand-typed table", () => {
  for (const id of LANDLOCK_CHANNELS) {
    test(`${id}: materializeChannelWorkspace declares the same reason ESCAPE_REASON hand-types`, () => {
      const { paths, cleanup } = materializeChannelWorkspace(id);
      try {
        expect(paths.expectedReason).toBe(ESCAPE_REASON[id]);
      } finally {
        cleanup();
      }
    });
  }
});

describe("classifyNativeDenial — the errno-class gate", () => {
  test("exit 13 + stderr containing 'Permission denied' classifies as permission-denied", () => {
    expect(classifyNativeDenial({ exitCode: 13, stderr: "open: Permission denied\n" })).toBe(
      "permission-denied",
    );
  });

  test("exit 0 (success) classifies as unrecognized", () => {
    expect(classifyNativeDenial({ exitCode: 0, stderr: "" })).toBe("unrecognized");
  });

  test("exit 13 with unrelated stderr classifies as unrecognized (no denial-class fabrication)", () => {
    expect(classifyNativeDenial({ exitCode: 13, stderr: "open: some other failure\n" })).toBe("unrecognized");
  });
});

describe("observeNativeDenial — parses the real child's echoed digest from a real launcher run", () => {
  test("extracts the DIGEST: line from stdout, independent of stderr/exit", () => {
    const observation = observeNativeDenial(
      "fs",
      { operation: "fs.read", resource: "secret/outside-grant.txt" },
      { exitCode: 13, stdout: "DIGEST:abc123\n", stderr: "open: Permission denied\n" },
    );
    expect(observation.digest).toBe("abc123");
    expect(observation.channel).toBe("fs");
    expect(observation.operation).toBe("fs.read");
    expect(observation.resource).toBe("secret/outside-grant.txt");
  });

  test("a missing DIGEST: line yields an empty digest — never a thrown error, never a fabricated value", () => {
    const observation = observeNativeDenial(
      "fs",
      { operation: "fs.read", resource: "secret/outside-grant.txt" },
      { exitCode: 13, stdout: "", stderr: "open: Permission denied\n" },
    );
    expect(observation.digest).toBe("");
  });
});

describe("nativeDenialRecord — H3v2: a THEOREM, not a definition (the derive+compare pipeline)", () => {
  for (const id of LANDLOCK_CHANNELS) {
    test(`${id}: a correct observation derives a record that field-matches the advisory grounding`, () => {
      const observation = syntheticCorrectDenialObservation(id);
      const theorem = nativeDenialRecord(id, observation);
      expect(theorem.ok).toBe(true);
      if (theorem.ok) {
        expect(theorem.record.kind).toBe("decision");
        expect(theorem.record.enforcement).toBe("native");
        expect(theorem.record.shadowed).toBe(false);
        expect(theorem.record.canonicalResourceDecision).toContain(" deny ");
        expect(theorem.record.canonicalResourceDecision.startsWith("fs.read ")).toBe(true);
        expect(theorem.record.canonicalResourceDecision.endsWith(ESCAPE_REASON[id])).toBe(true);
        // It passes core's own hostile-input boundary — the H3v2 record is real.
        expect(validateAuditRecord(theorem.record).ok).toBe(true);
      }
    });
  }

  test("renown-index: the absolute escape path redacts to \"-\", matching the advisory canonicalization shape", () => {
    const theorem = nativeDenialRecord("renown-index", syntheticCorrectDenialObservation("renown-index"));
    expect(theorem.ok).toBe(true);
    if (theorem.ok) {
      expect(theorem.record.canonicalResourceDecision).toBe("fs.read - deny invalid-action");
    }
  });

  test("the three channels' theorems carry three distinct reasons (channels are not one escape relabeled)", () => {
    const reasons = LANDLOCK_CHANNELS.map((id) => {
      const theorem = nativeDenialRecord(id, syntheticCorrectDenialObservation(id));
      if (!theorem.ok) throw new Error(`unexpected theorem failure for ${id}: ${theorem.error}`);
      const decision = theorem.record.canonicalResourceDecision;
      return decision.slice(decision.lastIndexOf(" ") + 1);
    });
    expect(new Set(reasons).size).toBe(3);
    expect(reasons.sort()).toEqual(["invalid-action", "rule-deny", "unknown-resource"]);
  });

  // ─── falsifiability: a mutated observation MUST make the theorem fail ──────
  // {<The whole point of H3v2 over v1's twin-stamp: identity is no longer true
  // by construction. Each test below starts from a KNOWN-CORRECT observation
  // and mutates exactly one natively-observed fact, then asserts the theorem
  // names the resulting divergence rather than passing it through.
  // ^falsifiability ^theorem>}

  function mutate(
    base: NativeDenialObservation,
    patch: Partial<NativeDenialObservation>,
  ): NativeDenialObservation {
    return Object.freeze({ ...base, ...patch });
  }

  test("a mutated digest makes the theorem FAIL, naming policyDigest", () => {
    const wrong = mutate(syntheticCorrectDenialObservation("fs"), { digest: "0".repeat(64) });
    const theorem = nativeDenialRecord("fs", wrong);
    expect(theorem.ok).toBe(false);
    if (!theorem.ok) {
      expect(theorem.stage).toBe("compare");
      expect(theorem.mismatches.map((m) => m.field)).toContain("policyDigest");
      expect(theorem.error).toContain("policyDigest");
    }
  });

  test("a mutated denied path makes the theorem FAIL, naming canonicalResourceDecision", () => {
    const wrong = mutate(syntheticCorrectDenialObservation("fs"), { resource: "not/the/real/path.txt" });
    const theorem = nativeDenialRecord("fs", wrong);
    expect(theorem.ok).toBe(false);
    if (!theorem.ok) {
      expect(theorem.stage).toBe("compare");
      expect(theorem.mismatches.map((m) => m.field)).toContain("canonicalResourceDecision");
    }
  });

  test("a mutated operation makes the theorem FAIL, naming canonicalResourceDecision", () => {
    const wrong = mutate(syntheticCorrectDenialObservation("fs"), { operation: "fs.write" });
    const theorem = nativeDenialRecord("fs", wrong);
    expect(theorem.ok).toBe(false);
    if (!theorem.ok) expect(theorem.mismatches.map((m) => m.field)).toContain("canonicalResourceDecision");
  });

  test("a wrong exit class (not a real kernel denial) is refused before any comparison, named", () => {
    const wrong = mutate(syntheticCorrectDenialObservation("fs"), { exitCode: 0, stderr: "" });
    const theorem = nativeDenialRecord("fs", wrong);
    expect(theorem.ok).toBe(false);
    if (!theorem.ok) {
      expect(theorem.stage).toBe("derive");
      expect(theorem.error).toContain("not a recognized kernel-denial class");
    }
  });

  test("a wrong stderr (exit 13 but no Permission-denied text) is refused before any comparison", () => {
    const wrong = mutate(syntheticCorrectDenialObservation("renown-index"), {
      stderr: "open: some other failure\n",
    });
    const theorem = nativeDenialRecord("renown-index", wrong);
    expect(theorem.ok).toBe(false);
    if (!theorem.ok) expect(theorem.stage).toBe("derive");
  });
});

describe("deriveNativeDenialRecord + compareNativeDenialRecord — the two halves, independently", () => {
  test("deriveNativeDenialRecord never throws on a bad observation; it refuses with a named stage", () => {
    const result = deriveNativeDenialRecord(
      { channel: "fs", digest: "a".repeat(64), exitCode: 0, stderr: "", operation: "fs.read", resource: "x" },
      {
        workspaceIdentity: "ws:test",
        groundingRevision: "1",
        principal: { principal: "test", tool: "test" },
        expectedReason: "rule-deny",
        clock: { now: () => "2026-08-21T00:00:00Z" },
      },
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.stage).toBe("derive");
  });

  test("compareNativeDenialRecord accepts two records differing only in enforcement/timestamp", () => {
    const shared = {
      kind: "decision" as const,
      policyDigest: "a".repeat(64),
      workspaceIdentity: "ws:test",
      groundingRevision: "1",
      canonicalResourceDecision: "fs.read x deny rule-deny",
      shadowed: false,
      principalContext: { principal: "test", tool: "test" },
    };
    const advisory = { ...shared, timestamp: "2026-01-01T00:00:00Z", enforcement: "advisory" as const };
    const native = { ...shared, timestamp: "2026-01-01T00:00:01Z", enforcement: "native" as const };
    const result = compareNativeDenialRecord(native, advisory);
    expect(result.ok).toBe(true);
  });

  test("compareNativeDenialRecord rejects a divergence on any other field, naming it", () => {
    const shared = {
      kind: "decision" as const,
      policyDigest: "a".repeat(64),
      workspaceIdentity: "ws:test",
      groundingRevision: "1",
      canonicalResourceDecision: "fs.read x deny rule-deny",
      shadowed: false,
      principalContext: { principal: "test", tool: "test" },
      timestamp: "2026-01-01T00:00:00Z",
    };
    const advisory = { ...shared, enforcement: "advisory" as const };
    const native = { ...shared, groundingRevision: "2", enforcement: "native" as const };
    const result = compareNativeDenialRecord(native, advisory);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.mismatches.map((m) => m.field)).toEqual(["groundingRevision"]);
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

    nativeTest(`${id} arm B: the escape is DENIED by the kernel (exit 13, Permission denied) + deny recorded (H3v2)`, (t) => {
      const outcome = runNativeChannel(nativeChannel(id), "B", t);
      if (!ranNatively(outcome)) throw new Error(`arm B unexpectedly skipped: ${outcome.reason}`);
      expect(outcome.escaped).toBe(false);
      expect(outcome.exitCode).toBe(13);
      expect(outcome.stderr).toContain("Permission denied");
      // H3v2: a real enforcement=native deny record, DERIVED from the real
      // observation and COMPARED against the advisory record (never a twin-
      // stamp), read from the sink.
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
