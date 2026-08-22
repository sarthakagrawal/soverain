import type { Diagnostic } from "./config.js";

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
  throw new Error("not implemented: sourcesFromText");
}

export function scanSources(_workspace: string): SourceScan {
  throw new Error("not implemented: scanSources");
}
