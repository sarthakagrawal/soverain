/**
 * Promoted from products/darksight/web/editor-language.js (typed, behaviour-preserving).
 * Inputs stay `unknown` throughout — these adapters exist to validate hostile
 * language-service JSON, which is exactly what the suite's malformed-input cases
 * exercise; narrowing a parameter to a concrete shape would silently drop that
 * validation.
 */

export interface Position {
  readonly line: number;
  readonly character: number;
}

export interface TextRange {
  readonly start: Position;
  readonly end: Position;
}

export interface TextEdit {
  readonly range: TextRange;
  readonly newText: string;
}

export type TextEditOutcome =
  | { readonly ok: true; readonly text: string; readonly selectionStart: number; readonly selectionEnd: number }
  | { readonly ok: false; readonly message: string };

export interface CompletionView {
  readonly label: string;
  readonly documentation: string;
  readonly item: unknown;
}

export interface HoverView {
  readonly text: string;
}

export interface DefinitionNavigationView {
  readonly descriptor: unknown;
  readonly range: TextRange;
}

export interface InlayHintView {
  readonly label: string;
  readonly position: Position;
}

export interface CodeActionView {
  readonly title: string;
  readonly edits: readonly TextEdit[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isInteger(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 0;
}

function isPosition(value: unknown): value is Position {
  return isRecord(value) && isInteger(value.line) && isInteger(value.character);
}

function isRange(value: unknown): value is TextRange {
  return isRecord(value) && isPosition(value.start) && isPosition(value.end);
}

export function positionAt(text: string, offset: number): Position {
  const bounded = Math.max(0, Math.min(text.length, Number.isInteger(offset) ? offset : 0));
  const before = text.slice(0, bounded);
  const newline = before.lastIndexOf("\n");
  return { line: before.split("\n").length - 1, character: bounded - newline - 1 };
}

export function offsetAt(text: string, position: unknown): number | null {
  if (!isPosition(position)) return null;
  const lines = text.split("\n");
  if (position.line >= lines.length || position.character > lines[position.line]!.length) return null;
  let offset = position.character;
  for (let line = 0; line < position.line; line += 1) offset += lines[line]!.length + 1;
  return offset;
}

interface SnippetSelection {
  readonly offset: number;
  readonly length: number;
}

interface SnippetText {
  readonly text: string;
  readonly selection: SnippetSelection | null;
}

/** {<The `${1:value}` placeholder becomes the selection; every other `$n` marker (including `$0`) erases with no replacement. Only the FIRST `${1:...}` group wins — later ones are left as plain text by the same replace pass. ^invariant ^contract>} */
function snippetText(source: string): SnippetText {
  let firstSelection: SnippetSelection | null = null;
  const text = source
    .replace(/\$\{(\d+):([^}]*)\}/g, (_match: string, index: string, value: string, offset: number) => {
      if (firstSelection === null && Number(index) === 1) firstSelection = { offset, length: value.length };
      return value;
    })
    .replace(/\$(\d+)/g, "");
  return { text, selection: firstSelection };
}

interface PreparedEdit {
  readonly start: number;
  readonly end: number;
  readonly replacement: SnippetText;
}

/**
 * {<Edits apply back-to-front (descending by start, ties broken by descending end) so
 * that an earlier edit's offsets never shift under a later one; disjoint-but-touching
 * ranges are legal, but any edit whose start falls before a later edit's end is a
 * genuine overlap and is refused rather than silently applied in an ambiguous order.
 * ^invariant ^contract>}
 */
export function applyTextEdits(text: string, edits: unknown): TextEditOutcome {
  if (!Array.isArray(edits) || edits.length === 0) return { ok: false, message: "No text edit was supplied." };
  const prepared: PreparedEdit[] = [];
  for (const edit of edits as readonly unknown[]) {
    if (!isRecord(edit) || !isRange(edit.range) || typeof edit.newText !== "string") {
      return { ok: false, message: "The language service returned an invalid text edit." };
    }
    const start = offsetAt(text, edit.range.start);
    const end = offsetAt(text, edit.range.end);
    if (start === null || end === null || end < start) return { ok: false, message: "The language-service edit is outside this document." };
    const replacement = snippetText(edit.newText);
    prepared.push({ start, end, replacement });
  }
  prepared.sort((left, right) => right.start - left.start || right.end - left.end);
  for (let index = 1; index < prepared.length; index += 1) {
    if (prepared[index - 1]!.start < prepared[index]!.end) return { ok: false, message: "The language service returned overlapping edits." };
  }
  let next = text;
  let selectionStart = prepared[0]!.start;
  let selectionEnd = selectionStart;
  for (const edit of prepared) {
    next = `${next.slice(0, edit.start)}${edit.replacement.text}${next.slice(edit.end)}`;
    selectionStart = edit.start + (edit.replacement.selection?.offset ?? edit.replacement.text.length);
    selectionEnd = selectionStart + (edit.replacement.selection?.length ?? 0);
  }
  return { ok: true, text: next, selectionStart, selectionEnd };
}

function markupText(value: string): string {
  return value
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1 — $2")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .trim();
}

export function completionViewModel(items: unknown): readonly CompletionView[] {
  if (!Array.isArray(items)) return [];
  return (items as readonly unknown[]).flatMap((item): readonly CompletionView[] => {
    if (
      !isRecord(item) ||
      typeof item.label !== "string" ||
      item.textEdit === undefined ||
      !isRecord(item.textEdit) ||
      !isRange(item.textEdit.range) ||
      typeof item.textEdit.newText !== "string"
    ) return [];
    const documentation = isRecord(item.documentation) && typeof item.documentation.value === "string"
      ? markupText(item.documentation.value)
      : "";
    return [{ label: item.label, documentation, item }];
  });
}

export function hoverViewModel(hover: unknown): HoverView | null {
  const contents = isRecord(hover) ? hover.contents : undefined;
  const value = isRecord(contents) ? contents.value : undefined;
  return typeof value === "string" ? { text: markupText(value) } : null;
}

/**
 * {<Corpus-containment rule: a definition location resolves only when it is a `file:`
 * URI whose decoded path is the corpus root itself or lives under it (a trailing slash
 * on corpusRoot is tolerated, not required). Every other scheme, and every path
 * outside the root, refuses navigation — this is the boundary that keeps "go to
 * definition" from ever reading outside the open corpus. ^invariant ^contract>}
 */
export function definitionViewModel(location: unknown, corpusRoot: string, documents: unknown): DefinitionNavigationView | null {
  if (!isRecord(location)) return null;
  const uri = location.uri;
  const range = location.range;
  if (typeof uri !== "string" || !isRange(range)) return null;
  let path: string;
  try {
    const url = new URL(uri);
    if (url.protocol !== "file:") return null;
    path = decodeURIComponent(url.pathname);
  } catch {
    return null;
  }
  const root = corpusRoot.endsWith("/") ? corpusRoot.slice(0, -1) : corpusRoot;
  if (path !== root && !path.startsWith(`${root}/`)) return null;
  const relative = path.slice(root.length + 1);
  const descriptor = Array.isArray(documents)
    ? (documents as readonly unknown[]).find((document) => (document as Record<string, unknown>).path === relative)
    : undefined;
  return descriptor === undefined ? null : { descriptor, range };
}

export function inlayHintsViewModel(hints: unknown): readonly InlayHintView[] {
  if (!Array.isArray(hints)) return [];
  return (hints as readonly unknown[]).flatMap((hint): readonly InlayHintView[] => {
    const position = isRecord(hint) ? hint.position : undefined;
    const label = isRecord(hint) ? hint.label : undefined;
    return isPosition(position) && typeof label === "string" ? [{ label, position }] : [];
  });
}

export function codeActionsViewModel(actions: unknown, documentUri: string): readonly CodeActionView[] {
  if (!Array.isArray(actions)) return [];
  return (actions as readonly unknown[]).flatMap((action): readonly CodeActionView[] => {
    const title = isRecord(action) ? action.title : undefined;
    if (typeof title !== "string") return [];
    const edit = isRecord(action) ? action.edit : undefined;
    const changes = isRecord(edit) ? edit.changes : undefined;
    const edits = isRecord(changes) ? changes[documentUri] : undefined;
    return Array.isArray(edits) ? [{ title, edits: edits as readonly TextEdit[] }] : [];
  });
}
