function record(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function strings(value) {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function indexes(value) {
  return Array.isArray(value) && value.every((item) => Number.isInteger(item) && item >= 0);
}

function excerpt(value) {
  const text = typeof value === "string" ? value.replace(/\s+/g, " ").replace(/[{}<>]/g, "").trim() : "";
  return text.length <= 120 ? text : `${text.slice(0, 117)}…`;
}

function snapshotMember(snapshot, sequenceId) {
  return Array.isArray(snapshot?.members)
    ? snapshot.members.find((member) => record(member) && member.sequenceId === sequenceId)
    : undefined;
}

export function reconciliationViewModel(value, snapshot = null) {
  if (!record(value) || value.kind !== "reconcile" || typeof value.snapshotToken !== "string"
    || typeof value.message !== "string" || !Array.isArray(value.ambiguities) || !Array.isArray(value.divergences)) {
    throw new Error("Renown returned invalid reconciliation evidence.");
  }

  const ambiguities = value.ambiguities.map((ambiguity) => {
    if (!record(ambiguity) || typeof ambiguity.id !== "string" || typeof ambiguity.message !== "string"
      || !["split", "merge", "many-to-many"].includes(ambiguity.kind)
      || !strings(ambiguity.oldSequenceIds) || !indexes(ambiguity.nextIndexes)) {
      throw new Error("Renown returned an invalid sequence-identity ambiguity.");
    }
    const choices = ambiguity.kind === "split"
      ? ambiguity.nextIndexes.map((index) => ({ value: `next:${String(index)}`, label: `sequence ${String(index + 1)}`, detail: "Retain the predecessor identity here." }))
      : ambiguity.kind === "merge"
        ? ambiguity.oldSequenceIds.map((sequenceId) => {
          const member = snapshotMember(snapshot, sequenceId);
          return { value: `prior:${sequenceId}`, label: sequenceId, detail: excerpt(member?.pinnedSource) || "Retain this predecessor identity." };
        })
        : [];
    return {
      id: ambiguity.id,
      kind: ambiguity.kind,
      message: ambiguity.message,
      choices,
      resolvable: ambiguity.kind !== "many-to-many",
    };
  });

  const divergences = value.divergences.map((divergence) => {
    if (!record(divergence) || typeof divergence.sequenceId !== "string" || typeof divergence.projectionSource !== "string"
      || typeof divergence.looseSource !== "string" || typeof divergence.recorded !== "boolean") {
      throw new Error("Renown returned invalid revision-divergence evidence.");
    }
    return {
      sequenceId: divergence.sequenceId,
      projectionSource: divergence.projectionSource,
      looseSource: divergence.looseSource,
      recorded: divergence.recorded,
      choices: [
        { value: "projection", label: "keep projection", detail: "Publish the text in this editor." },
        ...(divergence.recorded ? [{ value: "loose", label: "use loose head", detail: "Advance to the recorded .rn revision." }] : []),
      ],
    };
  });

  return {
    snapshotToken: value.snapshotToken,
    message: value.message,
    ambiguities,
    divergences,
    resolvable: ambiguities.every((ambiguity) => ambiguity.resolvable),
  };
}

export function reconciliationOptions(value, selected) {
  const model = reconciliationViewModel(value);
  if (!model.resolvable) {
    throw new Error("Several sequences changed shape together. Isolate one split or merge in the editor, then save again.");
  }
  const choices = selected instanceof Map ? selected : new Map(Object.entries(selected ?? {}));
  const identities = model.ambiguities.map((ambiguity) => {
    const choice = choices.get(`identity:${ambiguity.id}`);
    if (!ambiguity.choices.some((candidate) => candidate.value === choice)) {
      throw new Error(`Choose which identity survives the ${ambiguity.kind}.`);
    }
    if (choice.startsWith("next:")) return { ambiguityId: ambiguity.id, retainedNextIndex: Number(choice.slice(5)) };
    return { ambiguityId: ambiguity.id, retainedSequenceId: choice.slice(6) };
  });
  const divergences = Object.fromEntries(model.divergences.map((divergence) => {
    const choice = choices.get(`divergence:${divergence.sequenceId}`);
    if (!divergence.choices.some((candidate) => candidate.value === choice)) {
      throw new Error(`Choose which revision survives for ${divergence.sequenceId}.`);
    }
    return [divergence.sequenceId, choice];
  }));
  return { identities, divergences };
}
