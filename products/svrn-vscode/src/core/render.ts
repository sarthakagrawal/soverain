import type { ClassifiedItem, CompiledTarget } from "./compile.js";
import type { PropagationTarget, SvrnConfig } from "./config.js";
import { basename, extname, isAbsolute, relative, sep } from "node:path";
import { markdownProfile, stripDocument } from "../../../../packages/renown-core/src/index.ts";

export function provenanceLine(_item: ClassifiedItem, _workspace = ".", _ratings = true): string {
  const documentPath = corpusRelative(_workspace, _item.item.documentPath);
  const source = _item.item.projection === undefined
    ? `${documentPath}#${spanId(_item.item.sequenceId, _item.item.startByte, _item.item.endByte)}`
    : `${documentPath}#${_item.item.projection.sequenceId}${_item.item.projection.currentPath === null ? "" : ` ← ${corpusRelative(_workspace, _item.item.projection.currentPath)}`}`;
  const ratings = Object.entries(_item.classification.ratings).sort(([left], [right]) => left.localeCompare(right)).map(([name, value]) => `${name} ${value}`);
  return `(svrn: ${source}${!_ratings || ratings.length === 0 ? "" : `; ratings: ${ratings.join(", ")}`})`;
}

export function renderTarget(_target: PropagationTarget, _items: readonly ClassifiedItem[], _config: SvrnConfig, _workspace = "."): CompiledTarget {
  const settled = _items.filter((entry) => entry.classification.kind === "settled");
  const debatable = _items.filter((entry) => entry.classification.kind === "debatable");
  const header = `svrn: generated from ${_workspace}; edits inside this region are overwritten`;
  const raw = (entry: ClassifiedItem): string => `${entry.item.bytes}\n${provenanceLine(entry, _workspace)}`;
  const verbatim = (entry: ClassifiedItem): string => `${entry.item.bytes}\n${provenanceLine(entry, _workspace, false)}`;
  const stripped = (entry: ClassifiedItem): string => {
    const result = stripDocument(entry.item.bytes, { documentId: `${entry.item.sequenceId}.rn` as never, profile: markdownProfile });
    if (!result.ok) return "";
    return `${result.output.trimEnd()}\n${provenanceLine(entry, _workspace)}`;
  };
  const inboxItem = _target.kind !== "proposal-inbox" || _items.length !== 1 ? undefined : inbox(_items[0]!, _workspace, _config.propagation.mode === "verbatim");
  if (_config.propagation.mode === "verbatim") return { targetId: _target.id, region: [header, ..._items.map(verbatim)].join("\n\n"), brief: null, settled: _items.length, debatable: 0, refused: 0, diagnostics: [], ...(inboxItem === undefined ? {} : { inboxItem }) };
  const diagnostics = debatable.map((entry) => {
    const ratings = Object.entries(entry.classification.ratings).sort(([left], [right]) => left.localeCompare(right)).map(([name, value]) => `${name} ${value}`).join(", ");
    return { class: "debatable-in-md-target" as const, message: `debatable guidance cannot enter md target ${_target.id}${ratings === "" ? "" : `; ratings: ${ratings}`}`, path: entry.item.documentPath, startByte: entry.item.startByte, endByte: entry.item.endByte };
  });
  if (_target.form === "md") return { targetId: _target.id, region: [header, ...settled.map(stripped)].join("\n\n"), brief: null, settled: settled.length, debatable: debatable.length, refused: debatable.length, diagnostics, ...(inboxItem === undefined ? {} : { inboxItem }) };
  if (_target.form === "mixed") return { targetId: _target.id, region: [`${header}; ${settled.length} settled, ${debatable.length} debatable`, ...settled.map(stripped), ...debatable.map(raw)].join("\n\n"), brief: null, settled: settled.length, debatable: debatable.length, refused: 0, diagnostics: [], ...(inboxItem === undefined ? {} : { inboxItem }) };
  if (_target.form === "rn") return { targetId: _target.id, region: [header, ..._items.map(raw)].join("\n\n"), brief: null, settled: settled.length, debatable: debatable.length, refused: 0, diagnostics: [], ...(inboxItem === undefined ? {} : { inboxItem }) };
  const extension = extname(_target.path);
  const briefPath = `${extension === "" ? _target.path : _target.path.slice(0, -extension.length)}.svrn${_config.compile.briefExtension}`;
  const link = debatable.length === 0 ? null : `Debatable guidance (assessment below 1): ${briefPath}`;
  return {
    targetId: _target.id,
    region: [header, ...settled.map(stripped), ...(link === null ? [] : [link])].join("\n\n"),
    brief: debatable.length === 0 ? null : [`svrn: brief for ${_target.id}`, ...debatable.map(raw)].join("\n\n"),
    settled: settled.length, debatable: debatable.length, refused: 0, diagnostics: [], ...(inboxItem === undefined ? {} : { inboxItem }),
  };
}

function inbox(entry: ClassifiedItem, workspace: string, verbatim: boolean): NonNullable<CompiledTarget["inboxItem"]> {
  const path = corpusRelative(workspace, entry.item.documentPath);
  return {
    sourceStem: basename(path, extname(path)),
    sequenceId: entry.item.projection?.sequenceId ?? spanId(entry.item.sequenceId, entry.item.startByte, entry.item.endByte),
    bytes: entry.item.bytes,
    content: `${entry.item.bytes}\n${provenanceLine(entry, workspace, !verbatim)}\n`,
  };
}

function spanId(id: string, startByte: number, endByte: number): string {
  const marker = id.lastIndexOf("#"); return marker < 0 ? `b${String(startByte)}-${String(endByte)}` : id.slice(marker + 1);
}

function corpusRelative(workspace: string, path: string): string {
  const value = isAbsolute(path) ? relative(workspace, path) : path;
  return value.split(sep).join("/");
}
