import type { Diagnostic, SettledWhen } from "./config.js";
import type { SourceSequence } from "./sources.js";
import { canonicalDecimal, compareDecimal } from "../../../../packages/renown-core/src/index.ts";

export interface Classification {
  readonly kind: "settled" | "debatable";
  readonly ratings: Readonly<Record<string, string>>;
  readonly diagnostics: readonly Diagnostic[];
}

export function assessmentDimensions(_registry: unknown): ReadonlySet<string> {
  const dimensions = new Set<string>();
  if (typeof _registry !== "object" || _registry === null) return dimensions;
  const raw = (_registry as { dimensions?: unknown }).dimensions;
  if (raw instanceof Map) {
    for (const [name, declaration] of raw as ReadonlyMap<string, { scale?: string; encoding?: string }>) if (declaration.scale === "probability" && declaration.encoding === "unit") dimensions.add(name);
  } else if (typeof raw === "object" && raw !== null) {
    for (const [name, declaration] of Object.entries(raw as Record<string, { scale?: string; encoding?: string }>)) if (declaration.scale === "probability" && declaration.encoding === "unit") dimensions.add(name);
  }
  return dimensions;
}

export function classifySequence(_source: SourceSequence, _dimensions: ReadonlySet<string>, _mode: SettledWhen): Classification {
  const ratings: Record<string, string> = {};
  for (const rag of _source.written) if (_dimensions.has(rag.name) && rag.modifier !== null) ratings[rag.name] = rag.modifier;
  const belowOne = Object.values(ratings).some((value) => {
    const decimal = canonicalDecimal(value);
    const one = canonicalDecimal("1");
    return decimal !== null && one !== null && compareDecimal(decimal, one) < 0;
  });
  const instruction = _source.written.some((rag) => rag.name === "instruction");
  if (instruction && belowOne) return { kind: "debatable", ratings, diagnostics: [{ class: "instruction-with-uncertainty", message: "instruction carries an assessment below one", path: _source.documentPath, startByte: _source.startByte, endByte: _source.endByte }] };
  if (instruction) return { kind: "settled", ratings, diagnostics: [] };
  if (_mode === "action-rag") return { kind: "debatable", ratings, diagnostics: [] };
  if (_mode === "explicit-one") {
    const isOne = (name: string): boolean => {
      const value = ratings[name]; if (value === undefined) return false;
      const decimal = canonicalDecimal(value); const one = canonicalDecimal("1");
      return decimal !== null && one !== null && compareDecimal(decimal, one) === 0;
    };
    return { kind: isOne("confidence") && isOne("salience") ? "settled" : "debatable", ratings, diagnostics: [] };
  }
  return { kind: belowOne ? "debatable" : "settled", ratings, diagnostics: [] };
}
