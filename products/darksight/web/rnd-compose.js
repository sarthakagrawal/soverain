function targetPath(value) {
  const trimmed = typeof value === "string" ? value.trim() : "";
  if (trimmed.length === 0) throw new Error("Choose a corpus-relative .rnd path.");
  const path = trimmed.endsWith(".rnd") ? trimmed : `${trimmed}.rnd`;
  if (path.startsWith("/") || path.startsWith("~") || path.includes("\\") || path.includes("\0")
    || path.split("/").some((part) => part === "" || part === "." || part === "..")) {
    throw new Error("The .rnd path must stay inside the open corpus.");
  }
  return path;
}

function title(value) {
  const trimmed = typeof value === "string" ? value.trim() : "";
  if (trimmed.length === 0) throw new Error("Give this Reknown document a title.");
  return trimmed;
}

function rnPaths(corpus) {
  return new Set(Array.isArray(corpus?.documents)
    ? corpus.documents.filter((document) => document?.kind === "rn").map((document) => document.path)
    : []);
}

export function composeRequest(mode, input, corpus) {
  const path = targetPath(input?.targetPath);
  const documentTitle = title(input?.title);
  if (mode === "create") {
    const source = typeof input?.source === "string" ? input.source.trim() : "";
    if (source.length === 0) throw new Error("Write the first canonical Renown sequence.");
    return { method: "rnd.create", path, params: { path, title: documentTitle, sources: [`${source}\n`] } };
  }
  const available = rnPaths(corpus);
  if (mode === "adopt") {
    const files = typeof input?.files === "string"
      ? input.files.split(/\r?\n/).map((item) => item.trim()).filter(Boolean)
      : [];
    if (files.length === 0) throw new Error("List at least one .rn file in composition order.");
    if (new Set(files).size !== files.length) throw new Error("Each adopted .rn file may appear only once.");
    const unknown = files.find((file) => !available.has(file));
    if (unknown !== undefined) throw new Error(`The open corpus does not contain ${unknown}.`);
    return { method: "rnd.adopt", path, params: { path, title: documentTitle, files } };
  }
  if (mode === "convert") {
    const sourcePath = typeof input?.sourcePath === "string" ? input.sourcePath : "";
    if (!available.has(sourcePath)) throw new Error("Choose a visible .rn source to convert.");
    return { method: "rnd.convert", path, params: { sourcePath, targetPath: path, title: documentTitle } };
  }
  throw new Error("Choose create, adopt, or convert.");
}

export function migrationViewModel(value) {
  if (typeof value !== "object" || value === null || Array.isArray(value) || value.migrated !== false
    || typeof value.preview !== "object" || value.preview === null || typeof value.preview.title !== "string"
    || typeof value.preview.recoveryPath !== "string" || !Array.isArray(value.preview.members) || typeof value.previewToken !== "string") {
    throw new Error("Renown returned invalid migration evidence.");
  }
  return {
    title: value.preview.title,
    recoveryPath: value.preview.recoveryPath,
    memberCount: value.preview.members.length,
    previewToken: value.previewToken,
    preview: value.preview,
  };
}
