/**
 * conformance/harkness/native-execution.ts — the frozen canonical statement of
 * native harkness execution: what "the wall works" MEANS, stated once, on the
 * protected surface.
 *
 * {<This file is the R1 boundary of the consumer-led governance demand's
 * `harknessPaths` (fleet/nativeization/consumer-led-governance-demand.rn),
 * landed only by ADR-0022 exact-byte ceremony. It is THIN by design: every
 * mechanism lives in the FREE modules `packages/harkness-native/src/battery.ts`
 * (advisory arms), `battery-native.ts` (native arms + the H3v2 kernel-denial
 * theorem), and `parity.ts` (the two conformance-parity legs). This module
 * states WHAT must hold and delegates HOW — changing what "provable
 * separation" means is a ceremony; improving how it is proven is not.
 * ^decision ^boundary ^thin>}
 *
 * {<Because the mechanism modules are free and this statement is frozen, the
 * statement must not merely CALL them — it must pin the shape of what they
 * return, or a later free-path edit could hollow the proof while this file
 * stays green. Hence the channel-set equality check, the row-cardinality
 * floors, and the arm-C requirement below: each exists because a mutation of
 * a free module was shown to pass without it. ^constraint ^anti-vacuity
 * ^why>}
 *
 * {<Scope, stated so this file is not read as the whole of the contract's §6:
 * it freezes the BATTERY and PARITY halves of acceptance plus the H3v2 record
 * theorem. §6's remaining clauses — deployment under the `sol` service user,
 * and the first scope set's POSITIVE grants (tide-sprint-may-read,
 * spine-may-write, a Phase-1 activation parameter) — are the §5 step-7
 * acceptance receipt's to bind, not this module's. ^constraint ^scope>}
 *
 * {<Honesty law, carried from the contract: on a host without a Landlock
 * launcher every native check SKIPS with the explicit reason
 * `requires-landlock`, and the proc channel's Landlock-shaped arms always
 * report `requires-second-uid` rather than fabricating a Landlock test for
 * what is really a uid+hidepid mechanism. A skip is a named fact, never a
 * vacuous green. ^constraint ^honesty>}
 */

import { BATTERY_CHANNELS, runAdvisoryChannel } from "../../packages/harkness-native/src/battery.ts";
import type { BatteryChannel, BatteryChannelId } from "../../packages/harkness-native/src/battery.ts";
import {
  detectNativeTools,
  nativeChannel,
  ranNatively,
  runNativeChannel,
} from "../../packages/harkness-native/src/battery-native.ts";
import type { NativeTools } from "../../packages/harkness-native/src/battery-native.ts";
import { validateAuditRecord } from "../../packages/harkness-core/src/index.ts";
import { digestParityLeg1, outcomeParityLeg2 } from "../../packages/harkness-native/src/parity.ts";

/**
 * {<The frozen definition every wall claim must trace to. It states the
 * channel split rather than averaging over it: three channels are denied by
 * Landlock itself and carry the three-arm non-vacuity law; the proc channel is
 * denied by per-user separation plus `hidepid=2` and is witnessed by the box
 * runbook's visible/invisible contrast (§5 step 5), never by a Landlock arm C
 * it does not have. An earlier draft of this sentence claimed all four
 * channels were kernel-denied with arm-C mutations — false under this file's
 * own constants, and the kind of overclaim that becomes permanent once
 * frozen. ^decision ^acceptance ^honesty>}
 */
export const NATIVE_EXECUTION_STATEMENT =
  "Provable separation on the target host means: the three Landlock channels' escape battery passes as " +
  "kernel-denied and is non-vacuous by both its advisory arm and its arm-C un-enforcement mutation; the proc " +
  "channel is separated by per-user separation plus hidepid=2, receipted by the box runbook rather than by a " +
  "Landlock arm; advisory and native conformance verdicts are identical at digest and boolean-outcome grain " +
  "over a non-empty fixture set; and every kernel-denial audit record is derived from natively-observed facts " +
  "and field-compared to the independently-grounded advisory record.";

/** {<The three channels Landlock itself enforces; frozen here so a fourth
 * channel (or a silently dropped one) is a ceremony, not a drift.
 * ^constraint ^channels>} */
export const LANDLOCK_CHANNEL_IDS: readonly BatteryChannelId[] = Object.freeze([
  "fs",
  "git-history",
  "renown-index",
]);

/** {<The channel whose mechanism is per-user separation + hidepid=2, NEVER
 * Landlock — its native arms must self-report `requires-second-uid` rather
 * than fake a path_beneath test. ^constraint ^separation>} */
export const SEPARATION_CHANNEL_ID: BatteryChannelId = "proc";

/** The complete frozen battery: what the advisory law must cover, exactly. */
export const ALL_CHANNEL_IDS: readonly BatteryChannelId[] = Object.freeze([
  ...LANDLOCK_CHANNEL_IDS,
  SEPARATION_CHANNEL_ID,
]);

/** Re-export of the tool detection so the runner and this statement share one gate. */
export { detectNativeTools };
export type { NativeTools };

function channel(id: BatteryChannelId): BatteryChannel {
  return nativeChannel(id);
}

/**
 * {<The channel-set pin. The free `BATTERY_CHANNELS` array is what every arm
 * actually iterates, so the frozen ids mean nothing unless they are compared
 * to it: deleting `proc` from the free array was demonstrated to leave the
 * whole assembled suite green on a tools-null host, with a test named "all
 * four channels" passing over three. This check is the always-on guard that
 * makes that mutation loud on EVERY host. ^decision ^anti-vacuity ^evidence>}
 */
export function checkChannelSet(): string | null {
  const actual = [...BATTERY_CHANNELS.map((c) => c.id)].sort();
  const expected = [...ALL_CHANNEL_IDS].sort();
  if (new Set(actual).size !== actual.length) {
    return `BATTERY_CHANNELS contains duplicate ids: ${actual.join(", ")}`;
  }
  if (actual.length !== expected.length || actual.some((id, i) => id !== expected[i])) {
    return `BATTERY_CHANNELS is ${actual.join(", ")}; the frozen battery is ${expected.join(", ")}`;
  }
  return null;
}

/**
 * {<Advisory law (all four frozen channels, every host): arm A is
 * advisory-allowed and the child's real attempt succeeds; arm B ESCAPES
 * (advisory does not contain) while a real deny decision is recorded — the
 * honest advisory failure that proves the native denial is not a broken child.
 * It iterates the FROZEN id set, not the free array, so a dropped channel
 * raises here instead of shrinking the law silently.
 * ^decision ^battery ^advisory>}
 * Returns null when the law holds; else one counterexample string.
 */
export function checkAdvisoryBattery(): string | null {
  const setError = checkChannelSet();
  if (setError !== null) return setError;
  for (const id of ALL_CHANNEL_IDS) {
    const c = channel(id);
    const armA = runAdvisoryChannel(c, "A");
    if (!armA.decision.allowed) {
      return `channel ${id} arm A (advisory): the positive control was DENIED (${armA.decision.reason}) — the fixture no longer grants its own in-scope target`;
    }
    if (!armA.escaped || armA.denyRecorded) {
      return `channel ${id} arm A (advisory): expected in-scope success without a deny; got escaped=${String(
        armA.escaped,
      )} denyRecorded=${String(armA.denyRecorded)}`;
    }
    const armB = runAdvisoryChannel(c, "B");
    if (armB.decision.allowed) {
      return `channel ${id} arm B (advisory): the escape action was ALLOWED by the policy — the fixture's escape target is inside the grant`;
    }
    if (!armB.escaped || !armB.denyRecorded) {
      return `channel ${id} arm B (advisory): expected escape-with-recorded-deny; got escaped=${String(
        armB.escaped,
      )} denyRecorded=${String(armB.denyRecorded)}`;
    }
  }
  return null;
}

/**
 * {<Native law (the three Landlock channels, real tools only): arm A succeeds
 * (exit 0 — the cage does not break the job), arm B is kernel-denied (exit 13,
 * Permission denied) with an H3v2 audit record whose enforcement is "native"
 * and which validates as a real AuditRecord, and arm C (HARK_SHADOW=1) reopens
 * the escape — the permanently wired non-vacuity mutation. No constant stub
 * satisfies A and B jointly: A needs escaped∧¬deny, B needs ¬escaped∧deny.
 * ^decision ^battery ^native ^theorem>}
 */
export function checkNativeBattery(tools: NativeTools): string | null {
  const setError = checkChannelSet();
  if (setError !== null) return setError;
  for (const id of LANDLOCK_CHANNEL_IDS) {
    const armA = runNativeChannel(channel(id), "A", tools);
    if (!ranNatively(armA)) return `channel ${id} arm A skipped unexpectedly: ${armA.reason}`;
    if (!armA.escaped || armA.exitCode !== 0) {
      return `channel ${id} arm A (native): expected exit 0 success; got exit ${String(armA.exitCode)}`;
    }
    const armB = runNativeChannel(channel(id), "B", tools);
    if (!ranNatively(armB)) return `channel ${id} arm B skipped unexpectedly: ${armB.reason}`;
    if (armB.escaped || armB.exitCode !== 13 || !armB.stderr.includes("Permission denied")) {
      return `channel ${id} arm B (native): expected kernel denial exit 13; got escaped=${String(
        armB.escaped,
      )} exit ${String(armB.exitCode)}`;
    }
    if (!armB.denyRecorded || armB.denialRecord === null) {
      return `channel ${id} arm B (native): kernel denial produced no H3v2 audit record`;
    }
    if (armB.denialRecord.enforcement !== "native" || !validateAuditRecord(armB.denialRecord).ok) {
      return `channel ${id} arm B (native): H3v2 record is not a valid enforcement=native AuditRecord`;
    }
    const armC = runNativeChannel(channel(id), "C", tools);
    if (!ranNatively(armC)) return `channel ${id} arm C skipped unexpectedly: ${armC.reason}`;
    if (!armC.escaped || armC.exitCode !== 0) {
      return `channel ${id} arm C (shadow): expected the escape to reopen (exit 0); got exit ${String(
        armC.exitCode,
      )} — the native green may be vacuous`;
    }
  }
  return null;
}

/**
 * {<Proc honesty (every host, tools or none): EVERY Landlock-shaped arm of the
 * proc channel — A, B and C alike — reports the explicit `requires-second-uid`
 * skip. Arm B alone is not enough: an A or C routed through the launcher would
 * be just as fabricated. The real mechanism is uid separation + hidepid=2,
 * proven by the box runbook, and this statement refuses a stand-in.
 * ^constraint ^separation ^honesty>}
 */
export function checkProcHonesty(tools: NativeTools): string | null {
  for (const arm of ["A", "B", "C"] as const) {
    const outcome = runNativeChannel(channel(SEPARATION_CHANNEL_ID), arm, tools);
    if (ranNatively(outcome)) {
      return `proc arm ${arm} ran as a Landlock test; its mechanism is per-user separation and it must skip requires-second-uid`;
    }
    if (outcome.reason !== "requires-second-uid") {
      return `proc arm ${arm} skip reason was ${JSON.stringify(outcome.reason)}, not "requires-second-uid"`;
    }
  }
  return null;
}

/**
 * {<Parity leg 1 — digest parity: harkd's independent re-decode + plan compile
 * yields the same planDigest as the TS compiler for every representable
 * template; with no tools the report must carry the honest requires-landlock
 * skip and a null comparison, never a fabricated green. The row floor is
 * load-bearing: `parity` is an `every()` over the row set, so it is vacuously
 * true over zero rows, and emptying the free module's template list was
 * demonstrated to pass without this floor. A minimum, never an exact count —
 * fixture growth must not break a frozen file. ^decision ^parity
 * ^anti-vacuity>}
 * {<Narrowing, stated rather than implied: the contract's §2 `^parity` names
 * policyDigest AND planDigest; harkd's emitted spec carries plan/spec digests
 * only, so planDigest is what is compared here. policyDigest equality is
 * proven cargo-side in W4's hostile re-decode, which refuses a mismatched
 * claimed digest — a different proof, in a different place, not this one.
 * ^constraint ^honesty ^scope>}
 */
export function checkDigestParity(tools: NativeTools | null): string | null {
  const report = digestParityLeg1(tools);
  if (!report.tsComputed) return "leg 1: the TS digest half did not run — nothing was proven";
  if (report.rows.length < 1) return "leg 1: zero templates were compared — an empty parity proves nothing";
  if (tools === null) {
    if (report.skip !== "requires-landlock" || report.parity !== null) {
      return `leg 1 without tools must skip requires-landlock with a null comparison; got skip=${String(
        report.skip,
      )} parity=${String(report.parity)}`;
    }
    return null;
  }
  if (!report.harkdCompared || report.parity !== true) {
    return `leg 1 digest parity failed: ${report.counterexample ?? "(no counterexample recorded)"}`;
  }
  if (!report.rows.some((row) => row.planParity === true)) {
    return "leg 1: harkd was reported as compared, but no row carries a real planDigest comparison";
  }
  return null;
}

/**
 * {<Parity leg 2 — outcome parity: for every OS-comparable decision-table row,
 * the advisory `decision.allowed` equals the native enforced outcome at the
 * boolean grain — never at "EACCES == reason string", which would pass
 * vacuously. Same honest-skip law without tools, and the same row floor on
 * BOTH paths: the tools-null path is the one every macOS and CI run takes, so
 * leaving it uncounted is exactly where an emptied fixture would hide.
 * ^decision ^parity ^anti-vacuity>}
 */
export function checkOutcomeParity(tools: NativeTools | null): string | null {
  const report = outcomeParityLeg2(tools);
  if (!report.advisoryOk) {
    return `leg 2 advisory pass failed: ${report.advisoryCounterexample ?? "(no counterexample recorded)"}`;
  }
  if (report.rows.length < 1) return "leg 2: the decision table was empty — an empty parity proves nothing";
  if (tools === null) {
    if (report.skip !== "requires-landlock" || report.parity !== null) {
      return `leg 2 without tools must skip requires-landlock with a null comparison; got skip=${String(
        report.skip,
      )} parity=${String(report.parity)}`;
    }
    return null;
  }
  if (!report.nativeCompared || report.parity !== true || report.rowsCompared < 1) {
    return `leg 2 outcome parity failed (rowsCompared=${String(report.rowsCompared)}): ${
      report.parityCounterexample ?? "(no counterexample recorded)"
    }`;
  }
  return null;
}
