function record(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function settingsViewModel(value) {
  const settings = record(value) && record(value.settings) ? value.settings : value;
  if (!record(settings) || typeof settings["renown.corpusRoot"] !== "string"
    || typeof settings["renown.receipts.enabled"] !== "boolean"
    || typeof settings["renown.serverPath"] !== "string"
    || typeof settings["renown.inlineDiagnostics.enabled"] !== "boolean"
    || !Number.isInteger(settings["renown.inlineDiagnostics.maxLength"])
    || settings["renown.inlineDiagnostics.maxLength"] < 40 || settings["renown.inlineDiagnostics.maxLength"] > 240) {
    throw new Error("Darksight returned invalid Renown settings.");
  }
  return {
    corpusRoot: settings["renown.corpusRoot"],
    receiptsEnabled: settings["renown.receipts.enabled"],
    serverPath: settings["renown.serverPath"],
    inlineDiagnosticsEnabled: settings["renown.inlineDiagnostics.enabled"],
    inlineDiagnosticsMaxLength: settings["renown.inlineDiagnostics.maxLength"],
  };
}

export function settingsUpdateValues(input) {
  const corpusRoot = typeof input?.corpusRoot === "string" ? input.corpusRoot.trim() : "";
  const maximum = Number(input?.inlineDiagnosticsMaxLength);
  if (!Number.isInteger(maximum) || maximum < 40 || maximum > 240) {
    throw new Error("Inline diagnostic length must be an integer from 40 through 240.");
  }
  return {
    "renown.corpusRoot": corpusRoot,
    "renown.receipts.enabled": input?.receiptsEnabled === true,
    "renown.inlineDiagnostics.enabled": input?.inlineDiagnosticsEnabled === true,
    "renown.inlineDiagnostics.maxLength": maximum,
  };
}

export function visibleDiagnostics(diagnostics, settings) {
  if (!settings.inlineDiagnosticsEnabled || !Array.isArray(diagnostics)) return [];
  const maximum = settings.inlineDiagnosticsMaxLength;
  return diagnostics.map((diagnostic) => {
    const message = String(diagnostic.message ?? "Renown reported a diagnostic.");
    return { ...diagnostic, message: message.length <= maximum ? message : `${message.slice(0, Math.max(0, maximum - 1))}…` };
  });
}
