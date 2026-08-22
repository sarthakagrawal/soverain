import type { PropagationRule, PropagationTarget } from "./config.js";
import type { SourceSequence } from "./sources.js";

export interface SelectedItem extends SourceSequence {
  readonly targetId: string;
  readonly subAddress?: string;
}

export function selectForTargets(_sources: readonly SourceSequence[], _rules: readonly PropagationRule[], _targets: readonly PropagationTarget[]): readonly SelectedItem[] {
  const targets = new Map(_targets.map((target) => [target.id, target]));
  const selected: SelectedItem[] = [];
  for (const source of _sources) {
    const names = new Set(source.written.map((rag) => rag.name));
    if (names.has("no-propagate")) continue;
    const addresses = new Map<string, string | undefined>();
    for (const rule of _rules) {
      if (!rule.when.some((name) => names.has(name))) continue;
      for (const address of rule.to) {
        const [id, sub] = address.split("/", 2);
        if (id !== undefined && targets.has(id)) addresses.set(id, sub);
      }
    }
    for (const rag of source.written.filter((item) => item.name === "to")) {
      const [id, sub] = rag.meta;
      if (id !== undefined && targets.has(id)) addresses.set(id, sub);
    }
    for (const [targetId, subAddress] of addresses) selected.push(subAddress === undefined ? { ...source, targetId } : { ...source, targetId, subAddress });
  }
  return selected.filter((item, index, all) => !all.some((outer, candidate) => candidate !== index
    && outer.documentPath === item.documentPath && outer.targetId === item.targetId && outer.subAddress === item.subAddress
    && outer.startByte <= item.startByte && item.endByte <= outer.endByte
    && (outer.startByte < item.startByte || item.endByte < outer.endByte)))
    .sort((left, right) => left.documentPath.localeCompare(right.documentPath) || left.startByte - right.startByte || left.targetId.localeCompare(right.targetId));
}
