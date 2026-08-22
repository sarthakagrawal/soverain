import type { Diagnostic } from "./config.js";

export function effectsFromText(_text: string, _path = "svrn/config.rn"): { rags: ReadonlySet<string>; diagnostics: readonly Diagnostic[] } {
  throw new Error("not implemented: effectsFromText");
}
