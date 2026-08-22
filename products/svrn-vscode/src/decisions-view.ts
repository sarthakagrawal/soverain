import type { DecisionRecord } from "./core/records.js";

export interface DecisionNode { readonly label: string; readonly contextValue: string; readonly command?: { readonly command: string; readonly arguments?: readonly unknown[] } }

export function decisionNodes(_records: readonly DecisionRecord[], _format: "three-way" | "free", _diagnostics: readonly { readonly message: string }[] = []): readonly DecisionNode[] {
  if (_diagnostics.length > 0) return _diagnostics.map((entry) => ({ label: `Diagnostic: ${entry.message}`, contextValue: "diagnostic" }));
  if (_records.length === 0) return [{ label: "No open decisions", contextValue: "empty" }];
  const nodes: DecisionNode[] = [];
  for (const record of _records) {
    const recommended = record.recommendation.trim().toLowerCase() === "none" ? "unrecommended" : "recommended";
    nodes.push({ label: `${record.kind} · ${record.title} — ${record.recommendation}`, contextValue: `${record.kind}-${record.status}-${recommended}`, command: { command: "svrn.openDecision", arguments: [record] } });
    if (_format === "free" && record.status === "open") nodes.push({ label: "Answer…", contextValue: `${record.kind}-open-action`, command: { command: "svrn.decide.alternative", arguments: [record] } });
  }
  return nodes;
}
