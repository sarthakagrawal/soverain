import { relative, sep } from "node:path";

import { loadRegistryEnvironment } from "@soverain/renown-index";

import { analyzeAuthoringDocument } from "./authoring.js";

import {
  definitionStateFor,
  ensureCanonicalDefinitionCards,
  preflightCanonicalDefinitionCards,
  type DefinitionStateKind,
} from "./definition-repair.js";

import { buildVersionLens, selectVersionText, type VersionChoice } from "./version-lens.js";

export type ViewerSection = "Pending / Blocked" | "Needs Definition Here" | "Defined Here" | "Corpus Backlog";

export interface DefinitionViewerRow {
  readonly key: string;
  readonly handle: string;
  readonly section: ViewerSection;
  readonly current: boolean;
  readonly depth: number;
  readonly firstStartByte: number | null;
  readonly firstEndByte: number | null;
  readonly useCount: number;
  readonly pins: readonly number[];
  readonly activeVersion: number | null;
  readonly selectedVersion: number | null;
  readonly definition: string | null;
  readonly cardPath: string | null;
  readonly frozen: boolean;
  readonly historical: boolean;
  readonly editable: boolean;
  readonly readOnlyReason: string | null;
  readonly failure: string | null;
  readonly definitionState: DefinitionStateKind;
  readonly repairable: boolean;
}

export interface DocumentOutlineSequence {
  readonly sequenceId: string;
  readonly excerpt: string;
  readonly sourcePath: string | null;
  readonly pinnedBlob: string;
  readonly updateState: "current" | "newer" | "unrecorded" | "missing" | "detached";
}

export interface DocumentOutline {
  readonly title: string;
  readonly path: string;
  readonly status: string;
  readonly readonly: boolean;
  readonly sequences: readonly DocumentOutlineSequence[];
}

export type DefinitionViewerModel =
  | {
      readonly ok: true;
      readonly document: string;
      readonly documentUri: string;
      readonly rows: readonly DefinitionViewerRow[];
      readonly outline: DocumentOutline | null;
    }
  | { readonly ok: false; readonly message: string; readonly document?: string; readonly documentUri?: string };

function relativeDocumentPath(corpusRoot: string, documentPath: string): string {
  const path = relative(corpusRoot, documentPath).split(sep).join("/");
  return path.length === 0 ? "." : path;
}

export function isCanonicalDefinitionDocument(corpusRoot: string, documentPath: string): boolean {
  const environment = loadRegistryEnvironment(corpusRoot, process.env);
  if (!environment.ok) return false;
  const path = relativeDocumentPath(corpusRoot, documentPath);
  return [...environment.environment.entities.values()].some((entry) => entry.card === path)
    || [...environment.environment.propositions.values()].some((entry) => entry.card === path);
}

export function buildDefinitionViewerModel(
  corpusRoot: string,
  documentPath: string,
  text: string,
  choice: VersionChoice,
  env: Readonly<Record<string, string | undefined>>,
  documentUri = documentPath,
  outline: DocumentOutline | null = null,
): DefinitionViewerModel {
  const document = relativeDocumentPath(corpusRoot, documentPath);
  const fail = (message: string): DefinitionViewerModel => ({ ok: false, message, document, documentUri });
  const environment = loadRegistryEnvironment(corpusRoot, env);
  if (!environment.ok) return fail(`Renown: could not load the registry under "${corpusRoot}".`);
  const analysis = analyzeAuthoringDocument(corpusRoot, documentPath, text, env);
  if (!analysis.ok) return fail(analysis.message);
  const lens = buildVersionLens(corpusRoot, documentPath, text, env);
  if (!lens.ok) return fail(lens.message);

  const byHandle = new Map<string, typeof analysis.occurrences>();
  const occurrenceById = new Map(analysis.occurrences.map((occurrence) => [occurrence.id, occurrence]));
  for (const occurrence of analysis.occurrences) {
    const current = byHandle.get(occurrence.handle) ?? [];
    byHandle.set(occurrence.handle, [...current, occurrence]);
  }
  const currentHandles = [...byHandle.entries()]
    .sort(([, left], [, right]) => left[0]!.startByte - right[0]!.startByte)
    .map(([handle]) => handle);
  const obligations = new Map(analysis.obligations.map((obligation) => [obligation.handle, obligation]));
  const missing = analysis.obligations.filter((obligation) => obligation.state.kind === "missing-card");
  const repairPreflight = missing.length === 0
    ? null
    : preflightCanonicalDefinitionCards(corpusRoot, missing.map((obligation) => ({ handle: obligation.handle })));
  const corpusHandles = new Set<string>([
    ...[...environment.environment.entities.keys()].map(String),
    ...[...environment.environment.propositions.keys()].map(String),
  ]);
  const archiveHandles = [...corpusHandles].filter((handle) => !byHandle.has(handle)).sort((a, b) => a.localeCompare(b));
  const orderedHandles = [...currentHandles, ...archiveHandles];
  const rows: DefinitionViewerRow[] = [];

  for (const handle of orderedHandles) {
    const occurrences = byHandle.get(handle) ?? [];
    const first = occurrences[0] ?? null;
    const state = obligations.get(handle)?.state ?? definitionStateFor(corpusRoot, handle, environment.environment);
    const selected = lens.occurrences.find((occurrence) => occurrence.handle === handle);
    const selectedText = selected === undefined ? null : selectVersionText(selected, choice);
    const repairBlocked = state.kind === "missing-card"
      && repairPreflight !== null
      && !repairPreflight.ok
      && (repairPreflight.handles.length === 0 || repairPreflight.handles.includes(handle));
    const failure = state.reason ?? (repairBlocked && repairPreflight !== null && !repairPreflight.ok ? repairPreflight.message : null);
    const selectedVersion = selectedText?.n ?? state.activeVersion;
    const historical = selectedText !== null && state.activeVersion !== null && selectedText.n !== state.activeVersion;
    const current = occurrences.length > 0;
    let depth = 0;
    let parentId = first?.parentOccurrenceId ?? null;
    const visited = new Set<string>();
    while (parentId !== null && !visited.has(parentId)) {
      visited.add(parentId);
      depth++;
      parentId = occurrenceById.get(parentId)?.parentOccurrenceId ?? null;
    }
    let readOnlyReason: string | null = null;
    if (!current) readOnlyReason = "corpus archive";
    else if (state.frozen) readOnlyReason = "frozen identity";
    else if (historical) readOnlyReason = "historical definition lens";
    else if (failure !== null) readOnlyReason = failure;
    const editable = current && readOnlyReason === null
      && (state.kind === "missing-card" || state.kind === "undefined" || state.kind === "defined");
    let section: ViewerSection;
    if (failure !== null) section = "Pending / Blocked";
    else if (!current) section = "Corpus Backlog";
    else if (state.kind === "missing-card" || state.kind === "undefined") section = "Needs Definition Here";
    else section = "Defined Here";
    rows.push({
      key: `${encodeURIComponent(documentUri)}::${handle}`,
      handle,
      section,
      current,
      depth,
      firstStartByte: first?.startByte ?? null,
      firstEndByte: first?.endByte ?? null,
      useCount: occurrences.length,
      pins: [...new Set(occurrences.flatMap((occurrence) => occurrence.pin === null ? [] : [occurrence.pin]))].sort((a, b) => a - b),
      activeVersion: state.activeVersion,
      selectedVersion,
      definition: selectedText?.text ?? state.definition,
      cardPath: state.cardPath,
      frozen: state.frozen,
      historical,
      editable,
      readOnlyReason,
      failure,
      definitionState: state.kind,
      repairable: current && state.kind === "missing-card" && !repairBlocked,
    });
  }
  return { ok: true, document, documentUri, rows, outline };
}
