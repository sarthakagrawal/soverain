import type { PropagationPlan } from "./core/propagate.js";

export interface PropagationNode { readonly label: string; readonly description?: string; readonly command?: { readonly command: string; readonly arguments?: readonly unknown[] } }

export function propagationNodes(_plan: PropagationPlan | null): readonly PropagationNode[] {
  throw new Error("not implemented: propagationNodes");
}
