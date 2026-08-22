import type { Diagnostic } from "./config.js";
import type { DecisionRecord } from "./records.js";
import { lstatSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { duplicateRecordDiagnostics, recordsFromText } from "./records.js";
import { openRnd, project } from "../../../../packages/renown-rnd/src/index.ts";

export interface DecisionScan {
  readonly records: readonly DecisionRecord[];
  readonly diagnostics: readonly Diagnostic[];
  readonly files: number;
}

export function scanDecisions(_workspace: string, _projects: readonly string[] = []): DecisionScan {
  const records: DecisionRecord[] = [];
  const diagnostics: Diagnostic[] = [];
  let files = 0;
  const excluded = new Set([".git", ".renown", ".bshown", "node_modules"]);
  const addRn = (path: string): void => {
    files += 1;
    try { const result = recordsFromText(readFileSync(path, "utf8"), path); records.push(...result.records); diagnostics.push(...result.diagnostics); }
    catch (error) { diagnostics.push({ class: "invalid-record", message: String(error), path }); }
  };
  const walk = (directory: string): void => {
    let entries;
    try { entries = readdirSync(directory, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      if (excluded.has(entry.name) || entry.name.endsWith(".rnd.parts")) continue;
      const path = join(directory, entry.name);
      let stat;
      try { stat = lstatSync(path); } catch { continue; }
      if (stat.isSymbolicLink()) continue;
      if (stat.isDirectory()) { if (!entry.name.endsWith(".rnd")) walk(path); continue; }
      if (entry.name.endsWith(".rn")) addRn(path);
      else if (entry.name.endsWith(".rnd")) {
        files += 1;
        const opened = openRnd(path);
        if (!opened.ok) { diagnostics.push({ class: "rnd-unreadable", message: opened.message, path }); continue; }
        const projected = project(opened.value);
        const result = recordsFromText(projected.text, path);
        diagnostics.push(...result.diagnostics);
        for (const record of result.records) {
          const span = projected.spans.find((candidate) => candidate.projectionStartByte <= record.startByte && record.endByte <= candidate.projectionEndByte);
          records.push(span === undefined ? record : { ...record, sourceKind: "rnd", projection: { sequenceId: span.sequenceId, currentPath: span.currentPath } });
        }
      }
    }
  };
  walk(_workspace);
  for (const project of _projects) {
    let projectStat;
    try { projectStat = lstatSync(project); } catch { diagnostics.push({ class: "missing-project", message: `project does not exist: ${project}`, path: project }); continue; }
    if (!projectStat.isDirectory()) { diagnostics.push({ class: "missing-project", message: `project is not a directory: ${project}`, path: project }); continue; }
    const directory = join(project, "design-questions");
    let entries;
    try { entries = readdirSync(directory, { withFileTypes: true }); } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") diagnostics.push({ class: "missing-project", message: String(error), path: project }); continue; }
    for (const entry of entries) if (entry.isFile() && entry.name.endsWith(".rn")) addRn(join(directory, entry.name));
  }
  diagnostics.push(...duplicateRecordDiagnostics(records));
  const statusOrder = { open: 0, answered: 1, done: 2 } as const;
  const kindOrder = { question: 0, "physical-ask": 1, "sign-off": 2 } as const;
  records.sort((left, right) => statusOrder[left.status] - statusOrder[right.status] || kindOrder[left.kind] - kindOrder[right.kind] || left.path.localeCompare(right.path) || left.startByte - right.startByte);
  return { records, diagnostics, files };
}
