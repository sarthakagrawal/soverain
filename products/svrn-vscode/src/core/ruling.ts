import type { Diagnostic } from "./config.js";
import type { DecisionRecord } from "./records.js";

export interface RulingRequest {
  readonly text: string;
  readonly record: DecisionRecord;
  readonly verdict: "yes" | "no" | "alternative" | "answer";
  readonly words?: string;
  readonly decider: string;
  readonly date: string;
  readonly format?: "three-way" | "free";
  readonly trusted?: boolean;
  readonly expectedSource?: string;
}

export type RulingResult = { readonly ok: true; readonly text: string } | { readonly ok: false; readonly diagnostic: Diagnostic };

export function applyRuling(_request: RulingRequest): RulingResult {
  throw new Error("not implemented: applyRuling");
}
