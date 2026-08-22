export interface ActionRagDiagnostic { readonly path: string; readonly message: string }
export interface ActionRagRange { readonly startByte: number; readonly endByte: number; readonly name: string }

export function effectsFromAdapters(_corpusRoot: string, _environment: { readonly adapters: ReadonlyMap<string, { readonly manifest: string }> }, _readFile: (path: string) => string): { rags: Set<string>; diagnostics: readonly ActionRagDiagnostic[] } {
  throw new Error("not implemented: effectsFromAdapters");
}

export function actionRagRanges(_text: string, _documentPath: string, _rags: ReadonlySet<string>): readonly ActionRagRange[] {
  throw new Error("not implemented: actionRagRanges");
}
