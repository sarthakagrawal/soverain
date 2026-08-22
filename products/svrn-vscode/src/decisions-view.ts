import type { DecisionRecord } from "./core/records.js";

export interface DecisionNode { readonly label: string; readonly contextValue: string; readonly command?: { readonly command: string; readonly arguments?: readonly unknown[] } }

export function decisionNodes(_records: readonly DecisionRecord[], _format: "three-way" | "free", _diagnostics: readonly { readonly message: string }[] = []): readonly DecisionNode[] {
  throw new Error("not implemented: decisionNodes");
}
