import type { DecisionRecord } from "./core/records.js";

export interface DecisionNode {
  readonly label: string;
  readonly contextValue: string;
  readonly collapsibleState?: 0 | 1 | 2;
  readonly children?: readonly DecisionNode[];
  readonly command?: { readonly command: string; readonly arguments?: readonly unknown[] };
}

export function decisionNodes(_records: readonly DecisionRecord[], _format: "three-way" | "free", _diagnostics: readonly { readonly message: string }[] = []): readonly DecisionNode[] {
  if (_diagnostics.length > 0) return _diagnostics.map((entry) => ({ label: `Diagnostic: ${entry.message}`, contextValue: "diagnostic" }));
  if (_records.length === 0) return [{ label: "No open decisions", contextValue: "empty" }];
  const statuses = ["open", "answered", "done"] as const;
  const kinds = ["question", "physical-ask", "sign-off"] as const;
  const groups: DecisionNode[] = [];
  for (const status of statuses) {
    const records = _records.filter((record) => record.status === status); if (records.length === 0) continue;
    const kindGroups: DecisionNode[] = [];
    for (const kind of kinds) {
      const matching = records.filter((record) => record.kind === kind); if (matching.length === 0) continue;
      const children: DecisionNode[] = [];
      for (const record of matching) {
        const recommended = record.recommendation.trim().toLowerCase() === "none" ? "unrecommended" : "recommended";
        children.push({ label: `${record.kind} · ${record.title} — ${record.recommendation}`, contextValue: _format === "free" && record.status === "open" ? `${record.kind}-open-free` : `${record.kind}-${record.status}-${recommended}`, command: { command: "svrn.openDecision", arguments: [record] } });
        if (_format === "free" && record.status === "open") children.push({ label: "Answer…", contextValue: `${record.kind}-open-action`, command: { command: "svrn.decide.alternative", arguments: [record] } });
      }
      kindGroups.push({ label: kindLabel(kind), contextValue: `group-${status}-${kind}`, collapsibleState: status === "open" ? 2 : 1, children });
    }
    groups.push({ label: statusLabel(status), contextValue: `group-${status}`, collapsibleState: status === "open" ? 2 : 1, children: kindGroups });
  }
  return groups;
}

function statusLabel(status: DecisionRecord["status"]): string { return status === "open" ? "Open" : status === "answered" ? "Answered" : "Done"; }
function kindLabel(kind: DecisionRecord["kind"]): string { return kind === "question" ? "Questions" : kind === "physical-ask" ? "Physical asks" : "Sign-offs"; }
