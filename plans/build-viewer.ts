#!/usr/bin/env bun
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const DEFAULT_REPO_ROOT = resolve(HERE, "..");
const DEFAULT_PLANS_DIR = HERE;
const DEFAULT_OUTPUT = join(HERE, "viewer.html");
const RENOWN_CLI = join(DEFAULT_REPO_ROOT, "packages/renown-index/src/cli.ts");
const SCRIPT_CLOSE = /<\/script/i;

export interface ParsedRecord {
  readonly type: string;
  readonly fields: Readonly<Record<string, string>>;
  readonly rags: readonly string[];
  readonly raw: string;
  readonly startLine: number;
}

export interface PlanDocument {
  readonly path: string;
  readonly absolutePath: string;
  readonly source: string;
  readonly title: string;
  readonly id: string;
  readonly isDefault: boolean;
  readonly plan: ParsedRecord;
  readonly records: readonly ParsedRecord[];
}

export interface CollectPlanOptions {
  readonly repoRoot?: string;
  readonly validate?: (path: string) => void;
}

export interface GenerateViewerOptions extends CollectPlanOptions {
  readonly plansDir?: string;
  readonly outputPath?: string;
}

function portablePath(path: string): string {
  return path.split(sep).join("/");
}

function maskMarkdownCode(source: string): string {
  const lines = source.split(/(?<=\n)/);
  let fence: { marker: string; length: number } | null = null;
  return lines.map((line) => {
    const body = line.endsWith("\n") ? line.slice(0, -1) : line;
    const newline = line.endsWith("\n") ? "\n" : "";
    if (fence !== null) {
      const close = /^ {0,3}(`+|~+)[ \t]*\r?$/.exec(body);
      const masked = " ".repeat(body.length) + newline;
      if (close?.[1]?.startsWith(fence.marker) && close[1].length >= fence.length) fence = null;
      return masked;
    }
    const open = /^ {0,3}(`{3,}|~{3,})/.exec(body);
    if (open?.[1] !== undefined) {
      fence = { marker: open[1][0] as string, length: open[1].length };
      return " ".repeat(body.length) + newline;
    }
    const chars = body.split("");
    for (let index = 0; index < body.length;) {
      if (body[index] !== "`") {
        index += 1;
        continue;
      }
      let width = 1;
      while (body[index + width] === "`") width += 1;
      const delimiter = "`".repeat(width);
      const closeAt = body.indexOf(delimiter, index + width);
      const end = closeAt === -1 ? index + width : closeAt + width;
      for (let cursor = index; cursor < end; cursor += 1) chars[cursor] = " ";
      index = end;
    }
    return chars.join("") + newline;
  }).join("");
}

function topLevelSequenceSources(source: string, path: string): readonly { raw: string; startLine: number }[] {
  const mask = maskMarkdownCode(source);
  const sequences: { raw: string; startLine: number }[] = [];
  let depth = 0;
  let start = -1;
  for (let index = 0; index < mask.length - 1; index += 1) {
    const pair = mask.slice(index, index + 2);
    if (pair === "{<") {
      if (depth === 0) start = index;
      depth += 1;
      index += 1;
      continue;
    }
    if (pair === ">}" && depth > 0) {
      depth -= 1;
      if (depth === 0 && start >= 0) {
        sequences.push({
          raw: source.slice(start, index + 2),
          startLine: source.slice(0, start).split("\n").length,
        });
        start = -1;
      }
      index += 1;
    }
  }
  if (depth !== 0) throw new Error("plans/build-viewer: " + path + " contains an unclosed Renown sequence");
  return sequences;
}

function parseRecordSource(raw: string, startLine: number): ParsedRecord | null {
  if (!raw.startsWith("{<") || !raw.endsWith(">}")) return null;
  const body = raw.slice(2, -2);
  const lines = body.split(/\r?\n/);
  const first = lines.findIndex((line) => line.trim().length > 0);
  if (first === -1) return null;
  const recordMatch = /^\s*record\s*:\s*([a-z][a-z0-9-]*)\s*$/.exec(lines[first] ?? "");
  if (recordMatch === null || recordMatch[1] === undefined) return null;

  const fields: Record<string, string> = {};
  let active: string | null = null;
  for (let index = first + 1; index < lines.length; index += 1) {
    const line = lines[index] ?? "";
    if (/^\s*\^/.test(line)) {
      active = null;
      continue;
    }
    const field = /^\s*([a-z][a-z0-9-]*)\s*:\s*(.*)$/.exec(line);
    if (field !== null && field[1] !== undefined) {
      active = field[1];
      fields[active] = (field[2] ?? "").trim();
      continue;
    }
    const continuation = line.trim();
    if (active !== null && continuation.length > 0) {
      fields[active] = (fields[active] + " " + continuation).trim();
    }
  }

  const ragSet = new Set<string>();
  const ragPattern = /(?:^|\s)\^([A-Za-z][A-Za-z0-9]*(?:[-_][A-Za-z0-9]+)*)/g;
  for (const match of body.matchAll(ragPattern)) {
    if (match[1] !== undefined) ragSet.add(match[1]);
  }

  return {
    type: recordMatch[1],
    fields,
    rags: [...ragSet].sort(),
    raw,
    startLine,
  };
}

export function parseRecords(source: string, path = "memory.rn"): readonly ParsedRecord[] {
  return topLevelSequenceSources(source, path)
    .map((sequence) => parseRecordSource(sequence.raw, sequence.startLine))
    .filter((record): record is ParsedRecord => record !== null);
}

export function validateRenownFile(path: string, repoRoot = DEFAULT_REPO_ROOT): void {
  const result = spawnSync(process.execPath, [RENOWN_CLI, "check", path, "--json"], {
    cwd: repoRoot,
    encoding: "utf8",
  });
  if (result.status !== 0) {
    const detail = (result.stderr || result.stdout || "unknown Renown CLI failure").trim();
    throw new Error("plans/build-viewer: Renown validation failed for " + path + ": " + detail);
  }
}

function recursiveRnFiles(root: string): readonly string[] {
  if (!existsSync(root)) return [];
  const files: string[] = [];
  const visit = (dir: string): void => {
    const entries = readdirSync(dir, { withFileTypes: true })
      .sort((a, b) => a.name.localeCompare(b.name, "en"));
    for (const entry of entries) {
      const path = join(dir, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) visit(path);
      else if (entry.isFile() && entry.name.endsWith(".rn")) files.push(path);
    }
  };
  visit(root);
  return files.sort((a, b) => portablePath(a).localeCompare(portablePath(b), "en"));
}

function derivedId(path: string): string {
  return path
    .replace(/\.rn$/i, "")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase();
}

function heading(source: string, fallback: string): string {
  const match = /^#\s+(.+)$/m.exec(source);
  return match?.[1]?.trim() || fallback;
}

export function collectPlans(plansDir = DEFAULT_PLANS_DIR, options: CollectPlanOptions = {}): readonly PlanDocument[] {
  const repoRoot = resolve(options.repoRoot ?? dirname(plansDir));
  const validate = options.validate ?? ((path: string) => validateRenownFile(path, repoRoot));
  const plans: PlanDocument[] = [];

  for (const absolutePath of recursiveRnFiles(resolve(plansDir))) {
    const path = portablePath(relative(repoRoot, absolutePath));
    const source = readFileSync(absolutePath, "utf8");
    const records = parseRecords(source, path);
    const plan = records.find(
      (record) => record.type === "plan" && record.fields.schema === "soverain/plan@1",
    );
    if (plan === undefined) continue;
    validate(absolutePath);
    plans.push({
      path,
      absolutePath,
      source,
      title: plan.fields.title || heading(source, path),
      id: plan.fields.id || derivedId(path),
      isDefault: plan.fields["viewer-default"] === "true",
      plan,
      records,
    });
  }

  return plans.sort((a, b) => a.path.localeCompare(b.path, "en"));
}

function dependencyIds(value: string | undefined): readonly string[] {
  if (value === undefined || value.trim() === "" || value.trim().toLowerCase() === "none") return [];
  return value
    .split(/\s*[|,]\s*/)
    .map((part) => part.trim())
    .filter((part) => /^[A-Za-z][A-Za-z0-9.-]*$/.test(part));
}

// A `plan-close` record closes the `plan` record it shares a file with, and the corpus
// writes it under that plan's own id (plans/PLAN_soverain-mesh_20260903.rn). That pairing
// is the convention, not a collision: the close record is the same plan, later. Every other
// record type still owns its id exclusively, and a plan closes exactly once — a SECOND
// close record under the same id is a duplicate like any other and still throws.
const CLOSE_RECORD_TYPES = new Set(["plan-close"]);

function validateRecordIds(plan: PlanDocument): void {
  const seen = new Map<string, ParsedRecord>();
  const closes = new Map<string, ParsedRecord>();
  for (const record of plan.records) {
    const id = record.fields.id;
    if (id === undefined || id === "") continue;
    if (CLOSE_RECORD_TYPES.has(record.type) && id === plan.id) {
      const priorClose = closes.get(id);
      if (priorClose === undefined) {
        closes.set(id, record);
        continue;
      }
      throw new Error(
        "plans/build-viewer: duplicate record id " + id + " in " + plan.path +
        " at lines " + String(priorClose.startLine) + " and " + String(record.startLine),
      );
    }
    const prior = seen.get(id);
    if (prior !== undefined) {
      throw new Error(
        "plans/build-viewer: duplicate record id " + id + " in " + plan.path +
        " at lines " + String(prior.startLine) + " and " + String(record.startLine),
      );
    }
    seen.set(id, record);
  }
}

function validateDependencyGraph(plan: PlanDocument): void {
  const tasks = plan.records.filter((record) => record.type === "task" && record.fields.id !== undefined);
  const taskIds = new Set(tasks.map((record) => record.fields.id as string));
  const edges = new Map<string, readonly string[]>();
  for (const task of tasks) {
    const id = task.fields.id as string;
    edges.set(id, dependencyIds(task.fields["depends-on"]).filter((dependency) => taskIds.has(dependency)));
  }

  const visiting = new Set<string>();
  const visited = new Set<string>();
  const stack: string[] = [];
  const visit = (id: string): void => {
    if (visited.has(id)) return;
    if (visiting.has(id)) {
      const start = stack.indexOf(id);
      const cycle = [...stack.slice(start), id].join(" -> ");
      throw new Error("plans/build-viewer: dependency cycle in " + plan.path + ": " + cycle);
    }
    visiting.add(id);
    stack.push(id);
    for (const dependency of edges.get(id) ?? []) visit(dependency);
    stack.pop();
    visiting.delete(id);
    visited.add(id);
  };
  for (const id of taskIds) visit(id);
}

export function validatePlanSet(plans: readonly PlanDocument[]): void {
  const defaults = plans.filter((plan) => plan.isDefault);
  if (defaults.length > 1) {
    throw new Error(
      "plans/build-viewer: multiple viewer defaults: " + defaults.map((plan) => plan.path).join(", "),
    );
  }
  const planIds = new Set<string>();
  for (const plan of plans) {
    if (planIds.has(plan.id)) throw new Error("plans/build-viewer: duplicate plan id " + plan.id);
    planIds.add(plan.id);
    validateRecordIds(plan);
    validateDependencyGraph(plan);
    if (SCRIPT_CLOSE.test(plan.source)) {
      throw new Error(
        "plans/build-viewer: " + plan.path + " contains a case-insensitive </script payload and cannot be embedded verbatim",
      );
    }
  }
}

function escapeAttribute(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}

function scriptJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

export function renderRenownBlock(plan: PlanDocument, index: number): string {
  if (SCRIPT_CLOSE.test(plan.source)) {
    throw new Error("plans/build-viewer: " + plan.path + " contains a case-insensitive </script payload");
  }
  return (
    '<script type="text/renown" data-plan-index="' + String(index) + '" data-path="' +
    escapeAttribute(plan.path) + '">' + plan.source + "</script>"
  );
}

const TEMPLATE = String.raw`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>Soverain2 State to Target</title>
<style>
:root{
  color-scheme:light;
  --ground:#f3f0e8;
  --surface:#fbfaf6;
  --surface-2:#ebe7dc;
  --ink:#18201d;
  --muted:#5d6862;
  --line:#c9c6bb;
  --strong:#25342e;
  --accent:#086b61;
  --accent-soft:#d5ebe6;
  --warn:#8b4b16;
  --warn-soft:#f5dfca;
  --danger:#973e43;
  --danger-soft:#f1d9dc;
  --good:#27623b;
  --good-soft:#dcebdd;
  --shadow:0 14px 38px rgba(26,35,31,.09);
  --mono:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,"Liberation Mono",monospace;
  --sans:ui-sans-serif,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;
}
:root[data-theme="dark"]{
  color-scheme:dark;
  --ground:#111715;
  --surface:#18201d;
  --surface-2:#222c28;
  --ink:#edf2ee;
  --muted:#a9b5af;
  --line:#39453f;
  --strong:#d7e2dc;
  --accent:#77d5c7;
  --accent-soft:#173b35;
  --warn:#efb16f;
  --warn-soft:#432d1d;
  --danger:#f1a2a7;
  --danger-soft:#49252a;
  --good:#94d4a4;
  --good-soft:#203b29;
  --shadow:0 16px 42px rgba(0,0,0,.28);
}
@media (prefers-color-scheme:dark){
  :root:not([data-theme="light"]){
    color-scheme:dark;
    --ground:#111715;--surface:#18201d;--surface-2:#222c28;--ink:#edf2ee;--muted:#a9b5af;
    --line:#39453f;--strong:#d7e2dc;--accent:#77d5c7;--accent-soft:#173b35;
    --warn:#efb16f;--warn-soft:#432d1d;--danger:#f1a2a7;--danger-soft:#49252a;
    --good:#94d4a4;--good-soft:#203b29;--shadow:0 16px 42px rgba(0,0,0,.28);
  }
}
*{box-sizing:border-box}
html{scroll-behavior:smooth}
body{margin:0;background:var(--ground);color:var(--ink);font-family:var(--sans);line-height:1.5}
button,input,select{font:inherit;color:inherit}
button,select,input{border:1px solid var(--line);background:var(--surface)}
button{cursor:pointer}
button:hover{border-color:var(--accent)}
:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
.skip{position:fixed;left:1rem;top:-5rem;background:var(--strong);color:var(--ground);padding:.6rem 1rem;z-index:100}
.skip:focus{top:1rem}
.topbar{position:sticky;top:0;z-index:20;border-bottom:1px solid var(--line);background:color-mix(in srgb,var(--ground) 94%,transparent);backdrop-filter:blur(14px)}
.topbar-inner{max-width:94rem;margin:auto;padding:.75rem 1.25rem;display:grid;grid-template-columns:minmax(15rem,1fr) auto;gap:.75rem 1rem;align-items:center}
.brand{display:flex;align-items:baseline;gap:.7rem;min-width:0}
.brand strong{font-size:1rem;letter-spacing:.01em}
.brand span{font:700 .68rem var(--mono);text-transform:uppercase;letter-spacing:.1em;color:var(--muted)}
.controls{display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:.45rem}
.controls label,.control-label{font:700 .67rem var(--mono);text-transform:uppercase;letter-spacing:.08em;color:var(--muted)}
.controls select,.controls input,.controls button{min-height:2.25rem;border-radius:.35rem;padding:.35rem .55rem}
#plan-select{max-width:22rem}
#search{width:min(19rem,34vw)}
.file-button{display:inline-flex;align-items:center;border:1px solid var(--line);border-radius:.35rem;padding:.35rem .65rem;min-height:2.25rem;background:var(--surface);cursor:pointer}
#file-input{position:absolute;width:1px;height:1px;opacity:0;overflow:hidden}
.theme-buttons{display:flex}
.theme-buttons button{border-radius:0;margin-left:-1px}
.theme-buttons button:first-child{border-radius:.35rem 0 0 .35rem;margin-left:0}
.theme-buttons button:last-child{border-radius:0 .35rem .35rem 0}
.theme-buttons button[aria-pressed="true"],.view-tabs button[aria-selected="true"]{background:var(--strong);color:var(--ground);border-color:var(--strong)}
.shell{max-width:94rem;margin:auto;display:grid;grid-template-columns:14rem minmax(0,1fr);gap:1.5rem;padding:1.4rem 1.25rem 4rem}
.rail{position:sticky;top:5rem;align-self:start;max-height:calc(100vh - 6rem);overflow:auto}
.rail h2{font:700 .68rem var(--mono);letter-spacing:.12em;text-transform:uppercase;color:var(--muted);margin:.25rem 0 .55rem}
.view-tabs,.outline{display:grid;gap:.28rem}
.view-tabs button,.outline button{width:100%;text-align:left;border:0;border-left:3px solid transparent;background:transparent;padding:.42rem .55rem;border-radius:0}
.outline button{font-size:.78rem;color:var(--muted)}
.outline button:hover,.view-tabs button:hover{border-left-color:var(--accent);background:var(--surface)}
.rail-rule{height:1px;background:var(--line);margin:1rem 0}
.main{min-width:0}
.hero{background:var(--surface);border:1px solid var(--line);box-shadow:var(--shadow);padding:clamp(1.2rem,3vw,2.3rem);margin-bottom:1rem}
.eyebrow{font:700 .7rem var(--mono);text-transform:uppercase;letter-spacing:.12em;color:var(--accent);margin:0 0 .6rem}
h1{font-size:clamp(1.8rem,4vw,3.5rem);line-height:1.02;letter-spacing:-.035em;margin:0;max-width:20ch}
.hero-summary{max-width:75ch;color:var(--muted);margin:.9rem 0 0}
.snapshot-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:.6rem;margin-top:1.3rem}
.snapshot{border-top:2px solid var(--strong);padding-top:.55rem;min-width:0}
.snapshot b{display:block;font:700 .68rem var(--mono);text-transform:uppercase;letter-spacing:.06em;color:var(--muted)}
.snapshot span{display:block;margin-top:.25rem;overflow-wrap:anywhere}
.view-toolbar{display:flex;flex-wrap:wrap;gap:.65rem;align-items:center;margin:1rem 0;padding:.7rem;background:var(--surface);border:1px solid var(--line)}
.view-toolbar label{display:flex;align-items:center;gap:.35rem;font-size:.8rem}
.view-toolbar select{min-height:2rem;padding:.25rem .4rem}
.view-toolbar input{accent-color:var(--accent)}
.section{margin:1.1rem 0 2rem}
.section-heading{display:flex;justify-content:space-between;align-items:baseline;gap:1rem;border-bottom:2px solid var(--strong);padding-bottom:.45rem;margin-bottom:.75rem}
.section-heading h2{font-size:1.15rem;margin:0}
.count{font:700 .7rem var(--mono);color:var(--muted)}
.card-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(18rem,1fr));gap:.75rem}
.card{background:var(--surface);border:1px solid var(--line);padding:1rem;min-width:0}
.card h3{font-size:1rem;margin:0 0 .4rem}
.card p{margin:.3rem 0;color:var(--muted)}
.record-id{font:700 .66rem var(--mono);letter-spacing:.06em;color:var(--accent);overflow-wrap:anywhere}
.field-list{display:grid;grid-template-columns:minmax(6rem,auto) minmax(0,1fr);gap:.35rem .75rem;margin:.7rem 0 0}
.field-list dt{font:700 .67rem var(--mono);text-transform:uppercase;color:var(--muted)}
.field-list dd{margin:0;overflow-wrap:anywhere}
.chips{display:flex;flex-wrap:wrap;gap:.3rem;margin-top:.65rem}
.chip{font:700 .64rem var(--mono);padding:.18rem .4rem;border:1px solid var(--line);background:var(--surface-2);border-radius:999px}
.chip.good{color:var(--good);background:var(--good-soft);border-color:color-mix(in srgb,var(--good) 45%,var(--line))}
.chip.warn{color:var(--warn);background:var(--warn-soft);border-color:color-mix(in srgb,var(--warn) 45%,var(--line))}
.chip.danger{color:var(--danger);background:var(--danger-soft);border-color:color-mix(in srgb,var(--danger) 45%,var(--line))}
.matrix-wrap{overflow:auto;border:1px solid var(--line);background:var(--surface)}
.matrix{width:100%;border-collapse:collapse;min-width:56rem}
.matrix th,.matrix td{padding:.65rem;border-bottom:1px solid var(--line);vertical-align:top;text-align:left}
.matrix th{font:700 .65rem var(--mono);text-transform:uppercase;letter-spacing:.05em;background:var(--surface-2);position:sticky;top:0}
.matrix td:first-child{font-weight:700;min-width:11rem}
.matrix td:not(:first-child){font-size:.78rem;min-width:8rem}
.state-yes{color:var(--good)}
.state-no{color:var(--muted)}
.pipeline{display:grid;grid-template-columns:repeat(auto-fit,minmax(13rem,1fr));gap:.75rem;counter-reset:stage}
.stage{counter-increment:stage;background:var(--surface);border:1px solid var(--line);padding:1rem;position:relative}
.stage:before{content:counter(stage,decimal-leading-zero);display:block;font:800 1.35rem var(--mono);color:var(--accent);margin-bottom:.5rem}
.stage h3{font-size:.95rem;margin:0 0 .4rem}
.phase{margin:1rem 0 1.5rem}
.phase-title{font:800 .72rem var(--mono);letter-spacing:.09em;text-transform:uppercase;color:var(--accent);margin:.5rem 0}
.task{background:var(--surface);border:1px solid var(--line);border-left:5px solid var(--accent);margin:.55rem 0;padding:1rem}
.task-head{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:.65rem;align-items:start}
.task-code{font:800 .72rem var(--mono);background:var(--accent-soft);color:var(--accent);padding:.25rem .4rem}
.task h3{margin:0;font-size:1rem}
.task details{margin-top:.75rem;border-top:1px solid var(--line);padding-top:.6rem}
.task summary{cursor:pointer;color:var(--accent);font-weight:700}
.dependency{font:700 .68rem var(--mono);color:var(--muted);overflow-wrap:anywhere}
.debt{border-left-color:var(--warn)}
.evidence{border-left-color:var(--good)}
.empty{padding:2rem;border:1px dashed var(--line);color:var(--muted);text-align:center;background:var(--surface)}
.raw{margin:0;background:#0f1513;color:#e7eee9;border:1px solid var(--line);padding:1rem;overflow:auto;max-height:72vh;font:12px/1.55 var(--mono);white-space:pre;tab-size:2}
.notice{padding:.65rem .8rem;background:var(--accent-soft);border-left:4px solid var(--accent);margin:.75rem 0;font-size:.85rem}
.hidden{display:none!important}
.drop-zone{position:fixed;inset:1rem;border:3px dashed var(--accent);background:color-mix(in srgb,var(--ground) 88%,transparent);z-index:80;display:none;place-items:center;font-size:clamp(1.3rem,4vw,3rem);font-weight:800;text-align:center;padding:2rem}
body.dragging .drop-zone{display:grid}
.status-live{position:fixed;right:1rem;bottom:1rem;max-width:28rem;background:var(--strong);color:var(--ground);padding:.65rem .85rem;box-shadow:var(--shadow);z-index:90}
@media (max-width:900px){
  .topbar-inner{grid-template-columns:1fr}.controls{justify-content:flex-start}.shell{grid-template-columns:1fr}.rail{position:static;max-height:none}.view-tabs{display:flex;overflow:auto}.view-tabs button{width:auto;white-space:nowrap;border-left:0;border-bottom:3px solid transparent}.outline,.rail h2:nth-of-type(2),.rail-rule{display:none}.snapshot-grid{grid-template-columns:repeat(2,minmax(0,1fr))}#search{width:min(100%,22rem)}
}
@media (max-width:560px){
  .topbar-inner,.shell{padding-left:.75rem;padding-right:.75rem}.controls{align-items:stretch}.controls>*{flex:1 1 auto}#plan-select,#search{width:100%;max-width:none}.snapshot-grid{grid-template-columns:1fr}.task-head{grid-template-columns:auto minmax(0,1fr)}.task-head .chip{grid-column:2}.card-grid{grid-template-columns:1fr}
}
@media (prefers-reduced-motion:reduce){html{scroll-behavior:auto}*,*:before,*:after{animation-duration:.01ms!important;transition-duration:.01ms!important}}
@media (forced-colors:active){.task,.card,.hero,.matrix-wrap{border:1px solid CanvasText}.task{border-left-width:5px}}
</style>
</head>
<body>
<a class="skip" href="#content">Skip to plan content</a>
<div class="drop-zone" aria-hidden="true">Drop a Renown plan to inspect it</div>
<header class="topbar">
  <div class="topbar-inner">
    <div class="brand"><strong>Soverain2</strong><span>state → target</span></div>
    <div class="controls" aria-label="Viewer controls">
      <label for="plan-select">Plan</label>
      <select id="plan-select" aria-label="Select embedded plan"></select>
      <label class="file-button" for="file-input">Open .rn</label>
      <input id="file-input" type="file" accept=".rn,text/plain">
      <input id="search" type="search" placeholder="Search records or ^rags" aria-label="Search current plan">
      <select id="rag-filter" aria-label="Filter by rag"><option value="">All rags</option></select>
      <div class="theme-buttons" aria-label="Color theme">
        <button type="button" data-theme-choice="auto" aria-pressed="true">Auto</button>
        <button type="button" data-theme-choice="light" aria-pressed="false">Light</button>
        <button type="button" data-theme-choice="dark" aria-pressed="false">Dark</button>
      </div>
    </div>
  </div>
</header>
<div class="shell">
  <aside class="rail" aria-label="Viewer navigation">
    <h2>Views</h2>
    <div class="view-tabs" role="tablist" aria-label="Plan views">
      <button type="button" role="tab" data-view="overview" aria-selected="true">Overview</button>
      <button type="button" role="tab" data-view="roadmap" aria-selected="false">Roadmap</button>
      <button type="button" role="tab" data-view="workflow" aria-selected="false">Workflow</button>
      <button type="button" role="tab" data-view="evidence" aria-selected="false">Evidence</button>
      <button type="button" role="tab" data-view="debt" aria-selected="false">Retrieval debt</button>
      <button type="button" role="tab" data-view="source" aria-selected="false">Raw source</button>
    </div>
    <div class="rail-rule"></div>
    <h2>Outline</h2>
    <nav class="outline" id="outline" aria-label="Current view outline"></nav>
  </aside>
  <main class="main" id="content" tabindex="-1"></main>
</div>
<div id="live" class="status-live hidden" role="status" aria-live="polite"></div>
<!--PLAN_BLOCKS-->
<script id="plan-metadata" type="application/json"><!--PLAN_METADATA--></script>
<script id="viewer-runtime">
(function(){
  "use strict";
  var metadata=JSON.parse(document.getElementById("plan-metadata").textContent||"[]");
  var blocks=Array.prototype.slice.call(document.querySelectorAll('script[type="text/renown"][data-plan-index]'));
  var plans=metadata.map(function(meta,index){
    var block=blocks.find(function(item){return Number(item.dataset.planIndex)===index;});
    return Object.assign({},meta,{source:block?block.textContent:"",dropped:false});
  });
  var selected=0;
  var view="overview";
  var search="";
  var rag="";
  var liveTimer=0;
  var content=document.getElementById("content");
  var planSelect=document.getElementById("plan-select");
  var searchInput=document.getElementById("search");
  var ragFilter=document.getElementById("rag-filter");
  var outline=document.getElementById("outline");
  var stateKeys=["built-main","built-candidate","proven-not-active","owed","deferred"];

  function node(tag,className,text){
    var item=document.createElement(tag);
    if(className)item.className=className;
    if(text!==undefined)item.textContent=text;
    return item;
  }
  function announce(message){
    var box=document.getElementById("live");
    box.textContent=message;box.classList.remove("hidden");
    window.clearTimeout(liveTimer);liveTimer=window.setTimeout(function(){box.classList.add("hidden");},2600);
  }
  function current(){return plans[selected];}
  function yes(value){return typeof value==="string"&&/^yes\b/i.test(value);}
  function none(value){return !value||/^(no|none)\b/i.test(value);}
  function titleFor(record){return record.fields.title||record.fields.name||record.fields.id||record.type;}
  function matches(record){
    var hay=(record.type+" "+Object.keys(record.fields).map(function(key){return key+" "+record.fields[key];}).join(" ")+" "+record.rags.join(" ")).toLowerCase();
    var searchPass=!search||hay.indexOf(search.toLowerCase())!==-1;
    var ragPass=!rag||record.rags.indexOf(rag)!==-1;
    return searchPass&&ragPass;
  }
  function recordsOf(type){return current().records.filter(function(record){return record.type===type&&matches(record);});}
  function addChip(parent,label,tone){parent.appendChild(node("span","chip"+(tone?" "+tone:""),label));}
  function fieldList(record,keys){
    var list=node("dl","field-list");
    keys.forEach(function(key){
      var value=record.fields[key];if(!value)return;
      list.appendChild(node("dt","",key));list.appendChild(node("dd","",value));
    });
    return list;
  }
  function section(title,countValue,id){
    var wrapper=node("section","section");wrapper.id=id;wrapper.dataset.outline=title;
    var head=node("div","section-heading");head.appendChild(node("h2","",title));
    if(countValue!==undefined)head.appendChild(node("span","count",String(countValue)));
    wrapper.appendChild(head);return wrapper;
  }
  function hero(){
    var plan=current();var fields=plan.plan.fields;var box=node("header","hero");
    box.dataset.outline="Plan";box.id="plan-summary";
    box.appendChild(node("p","eyebrow",plan.dropped?"Local file · not embedded":"Validated embedded plan"));
    box.appendChild(node("h1","",plan.title));
    box.appendChild(node("p","hero-summary",fields.scope||fields.subject||fields.governs||"Structured Renown plan"));
    var grid=node("div","snapshot-grid");
    [["Snapshot",fields["snapshot-commit"]||"not pinned"],["Observed",fields["observed-at"]||fields.authored||"not recorded"],["Status",fields.status||"not recorded"],["Authority",fields["authority-posture"]||fields.governs||"see source"]].forEach(function(pair){
      var cell=node("div","snapshot");cell.appendChild(node("b","",pair[0]));cell.appendChild(node("span","",pair[1]));grid.appendChild(cell);
    });
    box.appendChild(grid);return box;
  }
  function renderMatrix(records,title,id){
    var wrapper=section(title,records.length,id);var outer=node("div","matrix-wrap");var table=node("table","matrix");
    var thead=node("thead","");var row=node("tr","");row.appendChild(node("th","","Name"));
    stateKeys.forEach(function(key){row.appendChild(node("th","",key.replace(/-/g," ")));});thead.appendChild(row);table.appendChild(thead);
    var body=node("tbody","");
    records.forEach(function(record){
      var line=node("tr","");var first=node("td","");first.appendChild(node("div","",record.fields.name||record.fields.id||record.type));
      if(record.fields.library)first.appendChild(node("small","",record.fields.library));line.appendChild(first);
      stateKeys.forEach(function(key){var value=record.fields[key]||"no";line.appendChild(node("td",yes(value)?"state-yes":"state-no",value));});body.appendChild(line);
    });
    table.appendChild(body);outer.appendChild(table);wrapper.appendChild(outer);return wrapper;
  }
  function renderOverview(){
    content.replaceChildren(hero());
    var capabilities=recordsOf("capability");var products=recordsOf("product");
    if(capabilities.length)content.appendChild(renderMatrix(capabilities,"Foundations, Fleet, and primitives","capabilities"));
    if(products.length)content.appendChild(renderMatrix(products,"Products","products"));
    if(!capabilities.length&&!products.length){var empty=node("div","empty","This plan has no capability or product records. Use Roadmap, Evidence, or Raw source.");empty.dataset.outline="No matrix";content.appendChild(empty);}
  }
  function taskToolbar(){
    var bar=node("div","view-toolbar");bar.setAttribute("aria-label","Roadmap filters");
    var stateLabel=node("label","");stateLabel.appendChild(document.createTextNode("State "));
    var select=node("select","");select.id="task-state";["all","ready","candidate","owed","proven-not-active"].forEach(function(value){var option=node("option","",value);option.value=value;select.appendChild(option);});stateLabel.appendChild(select);bar.appendChild(stateLabel);
    [["task-deps","Has dependencies"],["task-gates","Has gates"],["task-protected","Protected / human authority"],["task-human","Human action"]].forEach(function(pair){var label=node("label","");var input=document.createElement("input");input.type="checkbox";input.id=pair[0];label.appendChild(input);label.appendChild(document.createTextNode(pair[1]));bar.appendChild(label);});
    bar.addEventListener("change",renderRoadmap);return bar;
  }
  function taskAllowed(record){
    var state=document.getElementById("task-state");var chosen=state?state.value:"all";
    if(chosen!=="all"&&(record.fields.state||"")!==chosen)return false;
    var deps=document.getElementById("task-deps");if(deps&&deps.checked&&none(record.fields["depends-on"]))return false;
    var gates=document.getElementById("task-gates");if(gates&&gates.checked&&none(record.fields.gates))return false;
    var protectedOnly=document.getElementById("task-protected");if(protectedOnly&&protectedOnly.checked&&!/(protected|human)/i.test(record.fields.authority||""))return false;
    var human=document.getElementById("task-human");if(human&&human.checked&&!/^yes\b/i.test(record.fields["human-action"]||""))return false;
    return true;
  }
  function renderTask(record){
    var card=node("article","task");card.id="record-"+(record.fields.id||record.startLine);card.dataset.outline=(record.fields.id||"Task")+" · "+titleFor(record);
    var head=node("div","task-head");head.appendChild(node("span","task-code",record.fields.id||"TASK"));head.appendChild(node("h3","",titleFor(record)));addChip(head,record.fields.state||"unclassified",record.fields.state==="ready"?"good":record.fields.state==="owed"?"warn":"");card.appendChild(head);
    card.appendChild(node("p","dependency","depends on: "+(record.fields["depends-on"]||"none")));
    var chips=node("div","chips");if(!none(record.fields.gates))addChip(chips,"gated","warn");if(/protected/i.test(record.fields.authority||""))addChip(chips,"protected","danger");if(/^yes\b/i.test(record.fields["human-action"]||""))addChip(chips,"human action","danger");card.appendChild(chips);
    var details=node("details","");details.appendChild(node("summary","","Inputs, outputs, gates, and reversal"));details.appendChild(fieldList(record,["authority","inputs","outputs","done-when","gates","reversal"]));card.appendChild(details);return card;
  }
  function renderRoadmap(){
    var prior={};["task-state","task-deps","task-gates","task-protected","task-human"].forEach(function(id){var item=document.getElementById(id);if(item)prior[id]=item.type==="checkbox"?item.checked:item.value;});
    content.replaceChildren(hero());var toolbar=taskToolbar();content.appendChild(toolbar);
    Object.keys(prior).forEach(function(id){var item=document.getElementById(id);if(!item)return;if(item.type==="checkbox")item.checked=prior[id];else item.value=prior[id];});
    var tasks=recordsOf("task").filter(taskAllowed);var phases=new Map();tasks.forEach(function(task){var phase=task.fields.phase||"Unphased";if(!phases.has(phase))phases.set(phase,[]);phases.get(phase).push(task);});
    if(!tasks.length){content.appendChild(node("div","empty","No task records match the current filters."));refreshOutline();return;}
    phases.forEach(function(items,phase){var group=node("section","phase");group.id="phase-"+String(phase).replace(/[^A-Za-z0-9]+/g,"-").toLowerCase();group.dataset.outline=phase;group.appendChild(node("h2","phase-title",phase));items.forEach(function(task){group.appendChild(renderTask(task));});content.appendChild(group);});refreshOutline();
  }
  function renderWorkflow(){
    content.replaceChildren(hero());var stages=recordsOf("workflow-stage").sort(function(a,b){return Number(a.fields.order||0)-Number(b.fields.order||0);});var wrapper=section("Desired workflow",stages.length,"workflow-pipeline");var pipe=node("div","pipeline");
    stages.forEach(function(record){var card=node("article","stage");card.dataset.outline=record.fields.name||record.fields.id||"Stage";card.id="record-"+(record.fields.id||record.startLine);card.appendChild(node("h3","",record.fields.name||record.fields.id||"Stage"));card.appendChild(node("p","",record.fields.contract||""));card.appendChild(fieldList(record,["depends-on","done-when"]));pipe.appendChild(card);});
    if(!stages.length)pipe.appendChild(node("div","empty","No workflow-stage records match."));wrapper.appendChild(pipe);content.appendChild(wrapper);
  }
  function recordCard(record,tone,keys){
    var card=node("article","card "+tone);card.id="record-"+(record.fields.id||record.startLine);card.dataset.outline=record.fields.id||titleFor(record);card.appendChild(node("div","record-id",record.fields.id||record.type));card.appendChild(node("h3","",titleFor(record)));card.appendChild(fieldList(record,keys));var chips=node("div","chips");record.rags.forEach(function(item){addChip(chips,"^"+item,"");});card.appendChild(chips);return card;
  }
  function renderCards(type,title,tone,keys){
    content.replaceChildren(hero());var records=recordsOf(type);var wrapper=section(title,records.length,type);var grid=node("div","card-grid");records.forEach(function(record){grid.appendChild(recordCard(record,tone,keys));});if(!records.length)grid.appendChild(node("div","empty","No "+type+" records match the current filters."));wrapper.appendChild(grid);content.appendChild(wrapper);
  }
  function renderSource(){content.replaceChildren(hero());var wrapper=section("Raw Renown source",undefined,"raw-source");var pre=node("pre","raw");pre.textContent=current().source;pre.setAttribute("tabindex","0");wrapper.appendChild(pre);content.appendChild(wrapper);}
  function refreshOutline(){
    outline.replaceChildren();Array.prototype.slice.call(content.querySelectorAll("[data-outline]")).forEach(function(item,index){if(!item.id)item.id="outline-item-"+index;var button=node("button","",item.dataset.outline);button.type="button";button.addEventListener("click",function(){item.scrollIntoView({block:"start"});item.setAttribute("tabindex","-1");item.focus({preventScroll:true});});outline.appendChild(button);});
  }
  function render(){
    if(!current()){content.replaceChildren(node("div","empty","No plans were embedded."));return;}
    if(view==="overview")renderOverview();
    else if(view==="roadmap")renderRoadmap();
    else if(view==="workflow")renderWorkflow();
    else if(view==="evidence")renderCards("evidence","Evidence","evidence",["kind","observed-at","command","result","repository-defects","environmental-failures","native-skips","source"]);
    else if(view==="debt")renderCards("retrieval-debt","Retrieval debt","debt",["question","structured-result","fallback","why-fallback-won","rags-needed","spans-needed","owner"]);
    else renderSource();
    refreshOutline();
  }
  function populatePlanSelect(){
    planSelect.replaceChildren();plans.forEach(function(plan,index){var option=node("option","",plan.title+" · "+plan.path);option.value=String(index);planSelect.appendChild(option);});planSelect.value=String(selected);
  }
  function populateRags(){
    var previous=rag;var all=new Set();current().records.forEach(function(record){record.rags.forEach(function(item){all.add(item);});});ragFilter.replaceChildren();var base=node("option","","All rags");base.value="";ragFilter.appendChild(base);Array.from(all).sort().forEach(function(item){var option=node("option","","^"+item);option.value=item;ragFilter.appendChild(option);});if(all.has(previous)){ragFilter.value=previous;}else{rag="";ragFilter.value="";}
  }
  function selectPlan(index){selected=index;populatePlanSelect();populateRags();render();announce("Showing "+current().title);}
  function switchView(next){view=next;document.querySelectorAll("[data-view]").forEach(function(button){button.setAttribute("aria-selected",String(button.dataset.view===view));});render();}
  function parseClientRecords(source){
    var found=[];var pattern=/\{<([\s\S]*?)>\}/g;var match;
    while((match=pattern.exec(source))!==null){var raw=match[0];var lines=match[1].split(/\r?\n/);var first=lines.findIndex(function(line){return line.trim().length>0;});if(first<0)continue;var record=/^\s*record\s*:\s*([a-z][a-z0-9-]*)\s*$/.exec(lines[first]);if(!record)continue;var fields={};var active=null;for(var i=first+1;i<lines.length;i+=1){var line=lines[i];if(/^\s*\^/.test(line)){active=null;continue;}var field=/^\s*([a-z][a-z0-9-]*)\s*:\s*(.*)$/.exec(line);if(field){active=field[1];fields[active]=field[2].trim();}else if(active&&line.trim()){fields[active]=(fields[active]+" "+line.trim()).trim();}}var rags=[];var seen=new Set();var rp=/(?:^|\s)\^([A-Za-z][A-Za-z0-9]*(?:[-_][A-Za-z0-9]+)*)/g;var rm;while((rm=rp.exec(match[1]))!==null){if(!seen.has(rm[1])){seen.add(rm[1]);rags.push(rm[1]);}}found.push({type:record[1],fields:fields,rags:rags.sort(),raw:raw,startLine:source.slice(0,match.index).split("\n").length});}
    return found;
  }
  function openDroppedFile(file){
    if(!file)return;file.text().then(function(source){var records=parseClientRecords(source);var plan=records.find(function(record){return record.type==="plan"&&record.fields.schema==="soverain/plan@1";});if(!plan)throw new Error("The dropped file has no top-level soverain/plan@1 record.");if(/<\/script/i.test(source))throw new Error("The dropped plan contains a script-close payload and cannot be previewed safely.");var head=/^#\s+(.+)$/m.exec(source);plans.push({path:file.name,title:plan.fields.title||(head?head[1]:file.name),id:plan.fields.id||file.name,isDefault:false,plan:plan,records:records,source:source,dropped:true});selected=plans.length-1;populatePlanSelect();populateRags();render();announce("Opened local plan "+file.name);}).catch(function(error){announce(error instanceof Error?error.message:String(error));});
  }
  function setTheme(choice){
    if(choice==="auto")document.documentElement.removeAttribute("data-theme");else document.documentElement.dataset.theme=choice;
    document.querySelectorAll("[data-theme-choice]").forEach(function(button){button.setAttribute("aria-pressed",String(button.dataset.themeChoice===choice));});
    try{localStorage.setItem("soverain-plan-theme",choice);}catch(_error){}
  }
  planSelect.addEventListener("change",function(){selectPlan(Number(planSelect.value));});
  searchInput.addEventListener("input",function(){search=searchInput.value.trim();render();});
  ragFilter.addEventListener("change",function(){rag=ragFilter.value;render();});
  document.querySelectorAll("[data-view]").forEach(function(button){button.addEventListener("click",function(){switchView(button.dataset.view);});});
  document.querySelectorAll("[data-theme-choice]").forEach(function(button){button.addEventListener("click",function(){setTheme(button.dataset.themeChoice);});});
  document.getElementById("file-input").addEventListener("change",function(event){openDroppedFile(event.target.files&&event.target.files[0]);event.target.value="";});
  var dragDepth=0;window.addEventListener("dragenter",function(event){event.preventDefault();dragDepth+=1;document.body.classList.add("dragging");});window.addEventListener("dragover",function(event){event.preventDefault();});window.addEventListener("dragleave",function(event){event.preventDefault();dragDepth-=1;if(dragDepth<=0){dragDepth=0;document.body.classList.remove("dragging");}});window.addEventListener("drop",function(event){event.preventDefault();dragDepth=0;document.body.classList.remove("dragging");openDroppedFile(event.dataTransfer&&event.dataTransfer.files[0]);});
  window.addEventListener("keydown",function(event){if(event.key==="/"&&!/input|select|textarea/i.test(document.activeElement.tagName)){event.preventDefault();searchInput.focus();}if(event.key==="Escape"&&document.activeElement===searchInput){search="";searchInput.value="";render();}if(event.altKey&&/^[1-6]$/.test(event.key)){event.preventDefault();var names=["overview","roadmap","workflow","evidence","debt","source"];switchView(names[Number(event.key)-1]);}});
  var defaultIndex=plans.findIndex(function(plan){return plan.isDefault;});selected=defaultIndex>=0?defaultIndex:0;var stored="auto";try{stored=localStorage.getItem("soverain-plan-theme")||"auto";}catch(_error){}if(["auto","light","dark"].indexOf(stored)<0)stored="auto";setTheme(stored);populatePlanSelect();populateRags();render();
})();
</script>
</body>
</html>
`;

interface SerializedRecord {
  readonly type: string;
  readonly fields: Readonly<Record<string, string>>;
  readonly rags: readonly string[];
  readonly startLine: number;
}

interface SerializedPlan {
  readonly path: string;
  readonly title: string;
  readonly id: string;
  readonly isDefault: boolean;
  readonly plan: SerializedRecord;
  readonly records: readonly SerializedRecord[];
}

function serializedRecord(record: ParsedRecord): SerializedRecord {
  return {
    type: record.type,
    fields: record.fields,
    rags: record.rags,
    startLine: record.startLine,
  };
}

export function renderHtml(plans: readonly PlanDocument[]): string {
  validatePlanSet(plans);
  const metadata: readonly SerializedPlan[] = plans.map((plan) => ({
    path: plan.path,
    title: plan.title,
    id: plan.id,
    isDefault: plan.isDefault,
    plan: serializedRecord(plan.plan),
    records: plan.records.map(serializedRecord),
  }));
  const blocks = plans.map(renderRenownBlock).join("\n");
  return TEMPLATE
    .replace("<!--PLAN_BLOCKS-->", blocks)
    .replace("<!--PLAN_METADATA-->", scriptJson(metadata));
}

export function generateViewer(options: GenerateViewerOptions = {}): { readonly outputPath: string; readonly planCount: number; readonly html: string } {
  const plansDir = resolve(options.plansDir ?? DEFAULT_PLANS_DIR);
  const repoRoot = resolve(options.repoRoot ?? DEFAULT_REPO_ROOT);
  const outputPath = resolve(options.outputPath ?? DEFAULT_OUTPUT);
  const plans = collectPlans(plansDir, { repoRoot, ...(options.validate ? { validate: options.validate } : {}) });
  const html = renderHtml(plans);
  writeFileSync(outputPath, html, "utf8");
  return { outputPath, planCount: plans.length, html };
}

if (import.meta.main) {
  const result = generateViewer();
  process.stdout.write("plans/build-viewer: wrote " + result.outputPath + " with " + String(result.planCount) + " plans\n");
}
