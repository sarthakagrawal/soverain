import type { PropagationRule, PropagationTarget } from "./config.js";
import type { SourceSequence } from "./sources.js";

export interface SelectedItem extends SourceSequence {
  readonly targetId: string;
  readonly subAddress?: string;
}

export function selectForTargets(_sources: readonly SourceSequence[], _rules: readonly PropagationRule[], _targets: readonly PropagationTarget[]): readonly SelectedItem[] {
  throw new Error("not implemented: selectForTargets");
}
