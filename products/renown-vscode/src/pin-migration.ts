import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import * as vscode from "vscode";

import { loadRegistryEnvironment } from "../../../packages/renown-index/src/registry.ts";
import { analyzeAuthoringDocument, pinEditsFor, type AuthoringOccurrence } from "./authoring.js";
import { runSemanticWrite } from "./semantic-write.js";
import { buildVersionLens } from "./version-lens.js";

export interface PinMigrationFile {
  readonly path: string;
  readonly source: string;
  readonly migrated: string;
  readonly edits: number;
  readonly skipped: number;
}

function gitHistoryVersion(corpusRoot: string, documentPath: string, occurrence: AuthoringOccurrence): number | null {
  const repoRootResult = spawnSync("git", ["-C", corpusRoot, "rev-parse", "--show-toplevel"], { encoding: "utf8" });
  if (repoRootResult.status !== 0) return null;
  const repoRoot = String(repoRootResult.stdout).trim();
  const repoPath = relative(repoRoot, documentPath).split(sep).join("/");
  const blame = spawnSync("git", ["-C", repoRoot, "blame", "--porcelain", "-L", `${String(occurrence.startLine)},${String(occurrence.startLine)}`, "--", repoPath], { encoding: "utf8" });
  if (blame.status !== 0) return null;
  const commit = /^([0-9a-f]{40})\s/.exec(String(blame.stdout))?.[1];
  if (commit === undefined) return null;
  const environment = loadRegistryEnvironment(corpusRoot, process.env);
  if (!environment.ok) return null;
  const declaration = environment.environment.entities.get(occurrence.handle as never) ?? environment.environment.propositions.get(occurrence.handle as never);
  if (declaration?.card === null || declaration?.card === undefined) return null;
  const cardRepoPath = relative(repoRoot, join(corpusRoot, declaration.card)).split(sep).join("/");
  const show = spawnSync("git", ["-C", repoRoot, "show", `${commit}:${cardRepoPath}`], { encoding: "utf8" });
  if (show.status !== 0) return null;
  const active = /\^def-v(\d+)\(active\)/.exec(String(show.stdout));
  return active === null ? null : Number(active[1]);
}

export function buildPinMigration(corpusRoot: string, documentPath: string, source: string): PinMigrationFile | null {
  const analysis = analyzeAuthoringDocument(corpusRoot, documentPath, source, process.env);
  if (!analysis.ok) return null;
  const lens = buildVersionLens(corpusRoot, documentPath, source, process.env);
  if (!lens.ok) return null;
  const candidates: AuthoringOccurrence[] = [];
  let skipped = 0;
  for (const occurrence of analysis.occurrences) {
    if (occurrence.pin !== null || occurrence.frozen || occurrence.activeVersion === null) continue;
    const receipt = lens.occurrences.find((item) => item.startByte === occurrence.startByte && item.handle === occurrence.handle)?.writeTimeVersion ?? null;
    const version = receipt ?? gitHistoryVersion(corpusRoot, documentPath, occurrence);
    if (version === null) { skipped++; continue; }
    candidates.push({ ...occurrence, activeVersion: version });
  }
  const edits = pinEditsFor(source, candidates);
  if (edits.length === 0) return { path: documentPath, source, migrated: source, edits: 0, skipped };
  let migrated = source;
  for (const edit of edits) migrated = migrated.slice(0, edit.offset) + edit.text + migrated.slice(edit.offset);
  return { path: documentPath, source, migrated, edits: edits.length, skipped };
}

export function installPinMigration(
  context: vscode.ExtensionContext,
  corpusFor: (document: vscode.TextDocument) => string | null,
  reload: (root: string) => void,
): void {
  context.subscriptions.push(vscode.commands.registerCommand("renown.migratePins", async () => {
    const editor = vscode.window.activeTextEditor;
    if (editor === undefined) return;
    const corpusRoot = corpusFor(editor.document);
    if (corpusRoot === null) return;
    const rootUri = vscode.Uri.file(corpusRoot);
    const files = await vscode.workspace.findFiles(new vscode.RelativePattern(rootUri, "**/*.rn"), "**/{entities,.generations}/**");
    const migrations = files.flatMap((uri) => {
      if (!existsSync(uri.fsPath)) return [];
      const built = buildPinMigration(corpusRoot, uri.fsPath, readFileSync(uri.fsPath, "utf8"));
      return built === null || built.edits === 0 ? [] : [built];
    });
    if (migrations.length === 0) {
      void vscode.window.showInformationMessage("Renown: no resolvable legacy pins were found.");
      return;
    }
    const selected = await vscode.window.showQuickPick(migrations.map((migration) => ({
      label: relative(corpusRoot, migration.path).split(sep).join("/"),
      description: `${String(migration.edits)} edit(s), ${String(migration.skipped)} unresolvable skipped`,
      migration,
      picked: true,
    })), { canPickMany: true, placeHolder: "Preview and select files for one scoped pin-migration commit" });
    if (selected === undefined || selected.length === 0) return;
    const outcome = runSemanticWrite(corpusRoot, {
      operation: "pin-migration",
      subject: `refactor(renown): migrate legacy definition pins`,
      writes: selected.map(({ migration }) => ({ path: relative(corpusRoot, migration.path).split(sep).join("/"), contents: migration.migrated, role: "migration" as const })),
      metadata: { files: selected.length, edits: selected.reduce((sum, item) => sum + item.migration.edits, 0) },
    });
    if (!outcome.ok) void vscode.window.showErrorMessage(outcome.message);
    else reload(corpusRoot);
  }));
}
