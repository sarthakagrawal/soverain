import type { ClassifiedItem, CompiledTarget } from "./compile.js";
import type { PropagationTarget, SvrnConfig } from "./config.js";
import { dirname, extname } from "node:path";
import { markdownProfile, stripDocument } from "../../../../packages/renown-core/src/index.ts";

export function provenanceLine(_item: ClassifiedItem): string {
  const source = _item.item.projection === undefined
    ? `${_item.item.documentPath}#${_item.item.sequenceId}`
    : `${_item.item.documentPath}#${_item.item.projection.sequenceId}${_item.item.projection.currentPath === null ? "" : ` ← ${_item.item.projection.currentPath}`}`;
  const ratings = Object.entries(_item.classification.ratings).sort(([left], [right]) => left.localeCompare(right)).map(([name, value]) => `${name} ${value}`);
  return `(svrn: ${source}${ratings.length === 0 ? "" : `; ratings: ${ratings.join(", ")}`})`;
}

export function renderTarget(_target: PropagationTarget, _items: readonly ClassifiedItem[], _config: SvrnConfig): CompiledTarget {
  const settled = _items.filter((entry) => entry.classification.kind === "settled");
  const debatable = _items.filter((entry) => entry.classification.kind === "debatable");
  const root = commonRoot(_items.map((entry) => entry.item.documentPath));
  const header = `svrn: generated from ${root}; edits inside this region are overwritten`;
  const raw = (entry: ClassifiedItem): string => `${entry.item.bytes}\n${provenanceLine(entry)}`;
  const stripped = (entry: ClassifiedItem): string => {
    const result = stripDocument(entry.item.bytes, { documentId: `${entry.item.sequenceId}.rn` as never, profile: markdownProfile });
    if (!result.ok) return "";
    return `${result.output.trimEnd()}\n${provenanceLine(entry)}`;
  };
  if (_config.propagation.mode === "verbatim") return { targetId: _target.id, region: [header, ..._items.map(raw)].join("\n\n"), brief: null, settled: _items.length, debatable: 0, refused: 0, diagnostics: [] };
  const diagnostics = debatable.map((entry) => ({ class: "debatable-in-md-target" as const, message: `debatable guidance cannot enter md target ${_target.id}`, path: entry.item.documentPath, startByte: entry.item.startByte, endByte: entry.item.endByte }));
  if (_target.form === "md") return { targetId: _target.id, region: [header, ...settled.map(stripped)].join("\n\n"), brief: null, settled: settled.length, debatable: debatable.length, refused: debatable.length, diagnostics };
  if (_target.form === "mixed") return { targetId: _target.id, region: [`${header}; ${settled.length} settled, ${debatable.length} debatable`, ...settled.map(stripped), ...debatable.map(raw)].join("\n\n"), brief: null, settled: settled.length, debatable: debatable.length, refused: 0, diagnostics: [] };
  if (_target.form === "rn") return { targetId: _target.id, region: [header, ..._items.map(raw)].join("\n\n"), brief: null, settled: settled.length, debatable: debatable.length, refused: 0, diagnostics: [] };
  const extension = extname(_target.path);
  const briefPath = `${extension === "" ? _target.path : _target.path.slice(0, -extension.length)}.svrn${_config.compile.briefExtension}`;
  const link = debatable.length === 0 ? null : `Debatable guidance (assessment below 1): ${briefPath}`;
  return {
    targetId: _target.id,
    region: [header, ...settled.map(stripped), ...(link === null ? [] : [link])].join("\n\n"),
    brief: debatable.length === 0 ? null : [`svrn: brief for ${_target.id}`, ...debatable.map(raw)].join("\n\n"),
    settled: settled.length, debatable: debatable.length, refused: 0, diagnostics: [],
  };
}

function commonRoot(paths: readonly string[]): string {
  if (paths.length === 0) return ".";
  let root = dirname(paths[0]!);
  while (!paths.every((path) => path === root || path.startsWith(`${root}/`))) {
    const parent = dirname(root); if (parent === root) break; root = parent;
  }
  return root;
}
