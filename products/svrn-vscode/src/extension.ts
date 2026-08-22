import { realHost, type HostApi } from "./host.js";
import { basename, join, relative } from "node:path";
import { lstatSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { parseConfig, initializeConfig, type SvrnConfig } from "./core/config.js";
import { scanDecisions } from "./core/scan.js";
import { scanSources, sourcesFromText } from "./core/sources.js";
import { planPropagation, applyPlan } from "./core/propagate.js";
import { applyRuling } from "./core/ruling.js";
import { upgradeRegistry } from "./core/registry-upgrade.js";
import { decisionNodes } from "./decisions-view.js";
import type { DecisionNode } from "./decisions-view.js";
import { propagationNodes } from "./propagation-view.js";

export interface SvrnExtension {
  queue(): readonly unknown[];
  propagate(dryRun: boolean): Promise<unknown>;
  config(): unknown;
}

export async function activate(_context: { subscriptions: { push(...items: unknown[]): unknown } }, _host: HostApi = realHost()): Promise<SvrnExtension> {
  const explicit = _host.readSetting("svrn.workspace").trim();
  const workspace = explicit !== "" ? explicit : discoverWorkspace(_host.workspaceFolders);
  if (workspace === null) {
    await _host.showWarning("SVRN: no workspace with svrn/config.rn or renown-registry.json was found.");
    const inert: SvrnExtension = { queue: () => [], propagate: async () => ({ targets: [], diagnostics: [] }), config: () => null };
    for (const id of COMMAND_IDS) _context.subscriptions.push(_host.registerCommand(id, () => undefined));
    _context.subscriptions.push(_host.registerTree("svrn.decisions", { getTreeItem: (element: DecisionNode) => element, getChildren: () => decisionNodes([], "three-way") }));
    _context.subscriptions.push(_host.registerTree("svrn.propagation", { getTreeItem: (element: unknown) => element, getChildren: () => propagationNodes(null) }));
    return inert;
  }
  const home = _host.home ?? workspace;
  const load = (): SvrnConfig | null => {
    try { return parseConfig(readFileSync(join(workspace, "svrn", "config.rn"), "utf8"), home).config; } catch { return null; }
  };
  let current = load();
  const queue = () => current === null ? [] : scanDecisions(workspace, current.decisions.projects).records;
  const decisionChanges = _host.createTreeChangeEmitter("svrn.decisions"); const propagationChanges = _host.createTreeChangeEmitter("svrn.propagation"); const status = _host.createStatusBarItem();
  status.command = "svrn.refresh"; status.show(); _context.subscriptions.push(decisionChanges, propagationChanges, status);
  let refreshSurface: () => Promise<void> = async () => {};
  const propagate = async (dryRun: boolean): Promise<unknown> => {
    current = load();
    if (current === null) return { targets: [], diagnostics: [{ class: "empty-config", message: "SVRN config is absent" }] };
    if (!dryRun && !_host.trusted) return { targets: [], diagnostics: [{ class: "untrusted", message: "workspace is untrusted" }] };
    const plan = planPropagation({ workspace, home, projects: current.decisions.projects, config: current });
    if (dryRun) return plan;
    const receipt = applyPlan(plan); await refreshSurface(); return receipt;
  };
  const upgrade = (): unknown => {
    if (!_host.trusted) return { changed: false, diagnostics: [{ class: "untrusted", message: "workspace is untrusted" }] };
    if (current?.registry.continuousAssessment !== "on") return { changed: false };
    const path = join(workspace, "renown-registry.json");
    let before: string; try { before = readFileSync(path, "utf8"); } catch { before = "{}\n"; }
    const occurrences = scanSources(workspace).sources.flatMap((source) => source.written.flatMap((rag) => rag.modifier === null ? [] : [{ name: rag.name, value: rag.modifier, path: source.documentPath, startByte: source.startByte, endByte: source.endByte }]));
    const result = upgradeRegistry(before, occurrences);
    if (result.changed) { const temporary = `${path}.svrn-tmp`; writeFileSync(temporary, result.text, "utf8"); renameSync(temporary, path); }
    return result;
  };
  if (_host.trusted && current?.registry.continuousAssessment === "on") upgrade();
  const decide = async (verdict: "yes" | "no" | "alternative", candidate?: unknown): Promise<unknown> => {
    if (!_host.trusted) return { ok: false, diagnostic: { class: "untrusted", message: "workspace is untrusted" } };
    const record = typeof candidate === "object" && candidate !== null && "id" in candidate ? candidate as ReturnType<typeof scanDecisions>["records"][number] : queue().find((entry) => entry.status === "open");
    if (record === undefined) return { ok: false, diagnostic: { class: "not-open", message: "no open decision" } };
    const free = current?.decisions.format === "free";
    const needsWords = verdict === "alternative" || free;
    const words = needsWords ? await _host.input(free ? "Answer" : "Propose an alternative") : "";
    if (needsWords && words === undefined) return { ok: false, diagnostic: { class: "empty-alternative", message: "answer cancelled" } };
    const text = readFileSync(record.path, "utf8");
    const result = applyRuling({ text, record, verdict: free ? "answer" : verdict, words: words ?? "", decider: current?.decider ?? "Sarthak", date: _host.today?.() ?? new Date().toISOString().slice(0, 10), format: current?.decisions.format ?? "three-way", trusted: _host.trusted });
    if (result.ok) { writeFileSync(record.path, result.text, "utf8"); await refreshSurface(); }
    return result;
  };
  const openDecision = (value: unknown): PromiseLike<void> | undefined => {
    if (typeof value === "string") return _host.showTextDocument(value);
    if (typeof value !== "object" || value === null || !("path" in value) || typeof value.path !== "string") return undefined;
    return _host.showTextDocument(value.path, "startByte" in value && typeof value.startByte === "number" ? value.startByte : undefined);
  };
  refreshSurface = async () => {
    current = load(); decisionChanges.fire(); propagationChanges.fire();
    const records = queue(); const plan = current === null ? { targets: [], diagnostics: [] } : planPropagation({ workspace, home, projects: current.decisions.projects, config: current });
    const refused = plan.targets.reduce((sum, target) => sum + target.refused, 0);
    const pending = plan.targets.reduce((sum, target) => sum + (target.action === "create" || target.action === "update" || target.action === "delete" ? 1 : 0)
      + (target.brief?.action === "create" || target.brief?.action === "update" || target.brief?.action === "delete" ? 1 : 0)
      + (target.ledger?.action === "create" || target.ledger?.action === "update" ? 1 : 0), 0);
    status.text = `SVRN: ${String(records.filter((record) => record.status === "open").length)} open · ${refused > 0 ? `${String(refused)} refused` : pending > 0 ? `${String(pending)} pending` : "in sync"}`;
  };
  const commands: Readonly<Record<string, (...args: unknown[]) => unknown>> = {
    "svrn.decide.yes": (record) => decide("yes", record),
    "svrn.decide.no": (record) => decide("no", record),
    "svrn.decide.alternative": (record) => decide("alternative", record),
    "svrn.openDecision": openDecision,
    "svrn.propagateNow": () => propagate(false),
    "svrn.saveAndPropagate": async () => { if (!_host.trusted) return { diagnostics: [{ class: "untrusted", message: "workspace is untrusted" }] }; await _host.saveActive(); return propagate(false); },
    "svrn.showPropagationPlan": () => propagate(true),
    "svrn.initializeConfig": () => _host.trusted ? initializeConfig(workspace) : { diagnostics: [{ class: "untrusted", message: "workspace is untrusted" }] },
    "svrn.upgradeRegistry": async () => { const result = upgrade(); await refreshSurface(); return result; },
    "svrn.refresh": async () => { await refreshSurface(); return queue(); },
  };
  for (const [id, handler] of Object.entries(commands)) _context.subscriptions.push(_host.registerCommand(id, handler));
  _context.subscriptions.push(_host.registerTree("svrn.decisions", { onDidChangeTreeData: decisionChanges.event, getTreeItem: (element: DecisionNode) => element, getChildren: (element?: DecisionNode) => element?.children ?? decisionNodes(queue(), current?.decisions.format ?? "three-way") }));
  _context.subscriptions.push(_host.registerTree("svrn.propagation", { onDidChangeTreeData: propagationChanges.event, getTreeItem: (element: unknown) => element, getChildren: async () => propagationNodes(await propagate(true) as ReturnType<typeof planPropagation>) }));
  _context.subscriptions.push(_host.onDidSave(async (document) => {
    if (!_host.trusted || current === null || current.propagation.onSave === "never" || !inside(workspace, document.path) || (!document.path.endsWith(".rn") && !document.path.endsWith(".rnd"))) return;
    const actionCount = sourcesFromText(document.text, document.path).sources.flatMap((source) => source.written).filter((rag) => current!.effects.has(rag.name)).length;
    if (actionCount === 0) return;
    if (current.propagation.onSave === "always") { await propagate(false); return; }
    const answer = await _host.showInformation(`SVRN: ${String(actionCount)} action rags in ${basename(document.path)}. Propagate now?`, "Propagate", "Not now");
    if (answer === "Propagate") await propagate(false);
  }));
  await refreshSurface();
  return { queue, propagate, config: () => current === null ? null : { workspace, ...current } };
}

const COMMAND_IDS = [
  "svrn.decide.yes", "svrn.decide.no", "svrn.decide.alternative", "svrn.openDecision", "svrn.propagateNow",
  "svrn.saveAndPropagate", "svrn.showPropagationPlan", "svrn.initializeConfig", "svrn.upgradeRegistry", "svrn.refresh",
] as const;

function exists(path: string): boolean { try { lstatSync(path); return true; } catch { return false; } }
function discoverWorkspace(folders: readonly string[]): string | null {
  return folders.find((folder) => exists(join(folder, "svrn", "config.rn")))
    ?? folders.find((folder) => basename(folder).startsWith("SVRN-"))
    ?? folders.find((folder) => exists(join(folder, "renown-registry.json")))
    ?? null;
}
function inside(root: string, path: string): boolean { const value = relative(root, path); return value === "" || (!value.startsWith("..") && !value.startsWith("/")); }
