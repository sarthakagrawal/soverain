import { randomBytes } from "node:crypto";
import { relative, sep } from "node:path";
import type * as vscode from "vscode";

import { loadRegistryEnvironment } from "../../../packages/renown-index/src/registry.ts";
import { analyzeAuthoringDocument } from "./authoring.js";
import {
  definitionStateFor,
  ensureCanonicalDefinitionCards,
  preflightCanonicalDefinitionCards,
  type DefinitionStateKind,
} from "./definition-repair.js";
import { saveResolutionPanel } from "./resolution-panel.js";
import type { MultimodalAction, MultimodalViewState } from "./multimodal-input.js";
import type { WritingMonitorAction, WritingMonitorState } from "./writing-monitor.js";
import { buildVersionLens, selectVersionText, type VersionChoice } from "./version-lens.js";

export const RENOWN_SIDECAR_VIEW_ID = "renown.sidecar";

function vscodeApi(): typeof import("vscode") {
  return require("vscode") as typeof import("vscode");
}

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

function escapeHtml(input: string): string {
  return input.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function jsonForHtml(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026");
}

function renderRow(item: DefinitionViewerRow): string {
  const version = item.selectedVersion ?? item.activeVersion ?? 1;
  const activeMarker = item.historical ? `^def-v${String(version)}` : `^def-v${String(version)}(active)`;
  const count = item.useCount > 1 ? `<span class="count" aria-label="${String(item.useCount)} uses">×${String(item.useCount)}</span>` : "";
  const status = item.failure ?? (item.historical ? "historical · read only" : item.frozen ? "frozen · read only" : "");
  const meaningClass = ["meaning", item.definition === null ? "meaning--unresolved" : "", item.failure !== null ? "meaning--blocked" : ""].filter(Boolean).join(" ");
  const meaning = item.definition ?? "";
  const editor = item.editable
    ? `<div class="${meaningClass}" contenteditable="plaintext-only" role="textbox" aria-multiline="true" aria-label="Meaning for ${escapeHtml(item.handle)}" data-original="${escapeHtml(meaning)}" spellcheck="true">${escapeHtml(meaning)}</div>`
    : `<div class="${meaningClass}" tabindex="0" aria-label="Meaning for ${escapeHtml(item.handle)}${item.readOnlyReason === null ? "" : `, ${escapeHtml(item.readOnlyReason)}`}">${escapeHtml(meaning)}</div>`;
  return `<div class="word-row${item.current ? "" : " word-row--archive"}" data-key="${escapeHtml(item.key)}" data-handle="${escapeHtml(item.handle)}" style="--depth:${String(item.depth)}"><div class="word-head"><button class="rag" data-action="reveal"${item.current ? "" : " disabled"}>^${escapeHtml(item.handle)}</button>${count}</div><div class="sequence"><span class="delimiter" aria-hidden="true">{&lt;</span>${editor}<span class="version"> ${escapeHtml(activeMarker)}</span><span class="delimiter" aria-hidden="true">&gt;}</span></div><div class="row-status" role="status" aria-live="polite">${escapeHtml(status)}</div></div>`;
}

function renderOutline(outline: DocumentOutline | null): string {
  if (outline === null) return "";
  const sequences = outline.sequences.map((sequence, index) => {
    const update = sequence.updateState === "current" ? "" : `<span class="badge badge--${escapeHtml(sequence.updateState)}">${escapeHtml(sequence.updateState)}</span>`;
    const actions = sequence.updateState === "newer"
      ? `<span class="outline-actions"><button class="utility" data-action="compare-sequence" data-sequence-id="${escapeHtml(sequence.sequenceId)}">compare</button><button class="utility" data-action="apply-sequence" data-sequence-id="${escapeHtml(sequence.sequenceId)}">apply</button></span>`
      : sequence.updateState === "unrecorded" ? `<span class="outline-actions"><button class="utility" data-action="compare-sequence" data-sequence-id="${escapeHtml(sequence.sequenceId)}">compare</button></span>` : "";
    return `<li class="outline-row"><div class="outline-index">${String(index + 1)}</div><div class="outline-body"><div class="outline-excerpt">${escapeHtml(sequence.excerpt)}</div><div class="outline-meta"><span title="${escapeHtml(sequence.sourcePath ?? "detached")}">${escapeHtml(sequence.sourcePath ?? "detached")}</span><span title="Pinned Git blob ${escapeHtml(sequence.pinnedBlob)}">${escapeHtml(sequence.pinnedBlob.slice(0, 10))}</span>${update}</div>${actions}</div></li>`;
  }).join("");
  return `<section class="document-outline" aria-label="Document outline"><header class="document-head"><div><h1>${escapeHtml(outline.title)}</h1><div class="document-path">${escapeHtml(outline.path)}</div></div><span class="document-status">${escapeHtml(outline.status)}</span></header><ol class="outline-list">${sequences}</ol></section>`;
}

const VIEWER_STYLES = `
:root{--rule:var(--vscode-panel-border,rgba(127,127,127,.45));--muted:var(--vscode-descriptionForeground);--unresolved:var(--vscode-testing-iconFailed,var(--vscode-errorForeground));color-scheme:light dark}
*{box-sizing:border-box}html,body{padding:0;margin:0;background:var(--vscode-sideBar-background,var(--vscode-editor-background));color:var(--vscode-sideBar-foreground,var(--vscode-foreground));font-family:var(--vscode-font-family);font-size:var(--vscode-font-size)}body{padding:0 14px 42px;min-width:0}
button,input{font:inherit;color:inherit}.source{margin:0 -14px 14px;padding:9px 14px;border-bottom:1px solid var(--rule);color:var(--muted);font-family:var(--vscode-editor-font-family,monospace);font-size:11px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.document-outline{margin:0 0 24px}.document-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;padding:2px 0 12px}.document-head h1{margin:0 0 3px;font-size:15px;font-weight:600;line-height:1.25}.document-path,.document-status,.outline-meta{color:var(--muted);font-size:10px}.document-status{white-space:nowrap}.outline-list{display:grid;gap:0;margin:0;padding:0;list-style:none;border-top:1px solid var(--rule)}.outline-row{display:grid;grid-template-columns:20px minmax(0,1fr);gap:7px;padding:9px 0;border-bottom:1px solid var(--rule)}.outline-index{padding-top:1px;color:var(--muted);font-family:var(--vscode-editor-font-family,monospace);font-size:10px}.outline-excerpt{font-size:12px;line-height:1.4;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.outline-meta{display:flex;gap:8px;margin-top:3px;font-family:var(--vscode-editor-font-family,monospace);overflow:hidden}.outline-meta>span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.outline-actions{display:flex;gap:10px;margin-top:3px}.badge{padding:0 4px;border:1px solid var(--rule);border-radius:8px}.badge--newer{color:var(--vscode-charts-green)}.badge--unrecorded,.badge--missing{color:var(--vscode-charts-orange)}
.word-list{display:grid;grid-template-columns:minmax(0,1fr);gap:0}.empty{color:var(--muted);font-size:12px;margin:28px 0}
.section-title{margin:0;padding:0 0 8px;color:var(--muted);font-size:10px;font-weight:600;text-transform:uppercase;letter-spacing:.1em}
.word-row{position:relative;display:grid;grid-template-columns:minmax(0,1fr);gap:8px;margin-left:calc(var(--depth) * 13px);padding:18px 0 21px;border-top:1px solid var(--rule)}.word-row[style*="--depth:0"]{margin-left:0}.word-row:not([style*="--depth:0"])::before{content:"";position:absolute;left:-13px;top:0;bottom:0;border-left:1px solid var(--rule)}
.word-head{display:flex;align-items:baseline;min-width:0;gap:8px}.rag{appearance:none;background:transparent;border:0;border-radius:0;padding:0;text-align:left;font-family:var(--vscode-editor-font-family,monospace);font-size:16px;font-weight:600;line-height:1.2;cursor:pointer;overflow-wrap:anywhere}.rag:hover{text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:4px}.rag:focus-visible,.meaning:focus-visible,.utility:focus-visible,input:focus-visible,summary:focus-visible{outline:1px solid var(--vscode-focusBorder);outline-offset:3px}.rag:disabled{cursor:default;color:inherit}.rag:disabled:hover{text-decoration:none}.count{color:var(--muted);font-family:var(--vscode-editor-font-family,monospace);font-size:11px;white-space:nowrap}
.sequence{display:grid;grid-template-columns:auto minmax(12px,1fr) auto auto;align-items:end;column-gap:5px;font-family:var(--vscode-editor-font-family,monospace);font-size:12px;line-height:1.55}.delimiter,.version{white-space:nowrap}.meaning{min-width:12px;min-height:1.55em;padding:0 1px;border:0;border-bottom:1px solid var(--rule);background:transparent;color:inherit;white-space:pre-wrap;overflow-wrap:anywhere;caret-color:var(--vscode-editorCursor-foreground)}.meaning[contenteditable]{cursor:text}.meaning--unresolved{border-bottom:2px solid var(--unresolved)}.meaning--blocked{border-bottom:2px dashed var(--unresolved)}.row-status{min-height:1.4em;color:var(--muted);font-size:11px;line-height:1.4}.meaning--blocked+.version~.delimiter,.word-row:has(.meaning--blocked) .row-status{color:var(--unresolved)}
.utility{appearance:none;border:0;border-radius:0;background:transparent;padding:4px 0;color:var(--muted);font-family:var(--vscode-editor-font-family,monospace);font-size:11px;text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:3px;cursor:pointer}.repair{margin:0 0 18px}.archive{margin-top:44px;border-top:1px solid var(--rule)}summary{padding:13px 0;cursor:pointer;color:var(--muted);font-family:var(--vscode-editor-font-family,monospace);font-size:11px;text-transform:uppercase;letter-spacing:.12em}.archive-tools{padding:7px 0 20px}.archive-search{display:block;width:100%;padding:5px 0;border:0;border-radius:0;border-bottom:1px solid var(--rule);background:transparent;color:inherit;font-family:var(--vscode-editor-font-family,monospace);outline:none}.archive-search::placeholder{color:var(--muted)}.archive-search:focus{border-bottom-color:var(--vscode-focusBorder)}.word-row--archive{margin-left:0;padding-block:13px}.word-row--archive .rag{font-size:18px;letter-spacing:-.035em}.word-row--archive .sequence{font-size:11px}
.input-controls{margin:0 0 24px;padding:0 0 18px;border-bottom:1px solid var(--rule)}.input-actions{display:flex;flex-wrap:wrap;gap:4px 14px}.input-help{margin:8px 0 0;color:var(--muted);font-size:11px;line-height:1.45}
.input-status{margin:8px 0;color:var(--vscode-foreground);font-size:12px;line-height:1.45}.input-target{display:block;margin-top:3px;color:var(--muted);font-family:var(--vscode-editor-font-family,monospace);font-size:10px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.camera-preview{display:block;width:100%;max-height:230px;margin:10px 0 8px;border:1px solid var(--rule);background:#160b20;object-fit:contain}.camera-preview[hidden]{display:none}.recording-pill{display:inline-block;margin-left:8px;padding:1px 6px;border-radius:10px;background:#7b2cbf;color:#fff;font-size:9px;letter-spacing:.08em;text-transform:uppercase}.choice-list{display:grid;gap:5px;margin:10px 0;padding:0;list-style:none}.choice-button{width:100%;padding:6px 8px;border:1px solid var(--rule);background:transparent;color:inherit;text-align:left;cursor:pointer}.choice-number{display:inline-block;width:24px;color:var(--vscode-charts-purple,#c586c0);font-weight:700}.input-secondary{margin-top:8px}.input-secondary .utility{margin-right:12px}
@media (min-width:430px){body{padding-inline:20px}.source{margin-inline:-20px;padding-inline:20px}.word-row{grid-template-columns:minmax(130px,.72fr) minmax(0,1.28fr);column-gap:24px;align-items:start}.row-status{grid-column:2}.sequence{padding-top:2px}}
@media (prefers-reduced-motion:reduce){*{scroll-behavior:auto!important}}
@media (forced-colors:active){.meaning--unresolved,.meaning--blocked{border-bottom-color:LinkText}.word-row,.source,.archive{border-color:CanvasText}}
`;

const VIEWER_SCRIPT = String.raw`
const vscode=acquireVsCodeApi();
const initial=JSON.parse(document.querySelector('#initial-model').textContent);
let model=initial;
let multimodal=JSON.parse(document.querySelector('#initial-multimodal')?.textContent||'null');
let persisted=vscode.getState()||{};
const drafts=persisted.drafts&&typeof persisted.drafts==='object'?persisted.drafts:{};
const operations=new Map();
const focused=document.querySelector('#focused');
const archive=document.querySelector('#archive-list');
const details=document.querySelector('#archive');
const search=document.querySelector('#archive-search');
if(details)details.open=Boolean(persisted.archiveOpen);
if(search){search.value=typeof persisted.search==='string'?persisted.search:'';}
function persist(){vscode.setState({drafts,archiveOpen:Boolean(details?.open),search:search?.value||''});}
function setText(node,text){if(node.textContent!==text)node.textContent=text;}
function child(tag,className,text){const node=document.createElement(tag);if(className)node.className=className;if(text!==undefined)node.textContent=text;return node;}
function patchOutline(outline){const host=document.querySelector('#document-outline-host');if(!host)return;host.replaceChildren();if(!outline)return;const section=child('section','document-outline');section.setAttribute('aria-label','Document outline');const head=child('header','document-head');const heading=child('div');heading.append(child('h1','',outline.title),child('div','document-path',outline.path));head.append(heading,child('span','document-status',outline.status));section.append(head);const list=child('ol','outline-list');outline.sequences.forEach((sequence,index)=>{const row=child('li','outline-row');row.append(child('div','outline-index',String(index+1)));const body=child('div','outline-body');body.append(child('div','outline-excerpt',sequence.excerpt));const meta=child('div','outline-meta');meta.append(child('span','',sequence.sourcePath||'detached'),child('span','',sequence.pinnedBlob.slice(0,10)));if(sequence.updateState!=='current')meta.append(child('span','badge badge--'+sequence.updateState,sequence.updateState));body.append(meta);if(sequence.updateState==='newer'||sequence.updateState==='unrecorded'){const actions=child('span','outline-actions');const compare=child('button','utility','compare');compare.dataset.action='compare-sequence';compare.dataset.sequenceId=sequence.sequenceId;actions.append(compare);if(sequence.updateState==='newer'){const apply=child('button','utility','apply');apply.dataset.action='apply-sequence';apply.dataset.sequenceId=sequence.sequenceId;actions.append(apply);}body.append(actions);}row.append(body);list.append(row);});section.append(list);host.append(section);}
function rowNode(row){
  const root=child('div','word-row'+(row.current?'':' word-row--archive'));
  root.dataset.key=row.key;root.dataset.handle=row.handle;root.style.setProperty('--depth',String(row.depth));
  const head=child('div','word-head');const rag=child('button','rag','^'+row.handle);rag.dataset.action='reveal';rag.disabled=!row.current;head.append(rag);
  if(row.useCount>1){const count=child('span','count','×'+row.useCount);count.setAttribute('aria-label',row.useCount+' uses');head.append(count);}root.append(head);
  const sequence=child('div','sequence');const left=child('span','delimiter','{<');left.setAttribute('aria-hidden','true');sequence.append(left);
  const meaning=child('div','meaning'+(row.definition===null?' meaning--unresolved':'')+(row.failure!==null?' meaning--blocked':''),row.definition||'');meaning.setAttribute('aria-label','Meaning for '+row.handle+(row.readOnlyReason?', '+row.readOnlyReason:''));
  if(row.editable){meaning.contentEditable='plaintext-only';meaning.setAttribute('role','textbox');meaning.setAttribute('aria-multiline','true');meaning.dataset.original=row.definition||'';meaning.spellcheck=true;}else{meaning.tabIndex=0;}sequence.append(meaning);
  const n=row.selectedVersion??row.activeVersion??1;sequence.append(child('span','version',' ^def-v'+n+(row.historical?'':'(active)')));const right=child('span','delimiter','>}');right.setAttribute('aria-hidden','true');sequence.append(right);root.append(sequence);
  const status=child('div','row-status',row.failure||(row.historical?'historical · read only':row.frozen?'frozen · read only':''));status.setAttribute('role','status');status.setAttribute('aria-live','polite');root.append(status);return root;
}
function operationFor(row){return operations.get(row.key);}
function updateRow(node,row){
  node.className='word-row'+(row.current?'':' word-row--archive');node.style.setProperty('--depth',String(row.depth));
  const count=node.querySelector('.count');if(row.useCount>1){if(count)setText(count,'×'+row.useCount);else{const next=child('span','count','×'+row.useCount);node.querySelector('.word-head')?.append(next);}}else count?.remove();
  const meaning=node.querySelector('.meaning');const mustEdit=Boolean(meaning?.isContentEditable);if(!meaning||mustEdit!==row.editable)return rowNode(row);
  meaning.className='meaning'+(row.definition===null?' meaning--unresolved':'')+(row.failure!==null?' meaning--blocked':'');meaning.setAttribute('aria-label','Meaning for '+row.handle+(row.readOnlyReason?', '+row.readOnlyReason:''));
  const held=drafts[row.key];if(row.editable){meaning.dataset.original=row.definition||'';if(document.activeElement!==meaning&&typeof held!=='string')setText(meaning,row.definition||'');}else setText(meaning,row.definition||'');
  const n=row.selectedVersion??row.activeVersion??1;setText(node.querySelector('.version'),' ^def-v'+n+(row.historical?'':'(active)'));
  const op=operationFor(row);const status=op?.message??row.failure??(row.historical?'historical · read only':row.frozen?'frozen · read only':'');setText(node.querySelector('.row-status'),status);
  return node;
}
function patchList(container,rows){if(!container)return;const existing=new Map(Array.from(container.querySelectorAll(':scope > .word-row')).map(node=>[node.dataset.key,node]));for(const row of rows){let node=existing.get(row.key);if(node){existing.delete(row.key);node=updateRow(node,row);}else node=rowNode(row);container.append(node);const draft=drafts[row.key];const meaning=node.querySelector('.meaning[contenteditable]');if(meaning&&typeof draft==='string'&&document.activeElement!==meaning)setText(meaning,draft);}for(const node of existing.values())node.remove();}
function patch(next){model=next;const source=document.querySelector('#source');if(source)setText(source,next.ok?next.document:(next.document||''));const error=document.querySelector('#viewer-error');if(error){error.hidden=next.ok;setText(error,next.ok?'':next.message);}if(!next.ok){patchOutline(null);patchList(focused,[]);patchList(archive,[]);return;}patchOutline(next.outline);const current=next.rows.filter(row=>row.current);const archived=next.rows.filter(row=>!row.current);patchList(focused,current);patchList(archive,archived);const empty=document.querySelector('#empty');if(empty)empty.hidden=current.length!==0;const repair=document.querySelector('#repair');if(repair)repair.hidden=!current.some(row=>row.repairable);filterArchive();}
function filterArchive(){if(!archive)return;const q=(search?.value||'').trim().toLocaleLowerCase();for(const node of archive.querySelectorAll(':scope > .word-row'))node.hidden=q!==''&&!String(node.dataset.handle).toLocaleLowerCase().includes(q);persist();}
function patchMultimodal(next){patchTeaching(next);multimodal=next;const controls=document.querySelector('#multimodal-controls');if(!controls||!next)return;const status=document.querySelector('#multimodal-status');if(status)setText(status,next.message||'');const target=document.querySelector('#multimodal-target');if(target){setText(target,next.target||'No fixed target');target.title=next.target||'';}const pill=document.querySelector('#multimodal-pill');if(pill){pill.hidden=!next.active;setText(pill,next.phase==='awaiting-number'?'choose 1–5':next.phase.replaceAll('-',' '));}const preview=document.querySelector('#multimodal-preview');if(preview){if(next.previewDataUrl){preview.src=next.previewDataUrl;preview.hidden=false;}else{preview.removeAttribute('src');preview.hidden=true;}}const choices=document.querySelector('#multimodal-choices');if(choices){choices.replaceChildren();(next.candidates||[]).slice(0,5).forEach((candidate,index)=>{const item=child('li');const button=child('button','choice-button');button.dataset.action='multimodal-choose-'+String(index+1);button.append(child('span','choice-number',String(index+1)),document.createTextNode('^'+candidate.rag));item.append(button);choices.append(item);});choices.hidden=!(next.candidates?.length>0);}const teach=document.querySelector('#multimodal-teaching');if(teach){setText(teach,next.teaching?next.teaching.label+': '+next.teaching.accepted+' accepted; '+next.teaching.required+' required, '+next.teaching.maximum+' maximum':'');teach.hidden=!next.teaching;}const modelNode=document.querySelector('#multimodal-model');if(modelNode)setText(modelNode,next.modelInstalled?'SignRep · private local model':'Landmark fallback · install SignRep for ASL embeddings');}
function rowFor(node){return model.ok?model.rows.find(row=>row.key===node.closest('.word-row')?.dataset.key):undefined;}
function putDraft(row,meaning){operations.delete(row.key);drafts[row.key]=meaning.innerText.replace(/\r\n/g,'\n');persist();}
function clearDraft(row){delete drafts[row.key];persist();}
function restore(row,meaning){operations.delete(row.key);clearDraft(row);setText(meaning,meaning.dataset.original||'');setText(meaning.closest('.word-row').querySelector('.row-status'),'');meaning.focus();const selection=window.getSelection();if(selection){const range=document.createRange();range.selectNodeContents(meaning);range.collapse(false);selection.removeAllRanges();selection.addRange(range);}}
function commit(row,meaning){const text=meaning.innerText.replace(/\r\n/g,'\n');drafts[row.key]=text;persist();operations.set(row.key,{state:'pending',message:'writing…'});setText(meaning.closest('.word-row').querySelector('.row-status'),'writing…');vscode.postMessage({type:'save',documentUri:model.documentUri,handle:row.handle,definitionText:text});}
document.body.addEventListener('input',event=>{const meaning=event.target.closest?.('.meaning[contenteditable]');if(!meaning)return;const row=rowFor(meaning);if(row)putDraft(row,meaning);});
document.body.addEventListener('keydown',event=>{const meaning=event.target.closest?.('.meaning[contenteditable]');if(!meaning)return;const row=rowFor(meaning);if(!row)return;if(event.key==='Enter'&&!event.shiftKey){event.preventDefault();commit(row,meaning);}else if(event.key==='Escape'){event.preventDefault();restore(row,meaning);}});
function patchTeaching(next){if(!next)return;const take=document.querySelector('#teaching-boundary');if(take){take.disabled=!next.teaching||!['teaching-waiting','teaching-recording'].includes(next.phase);setText(take,next.phase==='teaching-recording'?'save take':next.phase==='recognizing'?'checking take…':'record take');}const cancel=document.querySelector('#cancel-teaching');if(cancel)cancel.hidden=!next.teaching;const boundary=document.querySelector('#thought-boundary');if(boundary)boundary.disabled=!next.active||!!next.teaching;const names=document.querySelector('#taught-rags');if(names){names.replaceChildren();for(const rag of next.taughtRags||[]){const item=document.createElement('option');item.value=rag;names.append(item);}}}
document.body.addEventListener('click',event=>{const action=event.target.closest?.('[data-monitor]');if(action)vscode.postMessage({type:'monitor-'+action.dataset.monitor});});
document.addEventListener('keydown',event=>{if(event.defaultPrevented||event.metaKey||event.ctrlKey||event.altKey||!multimodal?.candidates?.length||!/^[1-5]$/.test(event.key))return;const editable=event.target.closest?.('input,textarea,select,[contenteditable]');if(editable)return;const choice=Number(event.key);if(choice>multimodal.candidates.length)return;event.preventDefault();vscode.postMessage({type:'multimodal-choose-'+event.key});});
document.body.addEventListener('click',event=>{const action=event.target.closest?.('[data-action]');if(!action)return;if(action.dataset.action?.startsWith('multimodal-')){vscode.postMessage({type:action.dataset.action,rag:action.dataset.action==='multimodal-teach'?document.querySelector('#teach-rag')?.value:undefined});return;}if(action.dataset.action==='repair'){vscode.postMessage({type:'repair',documentUri:model.documentUri});return;}if(action.dataset.action==='compare-sequence'||action.dataset.action==='apply-sequence'){vscode.postMessage({type:action.dataset.action,documentUri:model.documentUri,sequenceId:action.dataset.sequenceId});return;}const row=rowFor(action);if(row&&action.dataset.action==='reveal')vscode.postMessage({type:'reveal',documentUri:model.documentUri,handle:row.handle});});
search?.addEventListener('input',filterArchive);details?.addEventListener('toggle',persist);
window.addEventListener('message',event=>{const message=event.data;if(message?.type==='monitor-state'){const status=document.querySelector('#writing-monitor-status');if(status)setText(status,message.state.message);return;}if(message?.type==='model'){patch(message.model);return;}if(message?.type==='multimodal-state'){patchMultimodal(message.state);return;}if(message?.type!=='operation'||!model.ok||message.documentUri!==model.documentUri)return;const row=model.rows.find(candidate=>candidate.handle===message.handle);if(!row)return;operations.set(row.key,message);const node=document.querySelector('.word-row[data-key="'+CSS.escape(row.key)+'"]');if(message.state==='success')clearDraft(row);if(node)setText(node.querySelector('.row-status'),message.message);});
patch(initial);
patchMultimodal(multimodal);
`;

const STOPPED_MULTIMODAL_STATE: MultimodalViewState = { active: false, phase: "stopped", message: "Ready to start voice and ASL input.", modelId: "renown-landmark-fallback-v2", modelInstalled: false };

function renderMultimodalControls(state: MultimodalViewState): string {
  const candidates = (state.candidates ?? []).slice(0, 5).map((candidate, index) => `<li><button class="choice-button" data-action="multimodal-choose-${String(index + 1)}"><span class="choice-number">${String(index + 1)}</span>^${escapeHtml(candidate.rag)}</button></li>`).join("");
  return `<section id="multimodal-controls" class="input-controls" aria-label="Voice and sign input"><h2 class="section-title">Voice + your signs<span id="multimodal-pill" class="recording-pill"${state.active ? "" : " hidden"}>${escapeHtml(state.phase.replace(/-/g, " "))}</span></h2><img id="multimodal-preview" class="camera-preview" alt="Live camera preview for ASL input"${state.previewDataUrl === undefined ? " hidden" : ` src="${escapeHtml(state.previewDataUrl)}"`}><p id="multimodal-status" class="input-status" role="status" aria-live="polite">${escapeHtml(state.message)}</p><span id="multimodal-target" class="input-target" title="${escapeHtml(state.target ?? "")}">${escapeHtml(state.target ?? "No fixed target")}</span><div class="input-actions"><button class="utility" data-action="multimodal-start-external">start with Fluid Voice</button><button class="utility" data-action="multimodal-start">start Renown voice</button><button id="thought-boundary" class="utility" data-action="multimodal-boundary">open / close thought</button><button class="utility" data-action="multimodal-stop">stop input</button><label class="input-help" for="teach-rag">Meaning to sign</label><input id="teach-rag" class="archive-search" list="taught-rags" maxlength="80" placeholder="memory or scene-change" aria-label="Rag name to teach"><datalist id="taught-rags"></datalist><button class="utility" data-action="multimodal-teach">teach this rag</button><button id="teaching-boundary" class="utility" data-action="multimodal-take-boundary" disabled>record take</button><button id="cancel-teaching" class="utility" data-action="multimodal-cancel-teaching" hidden>cancel lesson</button><button class="utility" data-action="multimodal-calibrate-numbers">calibrate ASL 1–5</button><button class="utility" data-action="multimodal-forget">forget association</button></div><p id="multimodal-teaching" class="input-help"${state.teaching === undefined ? " hidden" : ""}>${state.teaching === undefined ? "" : `${escapeHtml(state.teaching.label)}: ${String(state.teaching.accepted)} accepted; ${String(state.teaching.required)} required, ${String(state.teaching.maximum)} maximum`}</p><ol id="multimodal-choices" class="choice-list"${candidates === "" ? " hidden" : ""}>${candidates}</ol><div class="input-secondary"><button class="utility" data-action="multimodal-install-model">${state.modelInstalled ? "SignRep installed" : "install private SignRep model"}</button><button class="utility" data-action="multimodal-train-model">train personal model</button><button class="utility" data-action="multimodal-export-archive">export dataset</button><button class="utility" data-action="multimodal-backup-archive">encrypted backup</button><button class="utility" data-action="multimodal-move-archive">move archive</button><button class="utility" data-action="multimodal-purge-archive">purge recordings</button></div><p class="input-help">Open a thought, dictate, sign its meaning, then close the thought. Fluid Voice handles your speech while Renown learns your signs.</p><p id="multimodal-model" class="input-help">${state.modelInstalled ? "SignRep · private local model" : "Landmark fallback · install SignRep for ASL embeddings"}</p></section>`;
}

export function renderDefinitionViewerHtml(model: DefinitionViewerModel, nonce: string, cspSource: string, multimodal: MultimodalViewState | boolean = false, monitor: WritingMonitorState | null = null): string {
  const currentRows = model.ok ? model.rows.filter((item) => item.current) : [];
  const archiveRows = model.ok ? model.rows.filter((item) => !item.current) : [];
  const repair = model.ok && currentRows.some((item) => item.repairable);
  const source = model.document ?? "";
  return [
    "<!doctype html><html><head>",
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src ${escapeHtml(cspSource)} 'nonce-${escapeHtml(nonce)}'; script-src 'nonce-${escapeHtml(nonce)}';">`,
    `<meta name="viewport" content="width=device-width,initial-scale=1"><style nonce="${escapeHtml(nonce)}">${VIEWER_STYLES}</style></head><body>`,
    `<div id="source" class="source" title="${escapeHtml(source)}">${escapeHtml(source)}</div>`,
    multimodal === false ? "" : renderMultimodalControls(multimodal === true ? STOPPED_MULTIMODAL_STATE : multimodal),
    monitor === null ? "" : `<section aria-label="Writing monitor" class="input-controls"><h2 class="section-title">Writing session</h2><p id="writing-monitor-status" class="input-help">${escapeHtml(monitor.message)}</p><div class="input-actions"><button class="utility" data-monitor="start">start monitor</button><button class="utility" data-monitor="friction">mark interruption</button><button class="utility" data-monitor="report">session report</button><button class="utility" data-monitor="stop">stop monitor</button></div><p class="input-help">Local counts and timings. Your manuscript is not copied.</p></section>`,
    `<div id="document-outline-host">${renderOutline(model.ok ? model.outline : null)}</div>`,
    `<p id="viewer-error" class="empty"${model.ok ? " hidden" : ""}>${model.ok ? "" : escapeHtml(model.message)}</p>`,
    `<h2 class="section-title">Current rags and meanings</h2>`,
    `<button id="repair" class="utility repair" data-action="repair"${repair ? "" : " hidden"}>repair missing cards</button>`,
    `<main id="focused" class="word-list" aria-label="Rags in the tracked source">${currentRows.map(renderRow).join("")}</main>`,
    `<p id="empty" class="empty"${currentRows.length === 0 ? "" : " hidden"}>No rags in the tracked source.</p>`,
    `<details id="archive" class="archive"><summary>corpus archive · ${String(archiveRows.length)}</summary><div class="archive-tools"><input id="archive-search" class="archive-search" type="search" autocomplete="off" aria-label="Search corpus archive" placeholder="search ^rag"></div><div id="archive-list" class="word-list">${archiveRows.map(renderRow).join("")}</div></details>`,
    `<script id="initial-model" type="application/json" nonce="${escapeHtml(nonce)}">${jsonForHtml(model)}</script>`,
    `<script id="initial-multimodal" type="application/json" nonce="${escapeHtml(nonce)}">${jsonForHtml(multimodal === false ? null : multimodal === true ? STOPPED_MULTIMODAL_STATE : multimodal)}</script>`,
    `<script nonce="${escapeHtml(nonce)}">${VIEWER_SCRIPT}</script>`,
    "</body></html>",
  ].join("");
}

export interface DefinitionViewerOptions {
  readonly corpusFor: (document: vscode.TextDocument) => string | null;
  readonly lensFor: (uri: string) => VersionChoice;
  readonly corpusChanged: (corpusRoot: string) => void;
  readonly outlineFor?: (document: vscode.TextDocument) => DocumentOutline | null;
  readonly multimodalAction?: (action: MultimodalAction, rag?: string) => void | Promise<void>;
  readonly multimodalState?: () => MultimodalViewState;
  readonly monitorAction?: (action: WritingMonitorAction) => void | Promise<void>;
  readonly monitorState?: () => WritingMonitorState;
  readonly onRender?: (uri: string, durationMs: number) => void;
}

interface ViewerMessage {
  readonly type?: "repair" | "save" | "reveal" | "compare-sequence" | "apply-sequence" | `multimodal-${MultimodalAction}` | `monitor-${WritingMonitorAction}`;
  readonly rag?: string;
  readonly documentUri?: string;
  readonly handle?: string;
  readonly definitionText?: string;
  readonly sequenceId?: string;
}

export class DefinitionViewerController implements vscode.WebviewViewProvider, vscode.Disposable {
  #view: vscode.WebviewView | null = null;
  #document: vscode.TextDocument | null = null;
  #documentUri: string | null = null;
  #lastModel: DefinitionViewerModel = { ok: false, message: "Open a writable Renown source to begin." };
  #multimodalState: MultimodalViewState | null = null;
  #renderTimer: ReturnType<typeof setTimeout> | null = null;
  #dirty = true;
  readonly #disposables: vscode.Disposable[] = [];
  readonly #api: typeof import("vscode");

  constructor(private readonly options: DefinitionViewerOptions, api?: typeof import("vscode")) {
    this.#api = api ?? vscodeApi();
    this.#multimodalState = options.multimodalState?.() ?? null;
  }

  install(context: vscode.ExtensionContext): void {
    const api = this.#api;
    const provider = api.window.registerWebviewViewProvider(RENOWN_SIDECAR_VIEW_ID, this, {
      webviewOptions: { retainContextWhenHidden: true },
    });
    this.#disposables.push(provider);
    this.#disposables.push(api.window.onDidChangeActiveTextEditor((editor) => this.follow(editor, false)));
    this.#disposables.push(api.workspace.onDidChangeTextDocument((event) => {
      if (event.document.uri.toString() !== this.#documentUri) return;
      this.#document = event.document;
      this.#dirty = true;
      // {<Fluid Voice produces bursts of edits. Batch visible refreshes and defer hidden work; never synchronously rebuild the corpus viewer for every partial. ^why ^dictation ^performance>}
      if (this.#view?.visible !== true || this.#renderTimer !== null) return;
      this.#renderTimer = setTimeout(() => { this.#renderTimer = null; this.render(); }, 180);
    }));
    context.subscriptions.push(this, ...this.#disposables);
    this.follow(api.window.activeTextEditor, false);
  }

  resolveWebviewView(webviewView: vscode.WebviewView): void {
    this.#view = webviewView;
    this.#lastModel = this.measuredModel();
    this.#dirty = false;
    webviewView.title = "renown";
    webviewView.webview.options = { enableScripts: true };
    const nonce = randomBytes(16).toString("hex");
    webviewView.webview.html = renderDefinitionViewerHtml(this.#lastModel, nonce, webviewView.webview.cspSource, this.#multimodalState ?? (this.options.multimodalAction !== undefined), this.options.monitorState?.() ?? null);
    this.#disposables.push(webviewView.webview.onDidReceiveMessage((message: ViewerMessage) => { void this.receive(message); }));
    this.#disposables.push(webviewView.onDidChangeVisibility(() => {
      if (!webviewView.visible) return;
      this.follow(this.#api.window.activeTextEditor, false);
      if (this.#dirty) this.render();
      void webviewView.webview.postMessage({ type: "model", model: this.#lastModel });
      if (this.#multimodalState !== null) void webviewView.webview.postMessage({ type: "multimodal-state", state: this.#multimodalState });
    }));
    this.#disposables.push(webviewView.onDidDispose(() => {
      if (this.#view === webviewView) this.#view = null;
    }));
  }

  private eligible(editor: vscode.TextEditor | undefined): editor is vscode.TextEditor {
    if (editor === undefined) return false;
    const document = editor.document;
    const source = document.uri.scheme === "file" && document.languageId === "renown" && document.uri.fsPath.endsWith(".rn");
    const projection = document.uri.scheme === "reknown-rnd"
      && document.languageId === "renown";
    if (!source && !projection) return false;
    const corpusRoot = this.options.corpusFor(document);
    return corpusRoot !== null && !isCanonicalDefinitionDocument(corpusRoot, document.uri.fsPath);
  }

  follow(editor: vscode.TextEditor | undefined, explicit: boolean): void {
    if (this.eligible(editor)) {
      const nextUri = editor.document.uri.toString();
      const changed = nextUri !== this.#documentUri;
      this.#document = editor.document;
      this.#documentUri = nextUri;
      if (changed || explicit) this.render();
    } else if (explicit && this.#document === null) {
      void this.#api.window.showInformationMessage("Renown: no tracked writable .rn document or Reknown projection.");
    }
  }

  reveal(): void {
    this.follow(this.#api.window.activeTextEditor, true);
    void this.#api.commands.executeCommand(`${RENOWN_SIDECAR_VIEW_ID}.focus`);
  }

  updateMultimodalState(state: MultimodalViewState): void {
    this.#multimodalState = state;
    void this.#view?.webview.postMessage({ type: "multimodal-state", state });
  }

  updateMonitorState(state: WritingMonitorState): void {
    void this.#view?.webview.postMessage({ type: "monitor-state", state });
  }

  private async receive(message: ViewerMessage): Promise<void> {
    if (message.type?.startsWith("monitor-") === true) {
      const action = message.type.slice("monitor-".length) as WritingMonitorAction;
      if (["start", "stop", "friction", "report"].includes(action)) await this.options.monitorAction?.(action);
      return;
    }
    if (message.type?.startsWith("multimodal-") === true) {
      const action = message.type.slice("multimodal-".length) as MultimodalAction;
      if (["start", "start-external", "stop", "teach", "take-boundary", "cancel-teaching", "boundary", "forget", "calibrate-numbers", "install-model", "train-model", "export-archive", "backup-archive", "move-archive", "purge-archive", "choose-1", "choose-2", "choose-3", "choose-4", "choose-5"].includes(action)) {
        await this.options.multimodalAction?.(action, typeof message.rag === "string" ? message.rag : undefined);
      }
      return;
    }
    if (this.#document === null || this.#documentUri === null || message.documentUri !== this.#documentUri) return;
    const api = this.#api;
    if ((api.workspace as typeof api.workspace & { isTrusted?: boolean }).isTrusted === false
      && (message.type === "repair" || message.type === "save" || message.type === "apply-sequence")) {
      void api.window.showErrorMessage("Trust this workspace before changing Reknown documents or definitions.");
      return;
    }
    const corpusRoot = this.options.corpusFor(this.#document);
    if (corpusRoot === null) return;
    if ((message.type === "compare-sequence" || message.type === "apply-sequence") && typeof message.sequenceId === "string") {
      const command = message.type === "compare-sequence" ? "renown.compareSequenceRevision" : "renown.applySequenceUpdate";
      await api.commands.executeCommand(command, this.#document.uri, message.sequenceId);
      return;
    }
    if (message.type === "repair") {
      const analysis = analyzeAuthoringDocument(corpusRoot, this.#document.uri.fsPath, this.#document.getText(), process.env);
      if (!analysis.ok) {
        void api.window.showErrorMessage(analysis.message);
        return;
      }
      const missing = analysis.obligations.filter((obligation) => obligation.state.kind === "missing-card");
      const outcome = ensureCanonicalDefinitionCards(corpusRoot, missing.map((obligation) => ({ handle: obligation.handle })), {
        operation: "repair-document-definitions",
        subject: `chore(renown): repair definitions for ${relativeDocumentPath(corpusRoot, this.#document.uri.fsPath)}`,
      });
      if (!outcome.ok) void api.window.showErrorMessage(outcome.message);
      else if (outcome.changed) this.options.corpusChanged(corpusRoot);
      else this.render();
      return;
    }
    if (typeof message.handle !== "string") return;
    const model = this.model();
    if (!model.ok) return;
    const row = model.rows.find((item) => item.handle === message.handle && item.current);
    if (row === undefined) return;
    if (message.type === "reveal") {
      await this.revealOccurrence(row);
      return;
    }
    if (message.type !== "save" || typeof message.definitionText !== "string" || !row.editable) return;
    void this.#view?.webview.postMessage({ type: "operation", documentUri: this.#documentUri, handle: row.handle, state: "pending", message: "writing…" });
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    const outcome = saveResolutionPanel(corpusRoot, this.#document.uri.fsPath, this.#document.getText(), {
      handle: row.handle,
      definitionText: message.definitionText,
    }, process.env);
    if (!outcome.ok) {
      void this.#view?.webview.postMessage({ type: "operation", documentUri: this.#documentUri, handle: row.handle, state: "failure", message: outcome.message });
      return;
    }
    void this.#view?.webview.postMessage({ type: "operation", documentUri: this.#documentUri, handle: row.handle, state: "success", message: `saved · def-v${String(outcome.version)}` });
    this.options.corpusChanged(corpusRoot);
  }

  private async revealOccurrence(row: DefinitionViewerRow): Promise<void> {
    if (this.#document === null || row.firstStartByte === null || row.firstEndByte === null) return;
    const editor = await this.#api.window.showTextDocument(this.#document, { preview: false, preserveFocus: false });
    const bytes = Buffer.from(this.#document.getText(), "utf8");
    const startOffset = bytes.subarray(0, row.firstStartByte).toString("utf8").length;
    const endOffset = bytes.subarray(0, row.firstEndByte).toString("utf8").length;
    const start = this.#document.positionAt(startOffset);
    const end = this.#document.positionAt(endOffset);
    const range = new this.#api.Range(start, end);
    editor.selection = new this.#api.Selection(start, end);
    editor.revealRange(range, this.#api.TextEditorRevealType.InCenterIfOutsideViewport);
  }

  private model(): DefinitionViewerModel {
    if (this.#document === null || this.#documentUri === null) return this.#lastModel;
    const corpusRoot = this.options.corpusFor(this.#document);
    if (corpusRoot === null) {
      return { ok: false, message: "Renown: this document is not inside an active corpus.", documentUri: this.#documentUri };
    }
    const model = buildDefinitionViewerModel(
      corpusRoot,
      this.#document.uri.fsPath,
      this.#document.getText(),
      this.options.lensFor(this.#documentUri),
      process.env,
      this.#documentUri,
      this.options.outlineFor?.(this.#document) ?? null,
    );
    if (!model.ok || (this.#api.workspace as unknown as { isTrusted?: boolean }).isTrusted !== false) return model;
    return {
      ...model,
      rows: model.rows.map((row) => row.current ? { ...row, editable: false, repairable: false, readOnlyReason: "untrusted workspace" } : row),
    };
  }

  notifyCorpusChanged(corpusRoot: string): void {
    if (this.#document === null || this.options.corpusFor(this.#document) !== corpusRoot) return;
    this.render();
  }

  render(): void {
    if (this.#view?.visible !== true) { this.#dirty = true; return; }
    if (this.#renderTimer !== null) { clearTimeout(this.#renderTimer); this.#renderTimer = null; }
    this.#lastModel = this.measuredModel();
    this.#dirty = false;
    void this.#view?.webview.postMessage({ type: "model", model: this.#lastModel });
  }

  private measuredModel(): DefinitionViewerModel {
    const start = performance.now();
    try { return this.model(); }
    finally { if (this.#documentUri !== null) this.options.onRender?.(this.#documentUri, performance.now() - start); }
  }

  dispose(): void {
    if (this.#renderTimer !== null) clearTimeout(this.#renderTimer);
    for (const disposable of this.#disposables.splice(0)) disposable.dispose();
    this.#view = null;
  }
}
