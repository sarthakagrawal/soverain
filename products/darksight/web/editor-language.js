function integer(value) {
  return Number.isInteger(value) && value >= 0;
}

function validPosition(value) {
  return value !== null && typeof value === "object" && integer(value.line) && integer(value.character);
}

function validRange(value) {
  return value !== null && typeof value === "object" && validPosition(value.start) && validPosition(value.end);
}

export function positionAt(text, offset) {
  const bounded = Math.max(0, Math.min(text.length, Number.isInteger(offset) ? offset : 0));
  const before = text.slice(0, bounded);
  const newline = before.lastIndexOf("\n");
  return { line: before.split("\n").length - 1, character: bounded - newline - 1 };
}

export function offsetAt(text, position) {
  if (!validPosition(position)) return null;
  const lines = text.split("\n");
  if (position.line >= lines.length || position.character > lines[position.line].length) return null;
  let offset = position.character;
  for (let line = 0; line < position.line; line += 1) offset += lines[line].length + 1;
  return offset;
}

function snippetText(source) {
  let firstSelection = null;
  const text = source
    .replace(/\$\{(\d+):([^}]*)\}/g, (_match, index, value, offset) => {
      if (firstSelection === null && Number(index) === 1) firstSelection = { offset, length: value.length };
      return value;
    })
    .replace(/\$(\d+)/g, "");
  return { text, selection: firstSelection };
}

export function applyTextEdits(text, edits) {
  if (!Array.isArray(edits) || edits.length === 0) return { ok: false, message: "No text edit was supplied." };
  const prepared = [];
  for (const edit of edits) {
    if (edit === null || typeof edit !== "object" || !validRange(edit.range) || typeof edit.newText !== "string") {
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
    if (prepared[index - 1].start < prepared[index].end) return { ok: false, message: "The language service returned overlapping edits." };
  }
  let next = text;
  let selectionStart = prepared[0].start;
  let selectionEnd = selectionStart;
  for (const edit of prepared) {
    next = `${next.slice(0, edit.start)}${edit.replacement.text}${next.slice(edit.end)}`;
    selectionStart = edit.start + (edit.replacement.selection?.offset ?? edit.replacement.text.length);
    selectionEnd = selectionStart + (edit.replacement.selection?.length ?? 0);
  }
  return { ok: true, text: next, selectionStart, selectionEnd };
}

function markupText(value) {
  return value
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1 — $2")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .trim();
}

export function completionViewModel(items) {
  if (!Array.isArray(items)) return [];
  return items.flatMap((item) => {
    if (item === null || typeof item !== "object" || typeof item.label !== "string" || item.textEdit === undefined || !validRange(item.textEdit.range) || typeof item.textEdit.newText !== "string") return [];
    const documentation = typeof item.documentation?.value === "string" ? markupText(item.documentation.value) : "";
    return [{ label: item.label, documentation, item }];
  });
}

export function hoverViewModel(hover) {
  return typeof hover?.contents?.value === "string" ? { text: markupText(hover.contents.value) } : null;
}

export function definitionViewModel(location, corpusRoot, documents) {
  if (location === null || typeof location !== "object" || typeof location.uri !== "string" || !validRange(location.range)) return null;
  let path;
  try {
    const uri = new URL(location.uri);
    if (uri.protocol !== "file:") return null;
    path = decodeURIComponent(uri.pathname);
  } catch {
    return null;
  }
  const root = corpusRoot.endsWith("/") ? corpusRoot.slice(0, -1) : corpusRoot;
  if (path !== root && !path.startsWith(`${root}/`)) return null;
  const relative = path.slice(root.length + 1);
  const descriptor = Array.isArray(documents) ? documents.find((document) => document.path === relative) : undefined;
  return descriptor === undefined ? null : { descriptor, range: location.range };
}

export function inlayHintsViewModel(hints) {
  if (!Array.isArray(hints)) return [];
  return hints.flatMap((hint) => validPosition(hint?.position) && typeof hint.label === "string"
    ? [{ label: hint.label, position: hint.position }]
    : []);
}

export function codeActionsViewModel(actions, documentUri) {
  if (!Array.isArray(actions)) return [];
  return actions.flatMap((action) => {
    if (typeof action?.title !== "string") return [];
    const edits = action.edit?.changes?.[documentUri];
    return Array.isArray(edits) ? [{ title: action.title, edits }] : [];
  });
}
