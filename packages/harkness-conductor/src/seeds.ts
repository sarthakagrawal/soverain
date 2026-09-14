/**
 * {<Where divergence actually comes from. Re-rolling one prompt at one model
 * does not diverge; distance comes from different PRIORS, and heat spends on
 * priors in descending order of strength. ^module ^seeds ^proprietary>}
 *
 * {<This file and its siblings never ship. A user sees a rung name and a count;
 * they never see which prior their third version was given, because the
 * assignment is the invention. ^boundary ^origin(d1)>}
 */
import { type } from "arktype";

/**
 * {<Four families, strongest first. A different vendor is the strongest seed
 * and costs nothing when the user has already plugged in two, which is why the
 * provider layer treats a mixed fleet as a feature rather than an accident.
 * His April 2026 project memo already named this direction — a comparative
 * executor alongside the first one — and a mixed-vendor config he ran to
 * completion over five cycles is the evidence it works. ^families ^order>}
 */
export const SEED_FAMILIES = ["provider", "stance", "order", "opening"] as const;
export type SeedFamily = (typeof SEED_FAMILIES)[number];

/**
 * {<The three stances. Two are the engine's own and are quoted from its role
 * templates rather than paraphrased; the third is added here for the third
 * version and is a prior rather than a persona. ^stances>}
 *
 * {<The axis the three sit on is WHERE THE WORK STARTS: from the instrument,
 * from the problem, or from the failure. A costume would give one builder a
 * personality; a prior gives it a different first question, and only a
 * different first question produces a different design. ^stances ^judgment(confidence[0.8])>}
 */
export const STANCES = ["tool-first", "problem-first", "failure-first"] as const;
export type Stance = (typeof STANCES)[number];

/**
 * {<Each stance carries an obligation discharged BEFORE the work, and the three
 * obligations are deliberately the same shape — write the list, then honour it
 * — because one shape over every arm is what makes the arms comparable. That is
 * the fifteen-unit law's own reason, applied to stance instead of to prose.
 * ^stances ^comparability>}
 */
export const STANCE_OBLIGATION: Readonly<Record<Stance, string>> = Object.freeze({
  "tool-first":
    "read the tool definitions completely before reading the subject, then write the features you intend to use and what each buys; a feature used decoratively is a defect, and dropping one must be said",
  "problem-first":
    "solve the problem asked with no obligation to exercise any tool; every tool is available and none is required",
  "failure-first":
    "before designing, write every way a correct-looking solution would be wrong here, then build so that each one is impossible or is caught by a test that names it",
});

/** {<Which leaf of the dependency graph a builder is told to start from. ^order>} */
export const ORDERS = ["leaves-first", "root-first", "widest-first"] as const;
export type Order = (typeof ORDERS)[number];

/** {<Which artifact exists before any other. ^opening>} */
export const OPENINGS = ["test-first", "interface-first", "data-model-first"] as const;
export type Opening = (typeof OPENINGS)[number];

export interface SeedAssignment {
  readonly versionIndex: number;
  /** {<Absent when the user has only one provider; the other three families still differ. ^field ^graceful>} */
  readonly providerId?: string;
  readonly stance: Stance;
  readonly order: Order;
  readonly opening: Opening;
}

export const SeedAssignmentWire = type({
  versionIndex: "number % 1 >= 0",
  "providerId?": "string > 0",
  stance: "'tool-first' | 'problem-first' | 'failure-first'",
  order: "'leaves-first' | 'root-first' | 'widest-first'",
  opening: "'test-first' | 'interface-first' | 'data-model-first'",
});

/**
 * {<Assignment is deterministic and index-driven, with no randomness anywhere,
 * so one request always yields one plan and a run can be replayed. Rotation
 * rather than a draw also guarantees that any two versions differ on EVERY
 * family at once for the counts this product ships, which a random draw would
 * only do by luck. ^function ^deterministic ^rotation>}
 */
export function assignSeeds(versions: number, providerIds: readonly string[]): readonly SeedAssignment[] {
  const out: SeedAssignment[] = [];
  for (let index = 0; index < versions; index += 1) {
    const stance = STANCES[index % STANCES.length]!;
    const order = ORDERS[index % ORDERS.length]!;
    const opening = OPENINGS[index % OPENINGS.length]!;
    const providerId = providerIds.length > 0 ? providerIds[index % providerIds.length] : undefined;
    out.push({
      versionIndex: index,
      ...(providerId === undefined ? {} : { providerId }),
      stance,
      order,
      opening,
    });
  }
  return out;
}

/**
 * {<How many families actually differ between two assignments. The schedule
 * reports it so a run can say what it bought BEFORE any version is built,
 * which is the only honest prediction available at plan time. ^function ^prediction>}
 */
export function seedDistance(a: SeedAssignment, b: SeedAssignment): number {
  let differing = 0;
  if (a.providerId !== b.providerId) differing += 1;
  if (a.stance !== b.stance) differing += 1;
  if (a.order !== b.order) differing += 1;
  if (a.opening !== b.opening) differing += 1;
  return differing / SEED_FAMILIES.length;
}

/** {<The weakest pair, which is the binding constraint, matching the spread headline's rule. ^function ^minimum-not-mean>} */
export function minimumSeedDistance(assignments: readonly SeedAssignment[]): number | null {
  if (assignments.length < 2) return null;
  let least = Number.POSITIVE_INFINITY;
  for (let i = 0; i < assignments.length; i += 1) {
    for (let j = i + 1; j < assignments.length; j += 1) {
      const distance = seedDistance(assignments[i]!, assignments[j]!);
      if (distance < least) least = distance;
    }
  }
  return least;
}
