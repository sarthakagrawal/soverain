/**
 * `@soverain/renown-algebra` — `src/fold/fused.ts`: the pair, `⟨Ledger,
 * Memoir⟩`, and `evaluate(record, rate, atTide)` — the one entry point Arc
 * and Hue both read through (R0.3).
 *
 * {<Contract: `design-questions/one-substrate-fold.rn` §4 as amended (A6),
 * verdict constraint 13's "fused equals separate" property, plan T2.2 under
 * [ADR-0048]. A6: not Fokkinga's banana split (two independent folds sharing
 * a carrier) but a DEPENDENT pair, `ψ : F(Ledger × Memoir) → Memoir`, whose
 * memoir half reads the ledger half's FINISHED value. The two laws that
 * actually hold: `π₁(evaluate(r)) = tide(r)` (pairing does not perturb the
 * ledger fold), and `π₂(evaluate(r)) = memoirGiven(tide(r))` (the memoir is
 * the memoir fold run over a finished ledger). ^contract ^t2-2 ^a6>}
 *
 * {<**One conceptual fold, two sequential linear passes.** `ledger.ts#tide`
 * runs to completion first; `memoir.ts#memoir` then reads its final `will`
 * values — never an intermediate one, since the ledger pass has already
 * finished. This is BEHAVIOURALLY the dependent-pair fusion A6 describes (the
 * memoir accumulator only ever reads a COMPLETE ledger cell, exactly as a
 * single fused traversal computing `⟨Ledger, Memoir⟩` together would), coded
 * as two loops rather than one interleaved one, because the reversed-order
 * well-foundedness argument (design §4, "the read is well-founded") already
 * requires the ledger's own accumulator at a node to be final before ANYTHING
 * — the memoir pass included — reads it; a single interleaved loop would gain
 * nothing but implementation risk over two sequential ones for the corpus
 * this fold is checked against. ^decision ^two-pass ^well-founded>}
 */
import type { RenownGraph } from "@soverain/renown-core";
import { tide as foldTide, replay as foldReplay, type LedgerPolicy, type TideCutoff, type TideRecord } from "./ledger.js";
import { memoir as foldMemoir, type MemoirPrint, type MemoirProjection } from "./memoir.js";
import type { Rational } from "./rational.js";

export interface FusedResult {
  readonly tide: TideRecord;
  readonly memoir: MemoirPrint;
}

/** `evaluate(record, rate, atTide)` — plan T2.2's name. `memoirProjection` defaults to `novel` (the whole record, unfiltered). */
export function evaluate(
  graph: RenownGraph,
  rate: Rational,
  atTide: TideCutoff,
  options?: { readonly policy?: Partial<LedgerPolicy>; readonly memoirProjection?: MemoirProjection },
): FusedResult {
  const tide = foldTide(graph, rate, atTide, options?.policy);
  const memoir = foldMemoir(graph, options?.memoirProjection ?? { at: atTide.asOf }, tide);
  return { tide, memoir };
}

/** `π₁` — A6: pairing does not perturb the ledger fold. */
export function ledgerOf(result: FusedResult): TideRecord {
  return result.tide;
}

/** `π₂` — A6: the memoir fold run over a finished ledger. */
export function memoirOf(result: FusedResult): MemoirPrint {
  return result.memoir;
}

/** Re-derives the tide at `atTide` fresh; two calls are byte-identical (the property test checks this explicitly). */
export function replay(graph: RenownGraph, rate: Rational, atTide: TideCutoff, policy?: Partial<LedgerPolicy>): TideRecord {
  return foldReplay(graph, rate, atTide, policy);
}

export { tide, printTide } from "./ledger.js";
export { memoir, printMemoir } from "./memoir.js";
export type { TideRecord, TideCutoff, LedgerPolicy, NodeTide, ValueVector, ContactEntry } from "./ledger.js";
export type { MemoirPrint, MemoirNode, MemoirProjection } from "./memoir.js";
export { flatten, relevance } from "./memoir.js";
