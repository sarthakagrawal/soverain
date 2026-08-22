import type { Diagnostic, FsPort, SvrnConfig } from "./config.js";
import type { TargetPlan } from "./targets.js";

export interface PropagationPlan {
  readonly targets: readonly TargetPlan[];
  readonly diagnostics: readonly Diagnostic[];
}

export interface PropagationReceipt extends PropagationPlan {
  readonly written: readonly string[];
}

export function planPropagation(_options: { workspace: string; home: string; projects?: readonly string[]; config?: SvrnConfig }): PropagationPlan {
  throw new Error("not implemented: planPropagation");
}

export function applyPlan(_plan: PropagationPlan, _fs?: Partial<FsPort>): PropagationReceipt {
  throw new Error("not implemented: applyPlan");
}
