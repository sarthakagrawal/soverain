// The fold contract, enforced. The 15-second rule made mechanical.
//
// Every fold must carry:
//   1. one sentence of <= 28 words
//   2. one bar whose segments sum to the fold's item count   (leaves exempt)
//   3. one what's-changed line
//   4. one call
//   5. <= 3 descent cards, each with a preview
// and, carried up from the declaration:
//   6. no metric may be displayed that names no field and declares no reason.
//
// Exceptions are DECLARED, never evaded: an exempt id is listed, with its
// reason, and printed wherever the render reports its own compliance.

import { validateDeclaration, type OversightDeclaration, type Record_ } from "./declaration.js";
import type { Fold } from "./fold.js";

export const MAX_WORDS = 28;
export const MAX_DESCENTS = 3;

export interface Exemption {
  readonly id: string;
  readonly reason: string;
}

export interface Violation {
  readonly at: string;
  readonly rule: string;
  readonly message: string;
}

const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;

export function lintFolds(
  folds: readonly Fold[],
  exempt: readonly Exemption[] = [],
): readonly Violation[] {
  const exemptIds = new Set(exempt.map((e) => e.id));
  const out: Violation[] = [];
  const v = (at: string, rule: string, message: string) => out.push({ at, rule, message });

  for (const f of folds) {
    if (exemptIds.has(f.id)) continue;

    if (!f.sentence || words(f.sentence) > MAX_WORDS) {
      v(f.id, "sentence", `sentence is ${f.sentence ? words(f.sentence) : 0} words (max ${MAX_WORDS}) — "${f.sentence ?? ""}"`);
    }
    if (!f.leaf) {
      const sum = f.segments.reduce((a, s) => a + s.count, 0);
      if (sum !== f.items.length) v(f.id, "bar", `segments sum to ${sum}, item count is ${f.items.length}`);
      if (f.items.length === 0) v(f.id, "bar", "a non-leaf fold with no items");
    }
    if (!f.changed) v(f.id, "changed", "no what's-changed line");
    if (!f.call) v(f.id, "call", "no call");
    if (f.descents.length > MAX_DESCENTS) v(f.id, "descents", `${f.descents.length} descent cards (max ${MAX_DESCENTS})`);
    for (const d of f.descents) {
      if (!d.preview) v(f.id, "descents", `descent "${d.label}" has no preview`);
    }
  }
  return out;
}

/** The whole gate: declaration problems and fold violations, in one list. */
export function lint(
  declaration: OversightDeclaration,
  records: readonly Record_[],
  folds: readonly Fold[],
  exempt: readonly Exemption[] = [],
): readonly Violation[] {
  const declarationProblems = validateDeclaration(declaration, records).map(
    (p): Violation => ({ at: `declaration:${declaration.project}`, rule: p.code, message: p.message }),
  );
  return [...declarationProblems, ...lintFolds(folds, exempt)];
}

export function formatViolations(violations: readonly Violation[]): string {
  return violations.map((x) => `  ✗ [${x.rule}] ${x.at}: ${x.message}`).join("\n");
}
