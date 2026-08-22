import type { PropagationPlan } from "./core/propagate.js";

export interface PropagationNode { readonly label: string; readonly description?: string; readonly command?: { readonly command: string; readonly arguments?: readonly unknown[] } }

export function propagationNodes(_plan: PropagationPlan | null): readonly PropagationNode[] {
  if (_plan === null) return [{ label: "Initialize Config to declare propagation", command: { command: "svrn.initializeConfig" } }];
  const nodes: PropagationNode[] = [];
  const inSync = _plan.targets.length > 0 && _plan.targets.every((target) => target.action === "unchanged");
  for (const target of _plan.targets) {
    nodes.push({
      label: `${target.id}: ${target.action}${target.reason === undefined ? "" : ` — ${target.reason}`}${inSync ? " · in sync" : ""}`,
      description: `${target.settled} settled, ${target.debatable} debatable, ${target.refused} refused`,
      command: { command: "svrn.openDecision", arguments: [target.path] },
    });
    if (target.brief !== undefined) nodes.push({ label: `Brief: ${target.brief.path}`, description: target.brief.action, command: { command: "svrn.openDecision", arguments: [target.brief.path] } });
  }
  nodes.push({ label: "Propagate Now", command: { command: "svrn.propagateNow" } });
  return nodes;
}
