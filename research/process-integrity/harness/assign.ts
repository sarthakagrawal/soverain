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
}

export interface VariantText {
  slot: string;
  id: string;
  text: string;
}

/** The fenced replacement text inside an interventions/<slot>/<id>.rn file. */
export function variantTextsIn(interventionsDir: string): VariantText[] {
  const out: VariantText[] = [];
  for (const file of rnFilesUnder(interventionsDir)) {
    const recs = recordsInFile(file).filter((r) => r.kind === "variant");
    if (recs.length === 0) continue;
    const src = readFileSync(file, "utf8");
    const fenced = /```[a-z]*\n([\s\S]*?)\n```/.exec(src);
    for (const r of recs) {
      if (!r.fields.slot || !r.fields.id) continue;
      out.push({ slot: r.fields.slot, id: r.fields.id, text: (fenced?.[1] ?? r.fields.text ?? "").trim() });
    }
  }
  return out;
}

interface LedgerRow {
  at: string;
  trial: string;
  slot: string;
  arm: string;
  stratum: string;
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

/** Deterministic 32-bit hash, so a given (trial, slot, stratum, n) always breaks a tie the same way. */
export function seededBit(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % 2;
}

/** Fewest-exposures-first within the stratum; seeded tie-break. Champion is always one arm. */
export function drawArm(slot: Slot, stratum: string, ledger: LedgerRow[], trial: string): string {
  const arms = [slot.active, ...slot.challengers.filter((c) => c !== slot.active)];
  if (arms.length < 2) return slot.active;
  const seen = ledger.filter((r) => r.slot === slot.slot && r.stratum === stratum);
  const counts = arms.map((arm) => ({ arm, n: seen.filter((r) => r.arm === arm).length }));
  const min = Math.min(...counts.map((c) => c.n));
  const tied = counts.filter((c) => c.n === min).map((c) => c.arm);
  if (tied.length === 1) return tied[0]!;
  return tied[seededBit(`${trial}|${slot.slot}|${stratum}|${seen.length}`) % tied.length]!;
}

export function assign(slots: Slot[], variants: VariantText[], ledger: LedgerRow[], trial: string, at: Date): Assignment[] {
  const stratum = hourBand(at.getHours());
  return slots
    .filter((s) => s.challengers.length > 0)
    .map((slot) => {
      const arm = drawArm(slot, stratum, ledger, trial);
      const isChampion = arm === slot.active;
      const v = variants.find((x) => x.slot === slot.slot && x.id === arm);
      return {
        trial,
        slot: slot.slot,
        arm,
        isChampion,
        stratum,
        text: isChampion ? "" : (v?.text ?? `(variant ${arm} has no replacement text on disk)`),
      };
    });
}

/**
 * What the orchestrator pastes into the agent's prompt. The header lines are the loop:
 * the agent copies them into its own `record: agent-log`, and harness/derive.ts reads
 * them back out of the log bytes at kappa 1 — no rater ever judges an assignment.
 */
export function promptBlock(assignments: Assignment[]): string {
  if (assignments.length === 0) return "";
  const headerLines = [`trial: ${assignments[0]!.trial}`, ...assignments.map((a) => `variant-${a.slot}: ${a.arm}`)];
  const active = assignments.filter((a) => !a.isChampion);
  const parts = [
    "TRIAL ASSIGNMENT — this session is one arm of a randomized process trial (research/process-integrity/program-v2.rn).",
    "",
    "Copy these lines verbatim into the `record: agent-log` header of your renown-agent-logs entry, after the `model:` line. They are how the trial is scored; a session that omits them is lost from the experiment.",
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
  const lines = assignments.map((a) => JSON.stringify({ at: at.toISOString(), trial: a.trial, slot: a.slot, arm: a.arm, stratum: a.stratum }));
  if (lines.length > 0) appendFileSync(ledgerPath, lines.join("\n") + "\n");
}

if (import.meta.main) {
  const here = resolve(import.meta.dir, "..");
  const args = process.argv.slice(2);
  const opt = (name: string, dflt: string) => {
    const i = args.indexOf(`--${name}`);
    return i >= 0 && args[i + 1] ? args[i + 1]! : dflt;
  };
  const trial = opt("trial", "w3");
  const dry = args.includes("--dry-run");
  const slots = slotsFromRegistry(readFileSync(join(here, "registry", "active-processes.rn"), "utf8"));
  const variants = variantTextsIn(join(here, "interventions"));
  const ledgerPath = join(here, "harness", "assignments.jsonl");
  const at = new Date();
  const assignments = assign(slots, variants, readLedger(ledgerPath), trial, at);
  if (assignments.length === 0) {
    console.error("no slot has a challenger; nothing to assign (registry/active-processes.rn)");
    process.exit(1);
  }
  if (!dry) recordAssignments(ledgerPath, assignments, at);
  console.log(promptBlock(assignments));
  console.error(
    `\n[assigned ${assignments.map((a) => `${a.slot}=${a.arm}`).join(" ")} stratum=${assignments[0]!.stratum} trial=${trial}${dry ? " DRY-RUN (not recorded)" : ` -> ${ledgerPath}`}]`,
  );
}
