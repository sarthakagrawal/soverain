import type { Diagnostic } from "./config.js";

export function effectsFromText(_text: string, _path = "svrn/config.rn"): { rags: ReadonlySet<string>; diagnostics: readonly Diagnostic[] } {
  const rags = new Set<string>();
  let found = false;
  for (const match of _text.matchAll(/\{<(record: effects\r?\n[\s\S]*?)\^effects>}\s*/g)) {
    const body = match[1] ?? "";
    if (!/^record: effects$/m.test(body) || !/^schema: renown\/effects@1$/m.test(body)) continue;
    found = true;
    const line = body.match(/^rags:\s*(.*)$/m)?.[1] ?? "";
    for (const name of line.split("|").map((entry) => entry.trim().replace(/^\^/, "")).filter(Boolean)) rags.add(name);
  }
  return { rags, diagnostics: found ? [] : [{ class: "missing-effects", message: "no renown/effects@1 record found", path: _path }] };
}
