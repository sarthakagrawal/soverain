import type { Diagnostic } from "./config.js";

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
  throw new Error("not implemented: upgradeRegistry");
}
