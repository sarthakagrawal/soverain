import type { Diagnostic } from "./config.js";
import { lstatSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { canonicalizeModifier, markdownProfile, metaTree, parseDocument, writtenTags } from "../../../../packages/renown-core/src/index.ts";
import { openRnd, project, type ProjectionMemberSpan } from "../../../../packages/renown-rnd/src/index.ts";

export interface SourceSequence {
  readonly documentPath: string;
  readonly sourceKind: "rn" | "rnd";
  readonly documentText: string;
  readonly sequenceId: string;
  readonly bytes: string;
  readonly startByte: number;
  readonly endByte: number;
  readonly written: readonly { readonly name: string; readonly modifier: string | null; readonly meta: readonly string[] }[];
  readonly projection?: { readonly sequenceId: string; readonly currentPath: string | null };
}

export interface SourceScan {
  readonly sources: readonly SourceSequence[];
  readonly diagnostics: readonly Diagnostic[];
  readonly files: number;
}

export function sourcesFromText(_text: string, _path: string): SourceScan {
  const parsed = parseDocument(_text, { documentId: _path as never, profile: markdownProfile });
  if (!parsed.ok) return { sources: [], diagnostics: parsed.diagnostics.map((entry) => ({ class: "invalid-record", message: entry.message, path: _path })), files: 1 };
  const sources: SourceSequence[] = [];
  for (const [id, node] of parsed.graph.sequences) {
    if (node.virtualKind !== null || parsed.graph.ragIds.has(id as never) || node.span === null) continue;
    const written = writtenTags(parsed.graph, id).map((pair) => {
      const modifier = pair.modifier === null ? null : canonicalizeModifier(pair.modifier);
      const value = modifier === null ? null : modifier.kind === "scalar" ? String(modifier.value) : modifier.kind === "interval" ? `${modifier.lower},${modifier.upper}` : modifier.values.join(",");
      const root = metaTree(parsed.graph, pair.occurrence);
      const meta: string[] = [];
      const visit = (children: typeof root.children): void => { for (const child of children) { meta.push(String(parsed.graph.sequences.get(child.occurrence)?.sequence[1] ?? child.name)); visit(child.children); } };
      visit(root.children);
      return { name: String(pair.name), modifier: value, meta };
    });
    sources.push({
      documentPath: _path, sourceKind: _path.endsWith(".rnd") ? "rnd" : "rn", documentText: _text, sequenceId: String(id),
      bytes: Buffer.from(_text).subarray(node.span.startByte, node.span.endByte).toString("utf8"), startByte: node.span.startByte,
      endByte: node.span.endByte, written,
    });
  }
  return { sources, diagnostics: [], files: 1 };
}

export function scanSources(_workspace: string): SourceScan {
  const sources: SourceSequence[] = [];
  const diagnostics: Diagnostic[] = [];
  let files = 0;
  const excluded = new Set([".git", ".renown", ".bshown", "node_modules"]);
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
      if (!entry.name.endsWith(".rn") && !entry.name.endsWith(".rnd")) continue;
      files += 1;
      if (entry.name.endsWith(".rn")) {
        try {
          const body = readFileSync(path, "utf8");
          const parsed = sourcesFromText(body, path);
          sources.push(...parsed.sources); diagnostics.push(...parsed.diagnostics);
        } catch (error) { diagnostics.push({ class: "invalid-record", message: String(error), path }); }
        continue;
      }
      const opened = openRnd(path);
      if (!opened.ok) { diagnostics.push({ class: "rnd-unreadable", message: opened.message, path }); continue; }
      const projection = project(opened.value);
      const parsed = sourcesFromText(projection.text, path);
      diagnostics.push(...parsed.diagnostics);
      for (const source of parsed.sources) {
        const member = projection.spans.find((span) => span.projectionStartByte <= source.startByte && source.endByte <= span.projectionEndByte);
        sources.push(member === undefined ? source : { ...source, projection: projectionMember(member) });
      }
    }
  };
  walk(_workspace);
  return { sources: sources.sort((left, right) => left.documentPath.localeCompare(right.documentPath) || left.startByte - right.startByte), diagnostics, files };
}

function projectionMember(span: ProjectionMemberSpan): { sequenceId: string; currentPath: string | null } {
  return { sequenceId: span.sequenceId, currentPath: span.currentPath };
}
