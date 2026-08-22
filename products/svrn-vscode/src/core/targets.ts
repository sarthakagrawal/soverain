import type { Diagnostic, FsPort, PropagationTarget } from "./config.js";
import type { CompiledTarget } from "./compile.js";

export interface TargetPlan {
  readonly id: string;
  readonly kind: PropagationTarget["kind"];
  readonly path: string;
  readonly action: "create" | "update" | "delete" | "unchanged" | "refused";
  readonly reason?: Diagnostic["class"];
  readonly text?: string;
  readonly brief?: { readonly path: string; readonly action: "create" | "update" | "delete" | "unchanged"; readonly text?: string };
  readonly settled: number;
  readonly debatable: number;
  readonly refused: number;
}

export function planTarget(_target: PropagationTarget, _compiled: CompiledTarget, _options: { home: string; projects: readonly string[]; agentRecords?: ReadonlyMap<string, Readonly<Record<string, string>>>; fs?: Partial<FsPort> }): TargetPlan {
  throw new Error("not implemented: planTarget");
}

export function applyTarget(_plan: TargetPlan, _fs?: Partial<FsPort>): readonly string[] {
  throw new Error("not implemented: applyTarget");
}
