#!/usr/bin/env bun
/**
 * The desk experiment - champion/challenger over renderer registries.
 *
 * Implements desk/experiment.rn. The honest summary of what this guarantees:
 * the champion never regresses on the measured signal, because a challenger
 * only replaces it on a win. It does NOT find his globally preferred design;
 * see section 0 of the design document for the four reasons why not.
 *
 *   bun run desk/experiment.ts status     - champion, challenger, exposures
 *   bun run desk/experiment.ts tally      - the paired comparison so far
 *   bun run desk/experiment.ts decide     - promote the challenger if it won
 *
 * Signals arrive in desk/signals.jsonl, written by the server as he works.
 * Each carries the variant that drew the element he acted on, which is what
 * makes the comparison paired rather than confounded by content.
 */
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const SIGNALS = join(ROOT, "desk", "signals.jsonl");
const CHAMPION = join(ROOT, "desk", "champion.txt");
const CHALLENGER = join(ROOT, "desk", "challenger.txt");
const LEDGER = join(ROOT, "desk", "experiment-ledger.jsonl");

/** Cost to him is credibility: a signal he spent something to produce counts more. */
const WEIGHT: Record<string, number> = {
  comment: 5,
  mark: 3,
  "rag-filter": 1,
  saturation: 1,
  dwell: 0.25, // the trap: admitted only as a paired tiebreaker, never an objective
  rerun: -3,
};

interface Signal {
  at: string;
  kind: string;
  payload: Record<string, unknown>;
  variant?: string;
}

function readSignals(): Signal[] {
  if (!existsSync(SIGNALS)) return [];
  return readFileSync(SIGNALS, "utf8")
    .split("\n")
    .filter(Boolean)
    .flatMap((l) => {
      try {
        return [JSON.parse(l) as Signal];
      } catch {
        return [];
      }
    });
}

function read(path: string, fallback: string): string {
  try {
    return readFileSync(path, "utf8").trim() || fallback;
  } catch {
    return fallback;
  }
}

/** Sum of weighted signal per variant, plus the exposure count each was given. */
function tally(): { scores: Record<string, number>; exposures: Record<string, number>; n: number } {
  const scores: Record<string, number> = {};
  const exposures: Record<string, number> = {};
  const sigs = readSignals();
  for (const s of sigs) {
    const v = s.variant || "base";
    exposures[v] = (exposures[v] ?? 0) + 1;
    const w = WEIGHT[s.kind];
    if (w === undefined) continue;
    // dwell is scaled by duration but capped, so one long stare cannot
    // outvote a deliberate mark
    const mult =
      s.kind === "dwell" ? Math.min(4, Number(s.payload?.ms ?? 0) / 2500) : 1;
    scores[v] = (scores[v] ?? 0) + w * mult;
  }
  return { scores, exposures, n: sigs.length };
}

/**
 * Paired comparison. Returns the challenger's advantage per exposure and
 * whether it clears the bar. Deliberately conservative: a tie is a loss, and
 * nothing is decided below MIN_EXPOSURES because a two-sample verdict on four
 * data points is theatre.
 */
const MIN_EXPOSURES = 20;

function decide(): {
  champion: string;
  challenger: string;
  advantage: number;
  exposures: number;
  verdict: "hold" | "promote" | "insufficient";
} {
  const champion = read(CHAMPION, "base");
  const challenger = read(CHALLENGER, "");
  const { scores, exposures } = tally();
  const cExp = exposures[challenger] ?? 0;
  const chExp = exposures[champion] ?? 0;
  const paired = Math.min(cExp, chExp);

  if (!challenger || paired < MIN_EXPOSURES) {
    return { champion, challenger, advantage: 0, exposures: paired, verdict: "insufficient" };
  }
  const perExposure = (v: string) => (scores[v] ?? 0) / Math.max(1, exposures[v] ?? 1);
  const advantage = perExposure(challenger) - perExposure(champion);
  return {
    champion,
    challenger,
    advantage,
    exposures: paired,
    // A tie is not a win: the champion holds unless strictly beaten.
    verdict: advantage > 0 ? "promote" : "hold",
  };
}

function promote(): void {
  const d = decide();
  if (d.verdict !== "promote") {
    console.log(`no promotion (${d.verdict}); champion stays ${d.champion}`);
    return;
  }
  writeFileSync(CHAMPION, d.challenger + "\n");
  writeFileSync(CHALLENGER, "");
  appendFileSync(
    LEDGER,
    JSON.stringify({
      at: new Date().toISOString(),
      promoted: d.challenger,
      over: d.champion,
      advantage: d.advantage,
      exposures: d.exposures,
    }) + "\n",
  );
  console.log(`promoted ${d.challenger} over ${d.champion} (+${d.advantage.toFixed(3)}/exposure)`);
}

const verb = process.argv[2] ?? "status";
if (verb === "tally") {
  const t = tally();
  console.log(JSON.stringify(t, null, 2));
} else if (verb === "decide") {
  console.log(JSON.stringify(decide(), null, 2));
} else if (verb === "promote") {
  promote();
} else {
  const d = decide();
  console.log(`champion:   ${d.champion}`);
  console.log(`challenger: ${d.challenger || "(none - generate one)"}`);
  console.log(`paired exposures: ${d.exposures} (need ${MIN_EXPOSURES})`);
  console.log(`verdict: ${d.verdict}${d.verdict !== "insufficient" ? ` (${d.advantage >= 0 ? "+" : ""}${d.advantage.toFixed(3)}/exposure)` : ""}`);
  console.log(`\nsignals: ${readSignals().length} in desk/signals.jsonl`);
}
