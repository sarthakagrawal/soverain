export const DARKSIGHT_PROTOCOL_VERSION = 2;

function record(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function assertCorpusSnapshot(value) {
  if (!record(value) || typeof value.corpusRoot !== "string" || !Array.isArray(value.documents)
    || !record(value.registry) || !record(value.counts) || !Array.isArray(value.entryPoints)
    || !Array.isArray(value.issues) || !record(value.authoring)) {
    throw new Error("Darksight service returned an invalid corpus snapshot.");
  }
  for (const document of value.documents) {
    if (!record(document) || typeof document.path !== "string" || typeof document.title !== "string"
      || !["rn", "rnd", "legacy-rnd"].includes(document.kind)
      || !["research", "entity-card", "proposition-card"].includes(document.role)
      || typeof document.writable !== "boolean") {
      throw new Error("Darksight service returned an invalid corpus document.");
    }
  }
  for (const key of ["rn", "rnd", "entities", "propositions", "issues"]) {
    if (!Number.isInteger(value.counts[key]) || value.counts[key] < 0) throw new Error(`Corpus count ${key} is invalid.`);
  }
  return value;
}

export function initialWorkspaceState() {
  return Object.freeze({ phase: "service-starting", service: null, corpus: null, activeDocument: null, error: null });
}

export function workspaceTransition(state, event) {
  switch (event.type) {
    case "service-ready":
      return { ...state, phase: state.corpus === null ? "no-corpus" : "corpus-open", service: event.service, error: null };
    case "opening":
      return { ...state, phase: "opening", error: null };
    case "opened":
      return { ...state, phase: "corpus-open", corpus: assertCorpusSnapshot(event.corpus), activeDocument: null, error: null };
    case "open-error":
      return { ...state, phase: state.corpus === null ? "open-error" : "corpus-open", error: event.error };
    case "document-opened":
      return { ...state, activeDocument: event.document, error: null };
    case "document-closed":
      return { ...state, activeDocument: null, error: null };
    default:
      throw new Error(`Unknown workspace transition: ${String(event.type)}`);
  }
}

export const GROUPS = Object.freeze([
  { id: "research", label: "research" },
  { id: "entity-card", label: "entities" },
  { id: "proposition-card", label: "propositions" },
  { id: "rnd", label: "reknown documents" },
]);

export function groupDocuments(corpus) {
  const groups = new Map(GROUPS.map((group) => [group.id, []]));
  for (const document of corpus.documents) {
    const id = document.kind === "rn" ? document.role : "rnd";
    groups.get(id)?.push(document);
  }
  return GROUPS.map((group) => ({ ...group, documents: groups.get(group.id) ?? [] }));
}

export function overviewModel(corpus) {
  return {
    title: corpus.documents.length === 0 ? "An empty field of darkness." : "The corpus is in view.",
    root: corpus.corpusRoot,
    counts: [
      { label: ".rn", value: corpus.counts.rn },
      { label: ".rnd", value: corpus.counts.rnd },
      { label: "entities", value: corpus.counts.entities },
      { label: "propositions", value: corpus.counts.propositions },
    ],
    registry: corpus.registry.status,
    issues: corpus.issues,
    entryPoints: corpus.entryPoints,
  };
}

export function documentViewModel(document, opened) {
  const projection = opened?.projection;
  const text = document.kind === "rn"
    ? opened?.text
    : typeof projection?.text === "string" ? projection.text : "";
  const writable = document.writable && opened?.writable !== false && (document.kind === "rn" || projection?.readonlyReason == null);
  return {
    path: document.path,
    title: document.title,
    kind: document.kind,
    text: typeof text === "string" ? text : "",
    writable,
    readonlyReason: document.kind === "rn"
      ? writable ? null : opened?.readonlyReason ?? "Full .rn saves await the ratified Renown workbench boundary."
      : projection?.readonlyReason ?? (document.writable ? null : "This workspace is untrusted."),
    versionToken: opened?.versionToken ?? opened?.snapshot?.token ?? null,
  };
}

export function diagnosticViewModel(diagnostics) {
  if (!Array.isArray(diagnostics)) return [];
  return diagnostics.map((diagnostic, index) => ({
    id: `${String(diagnostic?.code ?? "diagnostic")}-${String(index)}`,
    code: String(diagnostic?.code ?? "RENOWN"),
    message: String(diagnostic?.message ?? "Renown reported a diagnostic."),
    severity: Number(diagnostic?.severity ?? 3),
  }));
}
