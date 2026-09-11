export interface ReachabilityDiagnostic {
  readonly code: string;
  readonly file: string;
  readonly line: number | null;
  readonly message: string;
}

export interface DiagnosticPartitions<T extends ReachabilityDiagnostic> {
  readonly reachable: readonly T[];
  readonly unreachable: readonly T[];
}

export interface ReachabilityCorpus {
  readonly files: ReadonlyMap<string, { readonly name: string; readonly path: string }>;
}

export function partitionDiagnostics<T extends ReachabilityDiagnostic>(
  corpus: ReachabilityCorpus,
  diagnostics: readonly T[],
): DiagnosticPartitions<T> {
  const unreachablePaths = new Set(diagnostics.filter((diagnostic) => diagnostic.code === "DD008").map((diagnostic) => diagnostic.file));
  const reachablePaths = new Set(
    [...corpus.files.values()]
      .map((file) => file.path),
  );
  for (const path of unreachablePaths) {
    reachablePaths.delete(path);
  }
  const reachable: T[] = [];
  const unreachable: T[] = [];
  for (const diagnostic of diagnostics) {
    const target = reachablePaths.has(diagnostic.file) ? reachable : unreachable;
    target.push(diagnostic);
  }
  return { reachable, unreachable };
}
