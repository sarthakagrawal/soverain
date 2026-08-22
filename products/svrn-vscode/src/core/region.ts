import type { Diagnostic } from "./config.js";

export const BEGIN_MARKER = "<!-- SVRN:BEGIN -->";
export const END_MARKER = "<!-- SVRN:END -->";

export type RegionResult = { readonly ok: true; readonly text: string; readonly changed: boolean } | { readonly ok: false; readonly diagnostic: Diagnostic };

export function spliceRegion(_existing: string, _content: string): RegionResult {
  throw new Error("not implemented: spliceRegion");
}
