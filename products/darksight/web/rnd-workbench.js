function record(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const states = new Set(["current", "newer", "unrecorded", "missing", "detached"]);

export function updatesViewModel(value) {
  if (!record(value) || typeof value.path !== "string" || typeof value.legacy !== "boolean" || !Array.isArray(value.updates)) {
    throw new Error("Renown returned invalid sequence-update evidence.");
  }
  const updates = value.updates.map((update) => {
    if (!record(update) || typeof update.sequenceId !== "string" || !states.has(update.state)
      || typeof update.applicable !== "boolean" || typeof update.message !== "string"
      || (update.currentPath !== null && typeof update.currentPath !== "string")
      || (update.currentBlob !== null && typeof update.currentBlob !== "string")) {
      throw new Error("Renown returned an invalid sequence update.");
    }
    return {
      sequenceId: update.sequenceId,
      state: update.state,
      message: update.message,
      currentPath: update.currentPath,
      currentBlob: update.currentBlob,
      pinnedBlob: typeof update.pinnedBlob === "string" ? update.pinnedBlob : "",
      canCompare: update.currentBlob !== null,
      canApply: update.applicable,
      canRecord: update.state === "unrecorded" && update.currentPath !== null,
    };
  });
  return { path: value.path, legacy: value.legacy, updates };
}

export function previewViewModel(value) {
  if (!record(value) || typeof value.path !== "string" || typeof value.snapshotToken !== "string"
    || typeof value.markdown !== "string" || !Array.isArray(value.lints)) {
    throw new Error("Renown returned an invalid Markdown preview.");
  }
  return { path: value.path, markdown: value.markdown, lintCount: value.lints.length };
}

export function comparisonViewModel(value) {
  if (!record(value) || typeof value.sequenceId !== "string" || typeof value.pinnedSource !== "string"
    || (value.currentSource !== null && typeof value.currentSource !== "string") || typeof value.state !== "string") {
    throw new Error("Renown returned invalid revision-comparison evidence.");
  }
  return {
    sequenceId: value.sequenceId,
    state: value.state,
    pinnedSource: value.pinnedSource,
    currentSource: value.currentSource,
    currentPath: typeof value.currentPath === "string" ? value.currentPath : null,
  };
}
