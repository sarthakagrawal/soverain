/**
 * `fleet hue-report` — the occupancy codebook for agent output (ADR-0047
 * Track J), first consumer of Hue.
 *
 * Contract: PLAN_portrait-one-shot_20260902.rn, Track J; `occupancy-
 * codebook.rn` documents the mapping this file implements and the
 * recipient-profile rationale. `fleet hue-report --verdict
 * pass|fail|blocked|merged [--out-dir fleet/reports/hue]` writes, for the
 * one verdict given, a haptic pattern (`<verdict>.ahap`, skin, free while he
 * reads) and a chord (`<verdict>.chord.json`, sound, free while he listens)
 * — never prose, which is the channel he most resents as the highest-volume
 * stream he is both sender and recipient of.
 *
 * {<`projection-proposal.rn`, named in the brief as the source for the
 * recipient-profile/occupancy language, does not exist anywhere in this
 * tree. That content — occupancy ranks channels by what they are free
 * during, not bandwidth; skin is free while he reads and listens — lives in
 * `portraits/sarthak-2026-09-02.rn` lines 50-52 and 166 (the Hue idea
 * "Occupancy negotiation, agent output first"). This file and
 * `occupancy-codebook.rn` cite that instead. ^decision ^source-correction>}
 *
 * {<Every verdict gets BOTH files, not haptic-only for most and chord-only
 * for one: the portrait idea's own prose reads "a verdict as a haptic
 * pattern... a merge as a chord", but the Track J spec that operationalizes
 * it is explicit — "For each verdict write (a) ... (b) ..." — so a reader
 * who prefers sound over touch (or has a phone in a pocket) is never left
 * with only one channel for any of the four verdicts. ^decision ^why>}
 *
 * {<Numbers that must print as the literal `1.0` (AHAP's own `"Version":
 * 1.0`) are template strings, never `JSON.stringify`'d JS numbers — `1.0`
 * and `1` are the identical double in JS and `JSON.stringify` always prints
 * the shorter form, so the whole AHAP body is hand-formatted rather than
 * built through one `JSON.stringify` call. Every value below is a fixed
 * literal (never a clock, never randomness), so a file is byte-identical on
 * every run for the same verdict. ^invariant ^byte-identical>}
 *
 * {<Four rhythms, deliberately distinct in EVENT SHAPE (count and type, not
 * only numbers), so "a distinct rhythm per verdict" survives even a reader
 * who cannot feel fine intensity gradients: pass is two quick transients (a
 * confirming double tap); fail is one long low-sharpness continuous buzz (a
 * single dull weight); blocked is three slow evenly-spaced transients (a
 * wait, knocking); merged is a sharp transient landing into a continuous
 * swell (arrival, then settling). The four chords mirror the same feeling in
 * MIDI: a bright major triad, a dissonant cluster, an open suspended
 * interval held longer, and a full major-seventh landing. ^decision
 * ^codebook>}
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";

import { stableJson } from "./util.ts";

export type Verdict = "pass" | "fail" | "blocked" | "merged";

const VERDICTS: readonly Verdict[] = ["pass", "fail", "blocked", "merged"];

function isVerdict(value: string): value is Verdict {
  return (VERDICTS as readonly string[]).includes(value);
}

const USAGE = `fleet hue-report --verdict pass|fail|blocked|merged [--out-dir fleet/reports/hue] [--json]

Writes the haptic pattern and chord for one verdict (ADR-0047 Track J):
skin while he reads, sound while he listens, prose only when he asks.
  --verdict   pass | fail | blocked | merged (required)
  --out-dir   directory to write into (default: fleet/reports/hue)
  --json      emit {ok, verdict, ahapPath, chordPath} instead of a summary line
  --help      print this message
`;

// ─── haptic patterns (Apple AHAP) ─────────────────────────────────────────────

interface HapticEvent {
  readonly time: string;
  readonly type: "HapticTransient" | "HapticContinuous";
  readonly duration?: string;
  readonly intensity: string;
  readonly sharpness: string;
}

const RHYTHMS: Readonly<Record<Verdict, readonly HapticEvent[]>> = {
  // pass: a confirming double tap — quick, sharp, bright.
  pass: [
    { time: "0.0", type: "HapticTransient", intensity: "0.7", sharpness: "0.8" },
    { time: "0.12", type: "HapticTransient", intensity: "0.8", sharpness: "0.9" },
  ],
  // fail: one dull, heavy weight — low sharpness, held.
  fail: [{ time: "0.0", type: "HapticContinuous", duration: "0.45", intensity: "1.0", sharpness: "0.15" }],
  // blocked: three slow, even knocks — waiting, not urgent.
  blocked: [
    { time: "0.0", type: "HapticTransient", intensity: "0.5", sharpness: "0.5" },
    { time: "0.3", type: "HapticTransient", intensity: "0.5", sharpness: "0.5" },
    { time: "0.6", type: "HapticTransient", intensity: "0.5", sharpness: "0.5" },
  ],
  // merged: a sharp arrival landing into a warm, settling swell.
  merged: [
    { time: "0.0", type: "HapticTransient", intensity: "0.9", sharpness: "0.9" },
    { time: "0.05", type: "HapticContinuous", duration: "0.35", intensity: "0.55", sharpness: "0.25" },
  ],
};

function ahapEvent(event: HapticEvent): string {
  const lines = ["    {", '      "Event": {', `        "Time": ${event.time},`, `        "EventType": "${event.type}",`];
  if (event.duration !== undefined) lines.push(`        "EventDuration": ${event.duration},`);
  lines.push(
    '        "EventParameters": [',
    `          { "ParameterID": "HapticIntensity", "ParameterValue": ${event.intensity} },`,
    `          { "ParameterID": "HapticSharpness", "ParameterValue": ${event.sharpness} }`,
    "        ]",
    "      }",
    "    }",
  );
  return lines.join("\n");
}

/** Hand-formatted, not `JSON.stringify`'d — see the header note on `"Version": 1.0`. */
export function ahapJson(verdict: Verdict): string {
  const body = RHYTHMS[verdict].map(ahapEvent).join(",\n");
  return ["{", '  "Version": 1.0,', '  "Pattern": [', body, "  ]", "}", ""].join("\n");
}

// ─── chords ────────────────────────────────────────────────────────────────

interface ChordNote {
  readonly midi: number;
  readonly durationSeconds: number;
}

const CHORDS: Readonly<Record<Verdict, readonly ChordNote[]>> = {
  // pass: a bright major triad (C4-E4-G4).
  pass: [
    { midi: 60, durationSeconds: 0.3 },
    { midi: 64, durationSeconds: 0.3 },
    { midi: 67, durationSeconds: 0.3 },
  ],
  // fail: a dissonant cluster (C4, C#4, F#4) — unsettled on purpose.
  fail: [
    { midi: 60, durationSeconds: 0.5 },
    { midi: 61, durationSeconds: 0.5 },
    { midi: 66, durationSeconds: 0.5 },
  ],
  // blocked: an open, unresolved suspended interval, held longer.
  blocked: [
    { midi: 60, durationSeconds: 0.8 },
    { midi: 65, durationSeconds: 0.8 },
    { midi: 72, durationSeconds: 0.8 },
  ],
  // merged: a full, resolved major-seventh landing.
  merged: [
    { midi: 60, durationSeconds: 0.4 },
    { midi: 64, durationSeconds: 0.4 },
    { midi: 67, durationSeconds: 0.4 },
    { midi: 71, durationSeconds: 0.4 },
  ],
};

export function chordJson(verdict: Verdict): string {
  return stableJson({ schema: "hue-chord@1", verdict, notes: CHORDS[verdict] });
}

// ─── CLI ──────────────────────────────────────────────────────────────────────

export async function run(argv: readonly string[]): Promise<number> {
  let values: { verdict?: string; "out-dir"?: string; json?: boolean; help?: boolean };
  let positionals: string[];
  try {
    const parsed = parseArgs({
      args: argv as string[],
      options: {
        verdict: { type: "string" },
        "out-dir": { type: "string" },
        json: { type: "boolean", default: false },
        help: { type: "boolean", default: false },
      },
      allowPositionals: true,
    });
    values = parsed.values;
    positionals = parsed.positionals;
  } catch (error) {
    process.stderr.write(`fleet hue-report: ${error instanceof Error ? error.message : "could not parse arguments"}\n`);
    return 2;
  }

  if (values.help === true) {
    process.stdout.write(USAGE);
    return 0;
  }
  if (positionals.length > 0) {
    process.stderr.write(`fleet hue-report: unexpected operand '${positionals[0]}'\n`);
    return 2;
  }

  const verdict = values.verdict;
  if (verdict === undefined || !isVerdict(verdict)) {
    process.stderr.write(`fleet hue-report: --verdict must be one of ${VERDICTS.join(", ")}\n${USAGE}`);
    return 2;
  }

  const outDir = values["out-dir"] ?? "fleet/reports/hue";
  mkdirSync(outDir, { recursive: true });

  const ahapPath = join(outDir, `${verdict}.ahap`);
  const chordPath = join(outDir, `${verdict}.chord.json`);
  writeFileSync(ahapPath, ahapJson(verdict), "utf8");
  writeFileSync(chordPath, chordJson(verdict), "utf8");

  if (values.json === true) {
    process.stdout.write(stableJson({ ok: true, verdict, ahapPath, chordPath }));
  } else {
    process.stdout.write(`hue-report ${verdict}: wrote ${ahapPath} and ${chordPath}\n`);
  }
  return 0;
}
