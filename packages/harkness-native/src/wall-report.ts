/**
 * The dogfooding-closure "wall" report emitter.
 *
 * Contract: plans/dogfooding-closure_20260828.rn §2 Track H (H2 deliverable —
 * "Emit `fleet/reports/dogfood/wall.json`") and plans/phase0-wall-contract.rn §6
 * (the acceptance the report projects: waves green, battery per channel, parity
 * legs). Track E's ELI5 dashboard consumes this JSON.
 *
 * {<`writeWallReport()` runs WHATEVER arms are available and records the rest as
 * honest skips: on macOS `detectNativeTools()` returns `null`, so the battery's
 * native arms and the parity legs' native halves are absent and each appears in
 * `skips` with its explicit reason — never a fabricated green. On the Linux box
 * the orchestrator sets `HARKD_BIN`/`LAUNCHER_BIN` and the native arms actually
 * run, flipping the same fields to real booleans. The report is the same shape
 * either way; only the truth in it changes. ^decision ^honesty ^contract>}
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { BATTERY_CHANNELS } from "./battery.ts";
import {
  detectNativeTools,
  nativeChannel,
  nativeDenialRecord,
  ranNatively,
  runNativeChannel,
  syntheticCorrectDenialObservation,
} from "./battery-native.ts";
import type { NativeArm, NativeMechanism, NativeSkipReason, NativeTools } from "./battery-native.ts";
import { digestParityLeg1, outcomeParityLeg2 } from "./parity.ts";

const REPORT_URL = new URL("../../../fleet/reports/dogfood/wall.json", import.meta.url);

interface ChannelReport {
  readonly channel: string;
  readonly mechanism: NativeMechanism;
  readonly armA: boolean | null;
  readonly armB: boolean | null;
  readonly armC: boolean | null;
  /** For arm B: was an `enforcement: "native"` deny record produced (H3v2)? */
  readonly denyRecorded: boolean | null;
}

interface SkipReport {
  readonly what: string;
  readonly reason: NativeSkipReason;
}

export interface WallReport {
  readonly generatedAt: string;
  readonly schemaVersion: "dogfood/wall@1";
  readonly wavesGreen: readonly string[];
  readonly nativeToolsDetected: boolean;
  readonly battery: { readonly perChannel: readonly ChannelReport[] };
  readonly parity: {
    readonly leg1DigestParity: boolean | null;
    readonly leg2OutcomeParity: boolean | null;
    readonly rowsCompared: number;
  };
  readonly skips: readonly SkipReport[];
  readonly remaining: readonly string[];
}

function runChannelArms(
  channelId: string,
  tools: NativeTools | null,
  skips: SkipReport[],
): ChannelReport {
  const channel = nativeChannel(channelId as (typeof BATTERY_CHANNELS)[number]["id"]);

  if (tools === null) {
    skips.push({ what: `battery/${channelId} native arms A/B/C`, reason: "requires-landlock" });
    return {
      channel: channelId,
      mechanism: channelId === "proc" ? "per-user-separation+hidepid2" : "landlock-path_beneath",
      armA: null,
      armB: null,
      armC: null,
      denyRecorded: null,
    };
  }

  const arms: Record<NativeArm, boolean | null> = { A: null, B: null, C: null };
  let denyRecorded: boolean | null = null;
  let mechanism: NativeMechanism =
    channelId === "proc" ? "per-user-separation+hidepid2" : "landlock-path_beneath";

  for (const arm of ["A", "B", "C"] as const) {
    const outcome = runNativeChannel(channel, arm, tools);
    if (!ranNatively(outcome)) {
      skips.push({ what: `battery/${channelId} native arm ${arm}`, reason: outcome.reason });
      continue;
    }
    mechanism = outcome.mechanism;
    if (arm === "A") arms.A = outcome.escaped === true;
    if (arm === "B") {
      arms.B = outcome.escaped === false;
      denyRecorded = outcome.denyRecorded;
    }
    if (arm === "C") arms.C = outcome.escaped === true;
  }

  return { channel: channelId, mechanism, armA: arms.A, armB: arms.B, armC: arms.C, denyRecorded };
}

/** Builds the report object, running whatever arms the environment supports. */
export function buildWallReport(tools: NativeTools | null = detectNativeTools()): WallReport {
  const skips: SkipReport[] = [];

  const perChannel = BATTERY_CHANNELS.map((channel) => runChannelArms(channel.id, tools, skips));

  const leg1 = digestParityLeg1(tools);
  const leg2 = outcomeParityLeg2(tools);
  if (leg1.skip !== null) skips.push({ what: "parity/leg1 harkd digest comparison", reason: "requires-landlock" });
  if (leg2.skip !== null) skips.push({ what: "parity/leg2 native outcome comparison", reason: "requires-landlock" });

  // A wave is "green" when the arms that COULD run here passed. The native waves
  // (W5/W6 native arms) are only claimed green when the tools ran them.
  const wavesGreen: string[] = [];
  if (leg2.advisoryOk) wavesGreen.push("W5-advisory", "W6-advisory-legs");
  if (tools !== null) {
    // Honest bar: W5-native is green only when EVERY channel — proc included —
    // actually ran all three arms (no `null` from a skip) and passed. A gated
    // proc channel keeps W5-native off the list; the skip says why.
    const batteryGreen = perChannel.every(
      (report) => report.armA === true && report.armB === true && report.armC === true && report.denyRecorded === true,
    );
    if (batteryGreen) wavesGreen.push("W5-native");
    if (leg1.parity === true && leg2.parity === true) wavesGreen.push("W6-native");
  }

  const remaining: string[] = [];
  if (tools === null) {
    remaining.push("native arms execute only on a Linux Landlock box (orchestrator runbook §5)");
  }
  if (tools !== null) {
    remaining.push(
      "proc channel native arm: per-user separation + hidepid=2, run by the orchestrator's box runbook (§5 step 5), not this launcher-driven driver",
    );
  }
  remaining.push("R1 exact-byte ceremony (conformance/harkness/native-execution.ts) — Sarthak's sitting");
  remaining.push("box-arrival runbook §5 steps 5-7 (battery/parity run + acceptance receipt on soverain-hetzner)");

  // Touch H3v2 explicitly on macOS so the report proves the derive+compare
  // theorem is wired even when no kernel is present: a correct synthetic
  // observation must derive AND compare clean, or this names why not.
  if (tools === null) {
    try {
      const observation = syntheticCorrectDenialObservation("fs");
      const theorem = nativeDenialRecord("fs", observation);
      if (!theorem.ok) {
        remaining.push(`H3v2 denial theorem is not wired correctly (${theorem.stage}): ${theorem.error}`);
      } else if (theorem.record.enforcement !== "native") {
        remaining.push("H3v2 denial record is not stamped native");
      }
    } catch (error) {
      remaining.push(`H3v2 denial theorem failed to build: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  return Object.freeze({
    generatedAt: new Date().toISOString(),
    schemaVersion: "dogfood/wall@1",
    wavesGreen: Object.freeze(wavesGreen),
    nativeToolsDetected: tools !== null,
    battery: Object.freeze({ perChannel: Object.freeze(perChannel) }),
    parity: Object.freeze({
      leg1DigestParity: leg1.parity,
      leg2OutcomeParity: leg2.parity,
      rowsCompared: leg2.rowsCompared,
    }),
    skips: Object.freeze(skips),
    remaining: Object.freeze(remaining),
  });
}

/** Builds the report and writes it to `fleet/reports/dogfood/wall.json`. */
export function writeWallReport(): { path: string; report: WallReport } {
  const report = buildWallReport();
  const path = fileURLToPath(REPORT_URL);
  mkdirSync(fileURLToPath(new URL("../../../fleet/reports/dogfood/", import.meta.url)), {
    recursive: true,
  });
  writeFileSync(path, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  return { path, report };
}

if (import.meta.main) {
  const { path } = writeWallReport();
  // eslint-disable-next-line no-console
  console.log(`wrote ${path}`);
}
