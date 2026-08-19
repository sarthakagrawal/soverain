/**
 * Compatibility model/save helpers retained for the v0.3 resolution-panel
 * contract. ADR-0016 retired this module's snapshot webview host; the single
 * URI-keyed host is now DefinitionViewerController, and the legacy command id
 * aliases it. These helpers still provide the original two-state row shape and
 * route a first authored meaning through the append-only semantic write.
 */
import { relative, sep } from "node:path";

import { analyzeAuthoringDocument } from "./authoring.js";
import { checkGitGate } from "./git-gate.js";
import { writeDefinition } from "./registry-write.js";

export interface PanelRow {
  readonly handle: string;
  readonly status: "needs-resolution" | "defined";
  /** `null` for a needs-resolution row. */
  readonly currentDefinition: string | null;
  readonly currentVersion: number | null;
  readonly cardRelPath: string | null;
  readonly occurrenceStartByte: number;
  readonly occurrenceEndByte: number;
}

export interface PanelRowsResult {
  readonly ok: true;
  readonly rows: readonly PanelRow[];
  readonly documentRelPath: string;
}

export interface PanelFailure {
  readonly ok: false;
  readonly message: string;
}

/** Every rag used in `documentText`, split into the panel's two groups. One row per distinct handle. */
export function computePanelRows(
  corpusRoot: string,
  documentAbsPath: string,
  documentText: string,
  env: Readonly<Record<string, string | undefined>>,
): PanelRowsResult | PanelFailure {
  const documentRelPath = relative(corpusRoot, documentAbsPath).split(sep).join("/");
  const analysis = analyzeAuthoringDocument(corpusRoot, documentAbsPath, documentText, env);
  if (!analysis.ok) return { ok: false, message: analysis.message };

  const seen = new Map<string, PanelRow>();
  for (const occurrence of analysis.occurrences) {
    const handle = occurrence.handle;
    if (seen.has(handle)) continue;
    const obligation = analysis.obligations.find((candidate) => candidate.handle === handle)!;
    seen.set(handle, {
      handle,
      status: obligation.state.kind === "defined" ? "defined" : "needs-resolution",
      currentDefinition: obligation.state.definition,
      currentVersion: obligation.state.activeVersion,
      cardRelPath: obligation.state.cardPath,
      occurrenceStartByte: occurrence.startByte,
      occurrenceEndByte: occurrence.endByte,
    });
  }

  return { ok: true, rows: [...seen.values()].sort((a, b) => a.handle.localeCompare(b.handle)), documentRelPath };
}

export interface SaveRequest {
  readonly handle: string;
  readonly definitionText: string;
}

export type SaveOutcome = { readonly ok: true; readonly version: number } | { readonly ok: false; readonly message: string };

/** Git gate → mint → `git add` + `git commit`, as one action or not at all. */
export function saveResolutionPanel(
  corpusRoot: string,
  documentAbsPath: string,
  documentText: string,
  request: SaveRequest,
  env: Readonly<Record<string, string | undefined>>,
): SaveOutcome {
  const gate = checkGitGate(corpusRoot);
  if (!gate.insideRepo) {
    return { ok: false, message: gate.message ?? `Renown: "${corpusRoot}" is not inside a git repository.` };
  }

  const rows = computePanelRows(corpusRoot, documentAbsPath, documentText, env);
  if (!rows.ok) return { ok: false, message: rows.message };
  const row = rows.rows.find((r) => r.handle === request.handle);
  if (row === undefined) {
    return { ok: false, message: `Renown: "${request.handle}" is not used in this document; nothing to resolve here.` };
  }

  const mint = writeDefinition(corpusRoot, request.handle, request.definitionText);
  if (!mint.ok) return { ok: false, message: mint.message };

  // `mintDefinitionVersion` is itself a journaled semantic transaction; a
  // second `git add`/`commit` here would race that coordinator and would also
  // disturb unrelated index state.
  return { ok: true, version: mint.version };
}
