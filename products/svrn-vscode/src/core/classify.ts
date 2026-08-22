import type { Diagnostic, SettledWhen } from "./config.js";
import type { SourceSequence } from "./sources.js";

export interface Classification {
  readonly kind: "settled" | "debatable";
  readonly ratings: Readonly<Record<string, string>>;
  readonly diagnostics: readonly Diagnostic[];
}

export function assessmentDimensions(_registry: unknown): ReadonlySet<string> {
  throw new Error("not implemented: assessmentDimensions");
}

export function classifySequence(_source: SourceSequence, _dimensions: ReadonlySet<string>, _mode: SettledWhen): Classification {
  throw new Error("not implemented: classifySequence");
}
