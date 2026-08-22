import type { Diagnostic } from "./config.js";
import type { DecisionRecord } from "./records.js";

export interface DecisionScan {
  readonly records: readonly DecisionRecord[];
  readonly diagnostics: readonly Diagnostic[];
  readonly files: number;
}

export function scanDecisions(_workspace: string, _projects: readonly string[] = []): DecisionScan {
  throw new Error("not implemented: scanDecisions");
}
