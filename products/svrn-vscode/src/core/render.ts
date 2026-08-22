import type { ClassifiedItem, CompiledTarget } from "./compile.js";
import type { PropagationTarget, SvrnConfig } from "./config.js";

export function provenanceLine(_item: ClassifiedItem): string {
  throw new Error("not implemented: provenanceLine");
}

export function renderTarget(_target: PropagationTarget, _items: readonly ClassifiedItem[], _config: SvrnConfig): CompiledTarget {
  throw new Error("not implemented: renderTarget");
}
