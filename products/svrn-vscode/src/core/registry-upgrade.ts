import type { Diagnostic } from "./config.js";
import { canonicalDecimal, compareDecimal } from "../../../../packages/renown-core/src/index.ts";

export interface CorpusModifier {
  readonly name: string;
  readonly value: string;
  readonly path: string;
  readonly startByte: number;
  readonly endByte: number;
}

export interface RegistryUpgrade {
  readonly text: string;
  readonly changed: boolean;
  readonly diagnostics: readonly Diagnostic[];
}

export function upgradeRegistry(_registryText: string, _corpusScan: readonly CorpusModifier[], _options: { enabled?: boolean } = {}): RegistryUpgrade {
  if (_options.enabled === false) return { text: _registryText, changed: false, diagnostics: [] };
  let registry: Record<string, any>;
  try { registry = JSON.parse(_registryText) as Record<string, any>; }
  catch (error) { return { text: _registryText, changed: false, diagnostics: [{ class: "invalid-record", message: `registry is not JSON: ${String(error)}` }] };
  }
  const dimensions = object(registry["dimensions"]); const tags = object(registry["tags"]);
  const diagnostics: Diagnostic[] = [];
  const names = ["confidence", "salience", "probability", "enjoyment", "excitement"] as const;
  const declaration = () => ({ scale: "probability", encoding: "unit", integersOnly: false, domain: { lo: "0", hi: "1", loClosed: true, hiClosed: true }, pool: "none" });
  for (const name of names) {
    const current = dimensions[name];
    if (current === undefined) dimensions[name] = declaration();
    else if (current.scale !== "probability" || current.encoding !== "unit") {
      const tagNames = Object.entries(tags).filter(([, value]) => object(value)["dimension"] === name).map(([tag]) => tag);
      if (!tagNames.includes(name)) tagNames.push(name);
      const outside = _corpusScan.find((occurrence) => tagNames.includes(occurrence.name) && !unit(occurrence.value));
      if (outside === undefined) {
        const next = declaration();
        dimensions[name] = { ...current, ...next, domain: { ...object(current.domain), ...next.domain } };
      }
      else diagnostics.push({ class: "registry-retype-blocked", message: `${name} has modifier ${outside.value} outside [0,1]`, path: outside.path, startByte: outside.startByte, endByte: outside.endByte });
    }
    const tag = object(tags[name]);
    if (tags[name] === undefined) tags[name] = { dimension: name, modifierKinds: ["scalar"] };
    else {
      if (tag["dimension"] === undefined) tag["dimension"] = name;
      const kinds = Array.isArray(tag["modifierKinds"]) ? tag["modifierKinds"] as unknown[] : [];
      if (!kinds.includes("scalar")) tag["modifierKinds"] = [...kinds, "scalar"];
      tags[name] = tag;
    }
  }
  registry["dimensions"] = dimensions; registry["tags"] = tags;
  const adapters = object(registry["adapters"]); if (adapters["svrn3"] === undefined) adapters["svrn3"] = { manifest: "svrn/config.rn" }; registry["adapters"] = adapters;
  const text = `${JSON.stringify(registry, null, 2)}\n`;
  return { text: text === _registryText ? _registryText : text, changed: text !== _registryText, diagnostics };
}

function object(value: unknown): Record<string, any> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, any> : {};
}

function unit(value: string): boolean {
  const decimal = canonicalDecimal(value); const zero = canonicalDecimal("0"); const one = canonicalDecimal("1");
  return decimal !== null && zero !== null && one !== null && compareDecimal(decimal, zero) >= 0 && compareDecimal(decimal, one) <= 0;
}
