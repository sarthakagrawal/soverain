function record(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function count(value) {
  return Number.isInteger(value) && value >= 0 ? value : 0;
}

export function auditViewModel(value) {
  if (!record(value) || !Array.isArray(value.findings)) throw new Error("Renown returned an invalid audit report.");
  const failed = value.ok === false;
  const receipts = record(value.receipts) ? value.receipts : null;
  const rawUses = record(value.rawUses) ? value.rawUses : null;
  const errors = Array.isArray(value.errors) ? value.errors.map((error) => {
    if (!record(error) || typeof error.code !== "string" || typeof error.message !== "string") throw new Error("Renown returned an invalid audit error.");
    return { code: error.code, message: error.message };
  }) : [];
  const informedUseRate = typeof value.informedUseRate === "number" && Number.isFinite(value.informedUseRate)
    ? Math.max(0, Math.min(1, value.informedUseRate))
    : null;
  return {
    schema: typeof value.schema === "string" ? value.schema : "unknown",
    status: failed ? "failed" : errors.length > 0 ? "issues" : "ready",
    informedUseRate,
    informedUseLabel: informedUseRate === null ? "n/a" : `${String(Math.round(informedUseRate * 100))}%`,
    receipts: receipts === null ? 0 : count(receipts.records),
    malformedReceipts: receipts === null ? 0 : count(receipts.malformed),
    rawUses: rawUses === null ? 0 : count(rawUses.count),
    judgedUses: rawUses === null ? 0 : count(rawUses.judged),
    findings: value.findings,
    errors,
  };
}

export function restartViewModel(value) {
  if (!record(value) || value.restarted !== true) throw new Error("Darksight did not confirm a language-service restart.");
  return { restarted: true };
}
