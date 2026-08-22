import { basename, join } from "node:path";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { applyRuling } from "./core/ruling.js";
import { initializeConfig, parseConfig } from "./core/config.js";
import { scanDecisions } from "./core/scan.js";
import { scanSources } from "./core/sources.js";
import { applyPlan, planPropagation } from "./core/propagate.js";
import { upgradeRegistry } from "./core/registry-upgrade.js";

export function runCli(_argv: readonly string[], _io?: { out(text: string): void; err(text: string): void }): number | Promise<number> {
  const io = _io ?? { out: (text: string) => process.stdout.write(text), err: (text: string) => process.stderr.write(text) };
  const json = _argv.includes("--json");
  const output = (value: unknown): void => io.out(json ? `${JSON.stringify(sorted(value), null, 2)}\n` : `${human(value)}\n`);
  const workspace = flag(_argv, "--workspace");
  if (workspace === null) { io.err("usage: --workspace <dir> is required\n"); return 64; }
  try {
    const [verb, sub, third] = _argv;
    if (verb === "decisions") {
      const loaded = loadConfig(workspace, workspace); if (loaded.config === null) { output(loaded.diagnostics); return 1; }
      const scan = scanDecisions(workspace, loaded.config.decisions.projects.filter(existsSync)); const open = scan.records.filter((record) => record.status === "open"); output(open); return scan.diagnostics.length === 0 ? 0 : 1;
    }
    if (verb === "decide") {
      if (sub === undefined || third === undefined || !["yes", "no", "alternative", "answer"].includes(third)) return 64;
      const loaded = loadConfig(workspace, workspace); if (loaded.config === null) { output(loaded.diagnostics); return 1; }
      const scan = scanDecisions(workspace, loaded.config.decisions.projects.filter(existsSync)); const record = scan.records.find((entry) => entry.id === sub);
      if (record === undefined) { output({ class: "not-open", id: sub }); return 2; }
      const date = flag(_argv, "--date") ?? new Date().toISOString().slice(0, 10); const words = flag(_argv, "--words") ?? "";
      const text = readFileSync(record.path, "utf8"); const result = applyRuling({ text, record, verdict: third as "yes" | "no" | "alternative" | "answer", words, decider: loaded.config.decider, date, format: loaded.config.decisions.format, trusted: true });
      output(result); if (!result.ok) return 2; atomic(record.path, result.text); return 0;
    }
    if (verb === "propagate") {
      const home = flag(_argv, "--home"); if (home === null) return 64;
      const plan = planPropagation({ workspace, home }); const result = _argv.includes("--dry-run") ? plan : applyPlan(plan); output(result);
      return plan.targets.some((target) => target.action === "refused") ? 2 : plan.diagnostics.length > 0 ? 1 : 0;
    }
    if (verb === "compile") {
      const targetId = flag(_argv, "--target"); if (targetId === null) return 64;
      const plan = planPropagation({ workspace, home: workspace }); const target = plan.targets.find((entry) => entry.id === targetId || entry.id.startsWith(`${targetId}/`));
      if (target === undefined) { output({ class: "unknown-target", target: targetId }); return 2; }
      const out = flag(_argv, "--out"); if (out !== null && target.text !== undefined) { mkdirSync(out, { recursive: true }); writeFileSync(join(out, basename(target.path)), target.text, "utf8"); }
      output(target); return target.action === "refused" ? 2 : 0;
    }
    if (verb === "config" && sub === "init") { output(initializeConfig(workspace)); return 0; }
    if (verb === "config" && sub === "check") { const loaded = loadConfig(workspace, workspace); output(loaded); return loaded.diagnostics.length === 0 ? 0 : 1; }
    if (verb === "registry" && sub === "upgrade") {
      const path = join(workspace, "renown-registry.json"); const before = readFileSync(path, "utf8"); const scan = scanSources(workspace);
      const modifiers = scan.sources.flatMap((source) => source.written.flatMap((rag) => rag.modifier === null ? [] : [{ name: rag.name, value: rag.modifier, path: source.documentPath, startByte: source.startByte, endByte: source.endByte }]));
      const result = upgradeRegistry(before, modifiers); if (!_argv.includes("--dry-run") && result.changed) atomic(path, result.text); output(result); return result.diagnostics.length === 0 ? 0 : 1;
    }
    if (verb === "check") {
      const home = flag(_argv, "--home"); if (home === null) return 64; const loaded = loadConfig(workspace, home); const plan = loaded.config === null ? { diagnostics: [], targets: [] } : planPropagation({ workspace, home, config: loaded.config });
      const diagnostics = [...loaded.diagnostics, ...plan.diagnostics]; output({ diagnostics, targets: plan.targets }); return diagnostics.length === 0 ? 0 : 1;
    }
    return 64;
  } catch (error) { io.err(`${error instanceof Error ? error.message : String(error)}\n`); return 1; }
}

function flag(argv: readonly string[], name: string): string | null { const index = argv.indexOf(name); return index >= 0 && argv[index + 1] !== undefined ? argv[index + 1]! : null; }
function loadConfig(workspace: string, home: string) { try { return parseConfig(readFileSync(join(workspace, "svrn", "config.rn"), "utf8"), home); } catch (error) { return { config: null, diagnostics: [{ class: "empty-config" as const, message: String(error) }] }; } }
function atomic(path: string, text: string): void { const temporary = `${path}.svrn-tmp`; writeFileSync(temporary, text, "utf8"); renameSync(temporary, path); }
function sorted(value: unknown): unknown { if (Array.isArray(value)) return value.map(sorted); if (typeof value === "object" && value !== null) return Object.fromEntries(Object.entries(value).sort(([left], [right]) => left.localeCompare(right)).map(([key, item]) => [key, sorted(item)])); return value; }
function human(value: unknown): string { return typeof value === "string" ? value : JSON.stringify(sorted(value)); }

if (import.meta.main) Promise.resolve(runCli(process.argv.slice(2))).then((code) => { process.exitCode = code; });
