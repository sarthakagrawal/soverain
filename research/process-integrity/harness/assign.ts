import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { recordsInFile, rnFilesUnder } from "./records.ts";
import { slotsFromRegistry, type Slot } from "./flip.ts";
import { hourBand } from "./derive.ts";

/**
 * The variant draw. This is the piece that makes a trial a trial: without it every
 * session runs the champion and flip.ts can never have two arms.
 *
 * The draw is BLOCKED, not independent-random: within each (slot, hour-band) stratum
 * the arm with fewest prior exposures wins, ties broken by a seeded PRNG. Independent
 * coin flips on a corpus this size routinely produce 9-3 splits, and 84% of sessions
 * in this tree are launched at night, so an unstratified draw would compare a night
 * arm against a night arm and call the imbalance an effect.
 */
export interface Assignment {
  trial: string;
  slot: string;
  arm: string;
  isChampion: boolean;
  stratum: string;
  text: string;
  session: string;
  seed: string;
}

export interface VariantText {
  slot: string;
  id: string;
  text: string;
}

/**
 * The fenced replacement text inside an interventions/<slot>/<id>.rn file.
 *
 * Fences are paired with variant records positionally, and a file whose counts disagree
 * yields no text at all: the previous version hoisted one non-global match outside the loop,
 * so a file declaring two variants gave both of them the first one's instruction.
 */
export function variantTextsIn(interventionsDir: string): VariantText[] {
  const out: VariantText[] = [];
  for (const file of rnFilesUnder(interventionsDir)) {
    const recs = recordsInFile(file).filter((r) => r.kind === "variant" && r.fields.slot && r.fields.id);
    if (recs.length === 0) continue;
    const src = readFileSync(file, "utf8");
    const fences = [...src.matchAll(/```[a-z]*\n([\s\S]*?)\n```/g)].map((m) => m[1]!.trim());
    const paired = fences.length === recs.length;
    recs.forEach((r, i) => out.push({ slot: r.fields.slot!, id: r.fields.id!, text: paired ? fences[i]! : "" }));
  }
  return out;
}

export interface LedgerRow {
  at: string;
  /** The log stem the dispatched agent will write, so a row joins to a session. */
  session: string;
  trial: string;
  slot: string;
  arm: string;
  stratum: string;
  /** The entropy this draw consumed; the draw replays exactly from it. */
  seed: string;
}

export function readLedger(path: string): LedgerRow[] {
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf8")
    .split("\n")
    .filter((l) => l.trim().length > 0)
    .flatMap((l) => {
      try {
        return [JSON.parse(l) as LedgerRow];
      } catch {
        return [];
      }
    });
}

/** FNV-1a over the whole range, not one bit: a bit cannot reach the third arm of a three-way tie. */
export function seededIndex(key: string, modulus: number): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return modulus <= 1 ? 0 : (h >>> 0) % modulus;
}

/** Fresh entropy per assignment. Recorded in the ledger, so the draw is replayable but not predictable. */
export function newSeed(): string {
  return crypto.randomUUID();
}

/**
 * Fewest-exposures-first within the stratum; the tie broken by the assignment's own seed.
 *
 * The seed is the randomness. Without it the sequence of arms was a pure function of the
 * ledger — every future assignment computable by anyone who could read this repository,
 * which the subjects can, while the prompt told them they were in a randomized trial.
 */
export function drawArm(slot: Slot, stratum: string, ledger: LedgerRow[], seed: string): string {
  const arms = [slot.active, ...slot.challengers.filter((c) => c !== slot.active)];
  if (arms.length < 2) return slot.active;
  const seen = ledger.filter((r) => r.slot === slot.slot && r.stratum === stratum);
  const counts = arms.map((arm) => ({ arm, n: seen.filter((r) => r.arm === arm).length }));
  const min = Math.min(...counts.map((c) => c.n));
  const tied = counts.filter((c) => c.n === min).map((c) => c.arm);
  if (tied.length === 1) return tied[0]!;
  return tied[seededIndex(`${seed}|${slot.slot}|${stratum}`, tied.length)]!;
}

/**
 * Assign one SESSION to one arm per slot.
 *
 * Idempotent in the session: a re-run for a session the ledger already covers returns the
 * arms it already drew. A retry, a crash, or a second paste of the same prompt otherwise
 * re-randomized the same session and booked a second exposure against the blocking counts.
 */
export function assign(
  slots: Slot[],
  variants: VariantText[],
  ledger: LedgerRow[],
  trial: string,
  at: Date,
  session: string,
  seed: string,
): Assignment[] {
  const stratum = hourBand(at.getHours());
  const prior = ledger.filter((r) => r.session === session);
  const live = slots.filter((s) => s.challengers.length > 0);
  return live.map((slot) => {
    const already = prior.find((r) => r.slot === slot.slot);
    const arm = already ? already.arm : drawArm(slot, stratum, ledger, seed);
    const isChampion = arm === slot.active;
    const v = variants.find((x) => x.slot === slot.slot && x.id === arm);
    if (!isChampion && !v?.text) {
      // Shipping the placeholder made "no instruction on disk" into a live arm, and the
      // ledger recorded it as a genuine exposure to the challenger.
      throw new Error(`variant ${arm} for slot ${slot.slot} has no replacement text on disk; fix interventions/${slot.slot}/ before dispatching`);
    }
    return { trial, slot: slot.slot, arm, isChampion, stratum: already?.stratum ?? stratum, text: isChampion ? "" : v!.text, session, seed: already?.seed ?? seed };
  });
}

/**
 * What the orchestrator pastes into the agent's prompt. The header lines are the loop:
 * the agent copies them into its own `record: agent-log`, and harness/derive.ts reads
 * them back out of the log bytes at kappa 1 — no rater ever judges an assignment.
 */
export function promptBlock(assignments: Assignment[]): string {
  if (assignments.length === 0) return "";
  const a0 = assignments[0]!;
  const headerLines = [`trial: ${a0.trial}`, ...assignments.map((a) => `variant-${a.slot}: ${a.arm}`)];
  const active = assignments.filter((a) => !a.isChampion);
  const parts = [
    "TRIAL ASSIGNMENT — this session is one arm of a randomized process trial (research/process-integrity/program-v2.rn).",
    "",
    `Name your renown-agent-logs file exactly \`${a0.session}.rn\`, and copy these lines verbatim into its \`record: agent-log\` header, after the \`model:\` line. The filename is how this session joins its assignment; the lines are how the trial is scored. A session that renames the file or omits the lines is lost from the experiment.`,
    "",
    ...headerLines,
    "",
  ];
  if (active.length === 0) {
    parts.push("Every slot drew the champion this session: follow your standing instructions unchanged.");
  } else {
    parts.push("The following instructions REPLACE your standing instruction for the named slot, for this session only:");
    for (const a of active) parts.push("", `--- slot: ${a.slot} (variant ${a.arm}) ---`, a.text);
  }
  return parts.join("\n");
}

export function recordAssignments(ledgerPath: string, assignments: Assignment[], at: Date): void {
  const lines = assignments.map((a) =>
    JSON.stringify({ at: at.toISOString(), session: a.session, trial: a.trial, slot: a.slot, arm: a.arm, stratum: a.stratum, seed: a.seed }),
  );
  if (lines.length > 0) appendFileSync(ledgerPath, lines.join("\n") + "\n");
}

const USAGE = `assign.ts — draw one arm per slot for one dispatched session.

  bun run research/process-integrity/harness/assign.ts --session <log-stem> [--trial w3] [--apply]

  --session   the renown-agent-logs stem the dispatched agent will use (YYYY-MM-DD-HHMM-model-slug).
              Required. It is the join key: without it a ledger row cannot be matched to a session.
  --trial     the trial id written into the agent's log header. Default w3.
  --apply     record the draw in harness/assignments.jsonl. WITHOUT IT NOTHING IS WRITTEN.
  --help      this.

Re-running with the same --session returns the arms it already drew rather than re-randomizing.`;

if (import.meta.main) {
  const here = resolve(import.meta.dir, "..");
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h") || args.length === 0) {
    console.log(USAGE);
    process.exit(0);
  }
  const opt = (name: string, dflt: string) => {
    const i = args.indexOf(`--${name}`);
    return i >= 0 && args[i + 1] && !args[i + 1]!.startsWith("--") ? args[i + 1]! : dflt;
  };
  const trial = opt("trial", "w3");
  const session = opt("session", "");
  // Writing is opt-in, as it is for flip.ts. `--help` used to fall through to a live draw and
  // burn four exposures, because the flag was unrecognized and writing was the default.
  const apply = args.includes("--apply");
  if (session === "") {
    console.error("--session <log-stem> is required: a ledger row that cannot be joined to a session is not evidence.\n");
    console.error(USAGE);
    process.exit(1);
  }
  const slots = slotsFromRegistry(readFileSync(join(here, "registry", "active-processes.rn"), "utf8"));
  const variants = variantTextsIn(join(here, "interventions"));
  const ledgerPath = join(here, "harness", "assignments.jsonl");
  const at = new Date();
  const ledger = readLedger(ledgerPath);
  let assignments: Assignment[];
  try {
    assignments = assign(slots, variants, ledger, trial, at, session, newSeed());
  } catch (e) {
    console.error(`REFUSED: ${(e as Error).message}`);
    process.exit(1);
  }
  if (assignments.length === 0) {
    console.error("no slot has a challenger; nothing to assign (registry/active-processes.rn)");
    process.exit(1);
  }
  const repeat = ledger.some((r) => r.session === session);
  if (apply && !repeat) recordAssignments(ledgerPath, assignments, at);
  console.log(promptBlock(assignments));
  console.error(
    `\n[session=${session} trial=${trial} stratum=${assignments[0]!.stratum} ${assignments.map((a) => `${a.slot}=${a.arm}`).join(" ")}` +
      `${repeat ? " REPLAYED from the ledger (already assigned)" : apply ? ` recorded -> ${ledgerPath}` : " DRY-RUN (pass --apply to record)"}]`,
  );
}
