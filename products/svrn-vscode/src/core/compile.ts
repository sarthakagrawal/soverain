import type { Diagnostic, PropagationTarget, SvrnConfig } from "./config.js";
import type { Classification } from "./classify.js";
import type { SelectedItem } from "./select.js";
import { renderTarget } from "./render.js";

export interface ClassifiedItem {
  readonly item: SelectedItem;
  readonly classification: Classification;
}

export interface CompiledTarget {
  readonly targetId: string;
  readonly region: string;
  readonly brief: string | null;
  readonly settled: number;
  readonly debatable: number;
  readonly refused: number;
  readonly diagnostics: readonly Diagnostic[];
}

export function compileTarget(_target: PropagationTarget, _items: readonly ClassifiedItem[], _config: SvrnConfig): CompiledTarget {
  return renderTarget(_target, _items, _config);
}
