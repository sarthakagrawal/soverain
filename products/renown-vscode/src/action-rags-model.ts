export interface ActionRagDiagnostic { readonly path: string; readonly message: string }
export interface ActionRagRange { readonly startByte: number; readonly endByte: number; readonly name: string }

export function effectsFromAdapters(_corpusRoot: string, _environment: { readonly adapters: ReadonlyMap<string, { readonly manifest: string }> }, _readFile: (path: string) => string): { rags: Set<string>; diagnostics: readonly ActionRagDiagnostic[] } {
  const rags = new Set<string>(); const diagnostics: ActionRagDiagnostic[] = [];
  for (const adapter of _environment.adapters.values()) {
    if (!adapter.manifest.endsWith(".rn")) continue;
    const path = isAbsolute(adapter.manifest) ? adapter.manifest : join(_corpusRoot, adapter.manifest);
    let text: string; try { text = _readFile(path); } catch (error) { diagnostics.push({ path, message: String(error) }); continue; }
    for (const match of text.matchAll(/\{<(record: effects\r?\n[\s\S]*?)\^effects>}\s*/g)) {
      const body = match[1] ?? ""; if (!/^schema: renown\/effects@1$/m.test(body)) continue;
      for (const name of (body.match(/^rags:\s*(.*)$/m)?.[1] ?? "").split("|").map((entry) => entry.trim().replace(/^\^/, "")).filter(Boolean)) rags.add(name);
    }
  }
  return { rags, diagnostics };
}

export function actionRagRanges(_text: string, _documentPath: string, _rags: ReadonlySet<string>): readonly ActionRagRange[] {
  const parsed = parseDocument(_text, { documentId: _documentPath as never, profile: markdownProfile });
  if (!parsed.ok) return [];
  const ranges: ActionRagRange[] = [];
  for (const id of parsed.graph.ragIds) {
    const name = String(occurrenceLexeme(parsed.graph, id).name); if (!_rags.has(name)) continue;
    const span = parsed.graph.sequences.get(id)?.span; if (span !== null && span !== undefined) ranges.push({ startByte: span.startByte, endByte: span.startByte + Buffer.byteLength(name), name });
  }
  return ranges.sort((left, right) => left.startByte - right.startByte);
}
import { isAbsolute, join } from "node:path";
import { markdownProfile, occurrenceLexeme, parseDocument } from "../../../packages/renown-core/src/index.ts";
