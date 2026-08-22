import type { Diagnostic } from "./config.js";

export const BEGIN_MARKER = "<!-- SVRN:BEGIN -->";
export const END_MARKER = "<!-- SVRN:END -->";

export type RegionResult = { readonly ok: true; readonly text: string; readonly changed: boolean } | { readonly ok: false; readonly diagnostic: Diagnostic };

export function spliceRegion(_existing: string, _content: string): RegionResult {
  const lines = _existing.split(/(?<=\n)/);
  const markers: { kind: "begin" | "end"; start: number; end: number }[] = [];
  let offset = 0;
  for (const line of lines) {
    const value = line.endsWith("\n") ? line.slice(0, -1) : line;
    const normalized = value.endsWith("\r") ? value.slice(0, -1) : value;
    const beginAt = normalized === BEGIN_MARKER ? 0 : -1;
    const endAt = normalized === END_MARKER ? 0 : -1;
    if (beginAt >= 0) markers.push({ kind: "begin", start: offset + beginAt, end: offset + beginAt + BEGIN_MARKER.length });
    if (endAt >= 0) markers.push({ kind: "end", start: offset + endAt, end: offset + endAt + END_MARKER.length });
    offset += line.length;
  }
  if (markers.length === 0) {
    const separator = _existing.length === 0 || _existing.endsWith("\n\n") ? "" : _existing.endsWith("\n") ? "\n" : "\n\n";
    const prefix = `${_existing}${separator}`;
    return { ok: true, text: `${prefix}${BEGIN_MARKER}\n${_content.trimEnd()}\n${END_MARKER}\n`, changed: true };
  }
  if (markers.length !== 2 || markers[0]?.kind !== "begin" || markers[1]?.kind !== "end" || markers[0].start >= markers[1].start) return { ok: false, diagnostic: { class: "malformed-region", message: "SVRN region markers are lone, duplicated, or out of order" } };
  const begin = markers[0]; const end = markers[1];
  const replacement = `${BEGIN_MARKER}\n${_content.trimEnd()}\n${END_MARKER}`;
  const text = `${_existing.slice(0, begin.start)}${replacement}${_existing.slice(end.end)}`;
  return { ok: true, text, changed: text !== _existing };
}
