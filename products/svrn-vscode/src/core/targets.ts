import type { Diagnostic, FsPort, PropagationTarget } from "./config.js";
import type { CompiledTarget } from "./compile.js";
import * as nodeFs from "node:fs";
import { createHash } from "node:crypto";
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { spliceRegion } from "./region.js";

export interface TargetPlan {
  readonly id: string;
  readonly kind: PropagationTarget["kind"];
  readonly path: string;
  readonly action: "create" | "update" | "delete" | "unchanged" | "refused";
  readonly reason?: Diagnostic["class"];
  readonly text?: string;
  readonly brief?: { readonly path: string; readonly action: "create" | "update" | "delete" | "unchanged"; readonly text?: string };
  readonly ledger?: { readonly path: string; readonly action: "create" | "update" | "unchanged"; readonly text?: string };
  readonly settled: number;
  readonly debatable: number;
  readonly refused: number;
}

export function planTarget(_target: PropagationTarget, _compiled: CompiledTarget, _options: { home: string; projects: readonly string[]; agentRecords?: ReadonlyMap<string, Readonly<Record<string, string>>>; fs?: Partial<FsPort>; empty?: boolean }): TargetPlan {
  const fs = { ...nodeFs, ..._options.fs } as FsPort;
  const roots = [_options.home, ..._options.projects].map((path) => resolve(path));
  if (_options.empty === true) {
    const emptySafety = pathSafety(_target.path, roots, fs);
    return emptySafety === null
      ? { id: _target.id, kind: _target.kind, path: _target.path, action: "unchanged", settled: 0, debatable: 0, refused: 0 }
      : refused(_target, _target.path, _compiled, emptySafety);
  }
  let path = _target.path;
  let preface = "";
  let agentRecord: Readonly<Record<string, string>> | undefined;
  if (_target.kind === "agent-definition") {
    const address = _target.id.includes("/") ? _target.id.slice(_target.id.indexOf("/") + 1) : "";
    path = address === "" ? _target.path : join(_target.path, `${address}.md`);
    agentRecord = address === "" ? undefined : _options.agentRecords?.get(address);
  }
  const safety = pathSafety(path, roots, fs);
  if (safety !== null) return refused(_target, path, _compiled, safety);
  if (_target.kind === "agent-definition" && !exists(path, fs)) {
    if (agentRecord === undefined) return refused(_target, path, _compiled, "no-agent-record");
    const keys = ["name", "description", "tools", "model"];
    preface = `---\n${keys.filter((key) => agentRecord![key] !== undefined).map((key) => `${key}: ${agentRecord![key]}`).join("\n")}\n---\n`;
  }
  if (_target.kind === "proposal-inbox") {
    if (_compiled.inboxItem === undefined) return { id: _target.id, kind: _target.kind, path: _target.path, action: "unchanged", settled: 0, debatable: 0, refused: 0 };
    const item = _compiled.inboxItem;
    const hash = createHash("sha256").update(item.bytes).digest("hex");
    const file = `${item.sourceStem}--${item.sequenceId}--${hash.slice(0, 8)}.rn`;
    path = join(_target.path, file);
    const ledgerPath = join(_target.path, ".svrn-inbox-ledger.json");
    const ledger = readLedger(ledgerPath, fs); const nextLedger = { ...ledger, [hash]: file }; const nextLedgerText = `${JSON.stringify(nextLedger, null, 2)}\n`;
    const currentLedgerText = exists(ledgerPath, fs) ? fs.readFileSync(ledgerPath, "utf8") : null;
    const ledgerAction = currentLedgerText === nextLedgerText ? "unchanged" : currentLedgerText === null ? "create" : "update";
    const action = exists(path, fs) ? "unchanged" : "create";
    return {
      id: _target.id, kind: _target.kind, path, action, ...(action === "create" ? { text: item.content } : {}),
      ledger: { path: ledgerPath, action: ledgerAction, ...(ledgerAction === "unchanged" ? {} : { text: nextLedgerText }) },
      settled: _compiled.settled, debatable: _compiled.debatable, refused: _compiled.refused,
    };
  }
  const current = exists(path, fs) ? fs.readFileSync(path, "utf8") : preface;
  const region = spliceRegion(current, _compiled.region);
  if (!region.ok) return refused(_target, path, _compiled, region.diagnostic.class);
  const action = !exists(path, fs) ? "create" : region.changed ? "update" : "unchanged";
  const brief = briefPlan(_target, path, _compiled, fs);
  return { id: _target.id, kind: _target.kind, path, action, ...(action === "unchanged" ? {} : { text: region.text }), ...(brief === undefined ? {} : { brief }), settled: _compiled.settled, debatable: _compiled.debatable, refused: _compiled.refused };
}

export function applyTarget(_plan: TargetPlan, _fs?: Partial<FsPort>): readonly string[] {
  const fs = { ...nodeFs, ..._fs } as FsPort;
  const written: string[] = [];
  if ((_plan.action === "create" || _plan.action === "update") && _plan.text !== undefined) { atomic(_plan.path, _plan.text, fs); written.push(_plan.path); }
  if (_plan.brief !== undefined) {
    if (_plan.brief.action === "delete") { try { fs.unlinkSync(_plan.brief.path); written.push(_plan.brief.path); } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; } }
    else if ((_plan.brief.action === "create" || _plan.brief.action === "update") && _plan.brief.text !== undefined) { atomic(_plan.brief.path, _plan.brief.text, fs); written.push(_plan.brief.path); }
  }
  if (_plan.ledger !== undefined && (_plan.ledger.action === "create" || _plan.ledger.action === "update") && _plan.ledger.text !== undefined) { atomic(_plan.ledger.path, _plan.ledger.text, fs); written.push(_plan.ledger.path); }
  return written;
}

function refused(target: PropagationTarget, path: string, compiled: CompiledTarget, reason: Diagnostic["class"]): TargetPlan {
  return { id: target.id, kind: target.kind, path, action: "refused", reason, settled: compiled.settled, debatable: compiled.debatable, refused: compiled.refused + 1 };
}

function exists(path: string, fs: FsPort): boolean {
  try { fs.lstatSync(path); return true; } catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return false; throw error; }
}

function inside(path: string, root: string): boolean {
  const rel = relative(root, path); return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

function pathSafety(path: string, roots: readonly string[], fs: FsPort): Diagnostic["class"] | null {
  const absolute = resolve(path);
  const root = roots.find((candidate) => inside(absolute, candidate));
  if (root === undefined) return "outside-declared-roots";
  const rel = relative(root, absolute);
  let cursor = root;
  for (const part of rel.split(sep).filter(Boolean)) {
    cursor = join(cursor, part);
    let stat;
    try { stat = fs.lstatSync(cursor); } catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") break; throw error; }
    if (!stat.isSymbolicLink()) continue;
    let actual: string;
    try { actual = fs.realpathSync(cursor); } catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return "dangling-symlink"; throw error; }
    if (!roots.some((candidate) => inside(actual, candidate))) return "symlink-escape";
  }
  return null;
}

function briefPlan(target: PropagationTarget, path: string, compiled: CompiledTarget, fs: FsPort): TargetPlan["brief"] | undefined {
  if (target.form !== "md+rn") return undefined;
  const linked = compiled.region.match(/Debatable guidance \(assessment below 1\): (.+)$/m)?.[1];
  const extension = extname(path);
  const briefPath = linked ?? `${extension === "" ? path : path.slice(0, -extension.length)}.svrn.rn`;
  if (compiled.brief === null) return exists(briefPath, fs) ? { path: briefPath, action: "delete" } : undefined;
  if (!exists(briefPath, fs)) return { path: briefPath, action: "create", text: `${compiled.brief.trimEnd()}\n` };
  const current = fs.readFileSync(briefPath, "utf8"); const next = `${compiled.brief.trimEnd()}\n`;
  return current === next ? { path: briefPath, action: "unchanged" } : { path: briefPath, action: "update", text: next };
}

function atomic(path: string, text: string, fs: FsPort): void {
  fs.mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.svrn-tmp`;
  fs.writeFileSync(temporary, text, "utf8");
  fs.renameSync(temporary, path);
}

function readLedger(path: string, fs: FsPort): Record<string, string> {
  if (!exists(path, fs)) return {};
  try {
    const value = JSON.parse(fs.readFileSync(path, "utf8")) as unknown;
    if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
    return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
  } catch { return {}; }
}
