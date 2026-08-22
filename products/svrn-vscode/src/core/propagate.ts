import type { Diagnostic, FsPort, SvrnConfig } from "./config.js";
import type { TargetPlan } from "./targets.js";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseConfig } from "./config.js";
import { scanSources } from "./sources.js";
import { selectForTargets } from "./select.js";
import { assessmentDimensions, classifySequence } from "./classify.js";
import { compileTarget, type ClassifiedItem } from "./compile.js";
import { applyTarget, planTarget } from "./targets.js";

export interface PropagationPlan {
  readonly targets: readonly TargetPlan[];
  readonly diagnostics: readonly Diagnostic[];
}

export interface PropagationReceipt extends PropagationPlan {
  readonly written: readonly string[];
}

export function planPropagation(_options: { workspace: string; home: string; projects?: readonly string[]; config?: SvrnConfig }): PropagationPlan {
  const diagnostics: Diagnostic[] = [];
  let config = _options.config;
  if (config === undefined) {
    let text: string;
    try { text = readFileSync(join(_options.workspace, "svrn", "config.rn"), "utf8"); }
    catch (error) { return { targets: [], diagnostics: [{ class: "empty-config", message: String(error), path: join(_options.workspace, "svrn", "config.rn") }] };
    }
    const parsed = parseConfig(text, _options.home); diagnostics.push(...parsed.diagnostics); config = parsed.config ?? undefined;
  }
  if (config === undefined) return { targets: [], diagnostics };
  const scan = scanSources(_options.workspace); diagnostics.push(...scan.diagnostics);
  const selected = selectForTargets(scan.sources, config.rules, config.targets);
  let registry: unknown = {};
  try { registry = JSON.parse(readFileSync(join(_options.workspace, "renown-registry.json"), "utf8")); } catch { registry = {}; }
  const dimensions = assessmentDimensions(registry);
  for (const name of ["confidence", "salience", "probability", "enjoyment", "excitement"]) dimensions instanceof Set && dimensions.add(name);
  const classified: ClassifiedItem[] = selected.map((item) => ({ item, classification: config!.propagation.mode === "verbatim"
    ? { kind: "settled", ratings: {}, diagnostics: [] }
    : classifySequence(item, dimensions, config!.propagation.settledWhen) }));
  for (const item of classified) diagnostics.push(...item.classification.diagnostics);
  const projects = _options.projects ?? config.decisions.projects;
  const targets: TargetPlan[] = [];
  const agentRecords = agentDefinitions(scan.sources.map((source) => source.bytes));
  for (const target of config.targets) {
    const items = classified.filter((entry) => entry.item.targetId === target.id);
    if (target.kind === "agent-definition") {
      const addresses = [...new Set(items.map((entry) => entry.item.subAddress).filter((value): value is string => value !== undefined))];
      if (addresses.length === 0) {
        targets.push(planTarget(target, compileTarget(target, [], config, _options.workspace), { home: _options.home, projects, agentRecords, empty: true }));
      } else for (const address of addresses) {
        const compiled = compileTarget(target, items.filter((entry) => entry.item.subAddress === address), config, _options.workspace); diagnostics.push(...compiled.diagnostics);
        const record = agentRecords.get(address); targets.push(planTarget({ ...target, id: `${target.id}/${address}` }, compiled, { home: _options.home, projects, agentRecords: record === undefined ? new Map() : new Map([[address, record]]) }));
      }
      continue;
    }
    if (target.kind === "proposal-inbox") {
      for (const item of items) {
        const compiled = compileTarget(target, [item], config, _options.workspace); diagnostics.push(...compiled.diagnostics);
        targets.push(planTarget(target, compiled, { home: _options.home, projects }));
      }
      continue;
    }
    const compiled = compileTarget(target, items, config, _options.workspace); diagnostics.push(...compiled.diagnostics);
    targets.push(planTarget(target, compiled, { home: _options.home, projects, agentRecords }));
  }
  const byPath = new Map<string, number[]>(); targets.forEach((target, index) => { const list = byPath.get(target.path) ?? []; list.push(index); byPath.set(target.path, list); });
  for (const indexes of byPath.values()) if (indexes.length > 1) for (const index of indexes) targets[index] = { ...targets[index]!, action: "refused", reason: "duplicate-path", refused: targets[index]!.refused + 1 };
  return { targets, diagnostics };
}

export function applyPlan(_plan: PropagationPlan, _fs?: Partial<FsPort>): PropagationReceipt {
  const written: string[] = [];
  for (const target of _plan.targets) written.push(...applyTarget(target, _fs));
  return { ..._plan, written };
}

function agentDefinitions(bytes: readonly string[]): ReadonlyMap<string, Readonly<Record<string, string>>> {
  const records = new Map<string, Readonly<Record<string, string>>>();
  for (const source of bytes) {
    if (!/^\{<record: agent$/m.test(source) || !/^schema: svrn\/agent@1$/m.test(source)) continue;
    const fields: Record<string, string> = {};
    for (const line of source.replace(/^\{</, "").replace(/>}$/, "").split(/\r?\n/)) { const colon = line.indexOf(":"); if (colon > 0) fields[line.slice(0, colon).trim()] = line.slice(colon + 1).trim(); }
    if ((fields["name"] ?? "") !== "") records.set(fields["name"]!, fields);
  }
  return records;
}
