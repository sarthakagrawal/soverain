import type { Diagnostic } from "./config.js";

export type DecisionKind = "question" | "physical-ask" | "sign-off";
export type DecisionStatus = "open" | "answered" | "done";

export interface DecisionRecord {
  readonly id: string;
  readonly kind: DecisionKind;
  readonly status: DecisionStatus;
  readonly title: string;
  readonly recommendation: string;
  readonly options: string;
  readonly path: string;
  readonly source: string;
  readonly startByte: number;
  readonly endByte: number;
  readonly startLine: number;
  readonly fields: Readonly<Record<string, string>>;
  readonly sourceKind?: "rn" | "rnd";
  readonly projection?: { readonly sequenceId: string; readonly currentPath: string | null };
}

export function recordsFromText(_text: string, _path: string): { records: readonly DecisionRecord[]; diagnostics: readonly Diagnostic[] } {
  throw new Error("not implemented: recordsFromText");
}

export function duplicateRecordDiagnostics(_records: readonly DecisionRecord[]): readonly Diagnostic[] {
  throw new Error("not implemented: duplicateRecordDiagnostics");
}
