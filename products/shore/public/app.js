const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

let state = null;
let selectedEvidence = new Set();
let candidates = [];
let shuffleEpoch = 0;
let activeReading = null;
let selectedReadingSeal = null;
let judgeOutputId = null;
let pendingJudgeRequest = null;
let evidenceSearchIds = null;
let evidenceSearchEpoch = 0;
let shareEvidence = new Set();
const saveTimers = new Map();

function announce(message, error = false) {
  const notice = $("#notice");
  notice.textContent = message;
  notice.classList.toggle("error", error);
  notice.hidden = false;
  clearTimeout(announce.timer);
  announce.timer = setTimeout(() => { notice.hidden = true; }, error ? 9000 : 4200);
}

async function request(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: { "content-type": "application/json", ...(options.headers ?? {}) },
  });
  const value = await response.json().catch(() => ({ error: `HTTP ${response.status}` }));
  if (!response.ok || value.ok === false) throw new Error(value.error ?? `HTTP ${response.status}`);
  return value;
}

function resolver() {
  const [resolverId, resolverRole] = $("#resolver").value.split("|");
  return { resolverId, resolverRole };
}

function latestBy(items, key) {
  const latest = new Map();
  for (const item of [...items].sort((a, b) => a.resolvedAt.localeCompare(b.resolvedAt) || a.resolutionId.localeCompare(b.resolutionId))) {
    latest.set(key(item), item);
  }
  return latest;
}

function resolutionMap() {
  if (!activeReading) return new Map();
  const { resolverId } = resolver();
  return latestBy(
    state.resolutionViews.filter((item) => item.readingSeal === activeReading.seal && item.resolverId === resolverId),
    (item) => item.statementId,
  );
}

function editKey(readingSeal, statementId, resolverId) {
  return `${readingSeal}\0${statementId}\0${resolverId}`;
}

function draftMap() {
  if (!activeReading) return new Map();
  const { resolverId } = resolver();
  const latest = new Map();
  for (const draft of state.drafts
    .filter((item) => item.readingSeal === activeReading.seal && item.resolverId === resolverId)
    .sort((left, right) => left.updatedAt.localeCompare(right.updatedAt) || left.draftId.localeCompare(right.draftId))) {
    latest.set(draft.statementId, draft);
  }
  return latest;
}

function short(value, length = 10) {
  return value.length <= length ? value : `${value.slice(0, length)}…`;
}

function deterministicShuffle(values, seed) {
  const output = [...values];
  let number = Number.parseInt(seed.slice(0, 8), 16) ^ shuffleEpoch;
  for (let index = output.length - 1; index > 0; index -= 1) {
    number = (Math.imul(number, 1664525) + 1013904223) >>> 0;
    const chosen = Math.floor((number / 2 ** 32) * (index + 1));
    [output[index], output[chosen]] = [output[chosen], output[index]];
  }
  return output;
}

function makeEvidenceRow(record) {
  const label = document.createElement("label");
  label.className = "evidence-row";
  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.checked = selectedEvidence.has(record.evidenceId);
  checkbox.setAttribute("aria-label", `Select evidence: ${record.summary}`);
  checkbox.addEventListener("change", () => {
    if (checkbox.checked) selectedEvidence.add(record.evidenceId);
    else selectedEvidence.delete(record.evidenceId);
    updateSelectionCount();
  });
  const relation = document.createElement("span");
  relation.className = "evidence-relation";
  relation.dataset.relation = record.relation;
  relation.textContent = record.relation;
  const summary = document.createElement("p");
  summary.className = "evidence-summary";
  summary.textContent = record.summary;
  const metadata = document.createElement("span");
  metadata.className = "evidence-meta";
  metadata.textContent = [record.domain, record.source.eventDate, record.sourceCategory].filter(Boolean).join(" · ");
  label.append(checkbox, relation, summary, metadata);
  return label;
}

function updateSelectionCount() {
  $("#selection-count").textContent = selectedEvidence.size === 0
    ? "No evidence selected."
    : `${selectedEvidence.size} exact span${selectedEvidence.size === 1 ? "" : "s"} selected.`;
}

function currentGrantId() {
  return $("#grant-select").value;
}

function renderSetup() {
  const select = $("#grant-select");
  const prior = select.value;
  select.replaceChildren(...state.grants.filter((grant) => grant.revokedAt === null).map((grant) => {
    const option = document.createElement("option");
    option.value = grant.grantId;
    option.textContent = `${grant.name} · ${grant.desks.map((desk) => desk.desk).join(", ")}`;
    return option;
  }));
  if ([...select.options].some((option) => option.value === prior)) select.value = prior;
  $("#extract-form").hidden = select.options.length === 0;
  $("#enforcement-label").textContent = `${state.enforcement === "native" ? "Native" : "Advisory"} boundary`;
  renderPropositionChoices();
}

function renderPropositionChoices() {
  const select = $("#proposition-handle");
  const versions = [
    ...state.readings.flatMap((reading) => reading.statements.map((statement) => statement.proposition)),
    ...state.resolutionViews.flatMap((resolution) => resolution.correction?.proposition ? [resolution.correction.proposition] : []),
  ];
  const latest = new Map();
  for (const version of versions.sort((left, right) => left.version - right.version || left.digest.localeCompare(right.digest))) {
    latest.set(version.handle, version);
  }
  const first = document.createElement("option");
  first.value = "";
  first.textContent = "Create a new stable proposition";
  select.replaceChildren(first, ...[...latest.values()].sort((left, right) => left.text.localeCompare(right.text)).map((version) => {
    const option = document.createElement("option");
    option.value = version.handle;
    option.dataset.text = version.text;
    option.textContent = `Continue v${version.version} · ${version.text}`;
    return option;
  }));
}

function evidenceForGrant() {
  return state.evidence.filter((record) => record.grantId === currentGrantId());
}

function renderSoundings() {
  const allRecords = evidenceForGrant();
  const records = evidenceSearchIds === null ? allRecords : allRecords.filter((record) => evidenceSearchIds.has(record.evidenceId));
  const grant = state.grants.find((item) => item.grantId === currentGrantId());
  const judgeControls = $("#judge-controls");
  judgeControls.hidden = allRecords.length === 0 || grant?.modelEgress.mode !== "review-required";
  if (!judgeControls.hidden) $("#judge-label").textContent = `${grant.modelEgress.provider} · ${grant.modelEgress.model}. Shore will show the exact packet before invoking the configured command.`;
  $("#soundings").hidden = allRecords.length === 0;
  if (allRecords.length === 0) return;
  $("#evidence-count").textContent = evidenceSearchIds === null ? String(allRecords.length) : `${records.length}/${allRecords.length}`;
  $("#evidence-browser").replaceChildren(...records.map(makeEvidenceRow));
  updateSelectionCount();
  renderCandidates();
}

function renderCandidates() {
  const list = $("#candidate-list");
  list.replaceChildren(...candidates.map((candidate, index) => {
    const row = document.createElement("div");
    row.className = "candidate";
    const text = document.createElement("p");
    text.textContent = candidate.text;
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "text-button";
    remove.textContent = "Remove";
    remove.addEventListener("click", () => {
      candidates.splice(index, 1);
      judgeOutputId = null;
      renderCandidates();
    });
    row.append(text, remove);
    return row;
  }));
  $("#compile-form").hidden = candidates.length === 0;
}

function betLabel(band) {
  return ({ settled: "settled", firm: "firm", provisional: "working", speculative: "speculative" })[band] ?? band;
}

function fillResolutionFields(card, statement, current) {
  const draft = draftMap().get(statement.statementId);
  const useDraft = draft && (!current || Date.parse(draft.updatedAt) > Date.parse(current.resolvedAt));
  const correction = $(".correction", card);
  const note = $(".resolution-note", card);
  const editKind = $(".edit-kind", card);
  correction.value = useDraft ? draft.correctedText : current?.correction?.proposition?.text ?? "";
  note.value = useDraft ? draft.note : current?.note ?? "";
  editKind.value = useDraft ? draft.editKind : current?.correction?.proposition?.editKind ?? "clarify";
  $(".challenge-evidence", card).value = current?.evidenceChallenge?.evidenceId ?? "";
  $(".challenge-reason", card).value = current?.evidenceChallenge?.reason ?? "";
  for (const button of $$(".verdicts button", card)) {
    button.setAttribute("aria-pressed", String(button.dataset.verdict === current?.verdict));
  }
}

function fieldsFor(card) {
  return {
    correctedText: $(".correction", card).value.trim(),
    note: $(".resolution-note", card).value.trim(),
    editKind: $(".edit-kind", card).value,
    challengeEvidenceId: $(".challenge-evidence", card).value,
    challengeReason: $(".challenge-reason", card).value.trim(),
  };
}

function rememberDraft(draft) {
  state.drafts = [...state.drafts.filter((item) => item.draftId !== draft.draftId), draft];
}

function scheduleDraft(card, statement) {
  const actor = resolver();
  const readingSeal = activeReading.seal;
  const key = editKey(readingSeal, statement.statementId, actor.resolverId);
  const fields = fieldsFor(card);
  clearTimeout(saveTimers.get(key));
  const timer = setTimeout(async () => {
    const saveState = $(".save-state", card);
    saveState.textContent = "Saving draft…";
    try {
      const value = await request("/api/drafts", {
        method: "POST",
        body: JSON.stringify({
          readingSeal,
          statementId: statement.statementId,
          ...actor,
          correctedText: fields.correctedText,
          note: fields.note,
          editKind: fields.editKind,
        }),
      });
      rememberDraft(value.draft);
      saveState.textContent = "Draft saved to local history";
    } catch (error) {
      saveState.textContent = "Draft not saved";
      announce(error.message, true);
    } finally {
      saveTimers.delete(key);
    }
  }, 500);
  saveTimers.set(key, timer);
}

async function scheduleResolution(card, statement, verdict) {
  const actor = resolver();
  const readingSeal = activeReading.seal;
  const key = editKey(readingSeal, statement.statementId, actor.resolverId);
  const fields = fieldsFor(card);
  if ((fields.challengeEvidenceId && !fields.challengeReason) || (!fields.challengeEvidenceId && fields.challengeReason)) {
    announce("Select a cited evidence span and explain the challenge together.", true);
    return;
  }
  clearTimeout(saveTimers.get(key));
  saveTimers.delete(key);
  const saveState = $(".save-state", card);
  saveState.textContent = "Saving answer…";
  try {
    await request("/api/resolutions", {
      method: "POST",
      body: JSON.stringify({
        readingSeal,
        statementId: statement.statementId,
        ...actor,
        verdict,
        ...(fields.correctedText ? { correctedText: fields.correctedText } : {}),
        ...(fields.correctedText ? { editKind: fields.editKind } : {}),
        ...(fields.note ? { note: fields.note } : {}),
        ...(fields.challengeEvidenceId ? { evidenceChallenge: { evidenceId: fields.challengeEvidenceId, reason: fields.challengeReason } } : {}),
      }),
    });
    saveState.textContent = "Answer saved to local history";
    await refresh(false);
  } catch (error) {
    saveState.textContent = "Answer not saved";
    announce(error.message, true);
  }
}

async function revealEvidence(card, statement, button) {
  const panel = $(".evidence-panel", card);
  const opening = panel.hidden;
  panel.hidden = !opening;
  button.setAttribute("aria-expanded", String(opening));
  button.textContent = opening ? "Hide evidence" : "Inspect evidence";
  if (!opening || panel.childElementCount > 0) return;
  panel.textContent = "Resolving exact source spans…";
  try {
    const records = await Promise.all(statement.evidenceIds.map((id) => request(`/api/evidence/${encodeURIComponent(id)}`)));
    panel.replaceChildren(...records.map(({ evidence, excerpt }) => {
      const item = document.createElement("article");
      const relation = document.createElement("strong");
      relation.className = "evidence-relation";
      relation.dataset.relation = evidence.relation;
      relation.textContent = evidence.relation;
      const quote = document.createElement("blockquote");
      quote.textContent = excerpt;
      const provenance = document.createElement("p");
      provenance.textContent = [evidence.source.eventDate, evidence.sourceCategory, `span ${evidence.source.startByte}–${evidence.source.endByte}`, short(evidence.evidenceId, 18)].filter(Boolean).join(" · ");
      const sharing = document.createElement("label");
      sharing.className = "share-evidence";
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.checked = shareEvidence.has(evidence.evidenceId);
      checkbox.addEventListener("change", () => {
        if (checkbox.checked) shareEvidence.add(evidence.evidenceId);
        else shareEvidence.delete(evidence.evidenceId);
      });
      const sharingText = document.createElement("span");
      sharingText.textContent = "Include this exact excerpt in the explicit-evidence review pack";
      sharing.append(checkbox, sharingText);
      item.append(relation, quote, provenance, sharing);
      return item;
    }));
  } catch (error) {
    panel.textContent = `Evidence could not be verified: ${error.message}`;
  }
}

function makeClaimCard(statement, index, anchor, current) {
  const card = $("#claim-template").content.firstElementChild.cloneNode(true);
  card.dataset.statementId = statement.statementId;
  $(".claim-index", card).textContent = `${anchor ? `Anchor ${index + 1}` : String(index + 1).padStart(2, "0")} · ${statement.domain} · proposition v${statement.proposition.version}`;
  $(".claim-text", card).textContent = statement.proposition.text;
  $(".claim-rationale", card).textContent = statement.rationale;
  const lineage = $(".proposition-lineage", card);
  lineage.textContent = statement.proposition.predecessorDigest === null
    ? `Original proposition · ${short(statement.proposition.handle, 22)}`
    : `${statement.proposition.editKind} from ${short(statement.proposition.predecessorDigest, 18)} · ${short(statement.proposition.handle, 22)}`;
  if (statement.competing) {
    const competing = $(".competing", card);
    competing.hidden = false;
    $(".competing-text", card).textContent = statement.competing.text;
    $(".prediction", card).textContent = `Discriminating prediction: ${statement.competing.prediction}`;
  }
  $(".bet-number", card).textContent = `${Math.round(statement.bet * 100)}%`;
  $(".bet-band", card).textContent = `${betLabel(statement.band)} · support ${Math.round(statement.supportStrength * 100)}/100`;
  $(".meter span", card).style.width = `${statement.bet * 100}%`;
  const challenge = $(".challenge-evidence", card);
  challenge.replaceChildren(...[
    { value: "", label: "No evidence challenge" },
    ...statement.evidenceIds.map((id) => ({ value: id, label: short(id, 30) })),
  ].map(({ value, label }) => {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = label;
    return option;
  }));
  fillResolutionFields(card, statement, current);

  for (const button of $$(".verdicts button", card)) {
    button.addEventListener("click", () => void scheduleResolution(card, statement, button.dataset.verdict));
  }
  $(".correction", card).addEventListener("input", () => scheduleDraft(card, statement));
  $(".resolution-note", card).addEventListener("input", () => scheduleDraft(card, statement));
  $(".edit-kind", card).addEventListener("change", () => scheduleDraft(card, statement));
  $(".evidence-toggle", card).addEventListener("click", (event) => void revealEvidence(card, statement, event.currentTarget));
  return card;
}

function renderAgreement(reading) {
  const map = resolutionMap();
  const resolved = [...map.values()];
  const scorable = resolved.filter((item) => item.verdict === "true" || item.verdict === "false");
  $("#agreement-board").hidden = resolved.length === 0;
  $("#resolved-total").textContent = `${resolved.length}/${reading.statements.length}`;
  $("#scorable-total").textContent = String(scorable.length);
  $("#agreement-rate").textContent = scorable.length === 0
    ? "—"
    : `${Math.round(100 * scorable.filter((item) => item.verdict === "true").length / scorable.length)}%`;
  const { resolverRole } = resolver();
  const segments = state.calibration.segments.filter((segment) => segment.resolverRole === resolverRole && segment.scorerVersion === reading.scorerVersion);
  const disclosed = segments.filter((segment) => segment.bins.some((bin) => !bin.suppressed));
  $("#calibration-note").textContent = disclosed.length === 0
    ? `Reliability bins stay hidden until each contains ${state.calibration.minimumBinSamples} compatible binary answers. Partly and unclear are not scored.`
    : `${segments.reduce((sum, segment) => sum + segment.samples, 0)} compatible outcomes across ${segments.length} segment${segments.length === 1 ? "" : "s"}; scorer versions are never pooled.`;
  const detail = $("#calibration-detail");
  detail.hidden = disclosed.length === 0;
  detail.replaceChildren();
  if (disclosed.length > 0) {
    const table = document.createElement("table");
    const caption = document.createElement("caption");
    caption.textContent = "Resolver-relative reliability. Brier measures agreement with this resolver, not truth.";
    const head = document.createElement("thead");
    const headRow = document.createElement("tr");
    for (const label of ["Domain", "Coverage", "Bet band", "Samples", "Mean bet", "Observed agreement", "Brier"]) {
      const cell = document.createElement("th");
      cell.scope = "col";
      cell.textContent = label;
      headRow.append(cell);
    }
    head.append(headRow);
    const body = document.createElement("tbody");
    for (const segment of disclosed) {
      for (const bin of segment.bins.filter((candidate) => !candidate.suppressed)) {
        const row = document.createElement("tr");
        for (const value of [
          segment.domain,
          segment.coverageBand,
          `${Math.round(bin.lo * 100)}–${Math.round(bin.hi * 100)}%`,
          String(bin.samples),
          `${Math.round(bin.meanBet * 100)}%`,
          `${Math.round(bin.observedAgreement * 100)}%`,
          segment.brier === null ? "—" : segment.brier.toFixed(3),
        ]) {
          const cell = document.createElement("td");
          cell.textContent = value;
          row.append(cell);
        }
        body.append(row);
      }
    }
    table.append(caption, head, body);
    detail.append(table);
  }
}

function renderDisagreement(reading) {
  const byStatementAndResolver = latestBy(
    state.resolutionViews.filter((item) => item.readingSeal === reading.seal),
    (item) => `${item.statementId}\0${item.resolverId}`,
  );
  const differences = reading.statements.flatMap((statement) => {
    const mine = byStatementAndResolver.get(`${statement.statementId}\0self`);
    const theirs = byStatementAndResolver.get(`${statement.statementId}\0reader-1`);
    return (mine || theirs) && (!mine || !theirs || mine.verdict !== theirs.verdict || mine.correction?.proposition?.text !== theirs.correction?.proposition?.text)
      ? [{ statement, mine, theirs }]
      : [];
  });
  $("#disagreement").hidden = differences.length === 0;
  const list = $("#disagreement-list");
  list.replaceChildren(...differences.map(({ statement, mine, theirs }) => {
    const item = document.createElement("li");
    const correctionDifference = mine?.correction?.proposition?.text !== theirs?.correction?.proposition?.text
      ? ` Your correction: ${mine?.correction?.proposition?.text ?? "none"}; theirs: ${theirs?.correction?.proposition?.text ?? "none"}.`
      : "";
    item.textContent = `${statement.proposition.text} — you: ${mine?.verdict ?? "unanswered"}; trusted reader: ${theirs?.verdict ?? "unanswered"}.${correctionDifference}`;
    return item;
  }));
}

function renderReading() {
  const ordered = [...state.readings].sort((left, right) => right.generatedAt.localeCompare(left.generatedAt) || right.seal.localeCompare(left.seal));
  if (!selectedReadingSeal || !ordered.some((reading) => reading.seal === selectedReadingSeal)) selectedReadingSeal = state.latestReadingSeal ?? ordered[0]?.seal ?? null;
  activeReading = ordered.find((reading) => reading.seal === selectedReadingSeal) ?? null;
  $("#reading").hidden = activeReading === null;
  if (!activeReading) return;
  const reading = activeReading;
  const eligibleEvidence = new Set(reading.statements.flatMap((statement) => [
    ...statement.evidenceIds,
    ...(statement.competing?.evidenceIds ?? []),
  ]));
  shareEvidence = new Set([...shareEvidence].filter((id) => eligibleEvidence.has(id)));
  const readingSelect = $("#reading-select");
  readingSelect.replaceChildren(...ordered.map((item) => {
    const option = document.createElement("option");
    option.value = item.seal;
    option.textContent = `${item.generatedAt.slice(0, 10)} · ${item.subject} · ${short(item.seal)}`;
    return option;
  }));
  readingSelect.value = reading.seal;
  $("#reading-lineage").textContent = reading.lineage.priorReadingSeal === null
    ? "First recorded reading"
    : `Follows ${short(reading.lineage.priorReadingSeal, 18)}`;
  $("#subject-name").textContent = reading.subject;
  $("#claim-total").textContent = String(reading.statements.length);
  $("#coverage-band").textContent = reading.coverage.band;
  const verified = state.readingVerification[reading.seal] === true;
  $("#seal-status").textContent = verified ? `verified ${short(reading.seal)}` : "invalid";
  $("#seal-status").title = reading.seal;

  const current = resolutionMap();
  const anchors = reading.statements.filter((statement) => statement.anchor);
  const wagers = deterministicShuffle(reading.statements.filter((statement) => !statement.anchor), reading.presentationSeed);
  $("#anchor-list").replaceChildren(...anchors.map((statement, index) => makeClaimCard(statement, index, true, current.get(statement.statementId))));
  $("#wager-list").replaceChildren(...wagers.map((statement, index) => makeClaimCard(statement, index, false, current.get(statement.statementId))));

  const limits = [...reading.coverage.absent, ...reading.coverage.excluded];
  $("#coverage-limits").replaceChildren(...(limits.length ? limits : ["No explicit exclusions were recorded; absence should not be mistaken for completeness."]).map((text) => {
    const item = document.createElement("li");
    item.textContent = text;
    return item;
  }));
  const queue = state.reviewQueue.filter((item) => item.readingSeal === reading.seal);
  const reason = {
    unresolved: "Not yet resolved",
    "shore-changed-with-evidence": "Shore changed its mind because evidence or coverage changed",
    "user-corrected-interpretation": "You corrected Shore’s interpretation",
    "proposition-meaning-changed": "The proposition’s meaning changed",
    "user-may-have-changed": "New evidence may indicate that you changed",
    "poor-historical-calibration": "Shore has been poorly calibrated in this compatible segment",
  };
  $("#review-queue").replaceChildren(...(queue.length ? queue.map((entry) => `${entry.text} — ${entry.reasons.map((value) => reason[value] ?? value).join("; ")}.`) : ["Nothing is currently queued for review."]).map((text) => {
    const item = document.createElement("li");
    item.textContent = text;
    return item;
  }));
  renderAgreement(reading);
  renderDisagreement(reading);
}

async function refresh(renderAll = true) {
  state = await request("/api/state");
  if (renderAll) {
    renderSetup();
    renderSoundings();
  }
  renderReading();
}

function downloadText(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function desksFromGrantForm(form) {
  const desks = [{ root: String(form.get("root") ?? "").trim(), desk: String(form.get("desk") ?? "").trim() }];
  for (const [index, line] of String(form.get("additionalDesks") ?? "").split(/\r?\n/).entries()) {
    if (!line.trim()) continue;
    const divider = line.lastIndexOf("::");
    if (divider < 1) throw new Error(`Additional desk line ${index + 1} must be “absolute path :: desk name”.`);
    const root = line.slice(0, divider).trim();
    const desk = line.slice(divider + 2).trim();
    if (!root || !desk) throw new Error(`Additional desk line ${index + 1} is incomplete.`);
    desks.push({ root, desk });
  }
  return desks;
}

$("#grant-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  try {
    const egressMode = form.get("egressMode");
    const value = await request("/api/grants", {
      method: "POST",
      body: JSON.stringify({
        name: form.get("name"),
        desks: desksFromGrantForm(form),
        modelEgress: egressMode === "review-required"
          ? { mode: "review-required", provider: form.get("provider"), model: form.get("model") }
          : { mode: "none", provider: null, model: null },
      }),
    });
    const members = value.grant.desks.reduce((sum, desk) => sum + desk.members, 0);
    announce(`Grant frozen across ${value.grant.desks.length} desk${value.grant.desks.length === 1 ? "" : "s"} with ${members} committed member${members === 1 ? "" : "s"}.`);
    await refresh();
    $("#grant-select").value = value.grant.grantId;
    renderSoundings();
  } catch (error) { announce(error.message, true); }
});

$("#legacy-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const file = new FormData(event.currentTarget).get("legacy");
  if (!(file instanceof File)) return;
  try {
    const value = await request("/api/import/legacy", { method: "POST", body: JSON.stringify({ html: await file.text() }) });
    selectedReadingSeal = value.readingSeal;
    announce(`Imported ${value.statements} sealed legacy claims. Raw excerpts remain local.`);
    await refresh();
    $("#reading").scrollIntoView({ block: "start" });
  } catch (error) { announce(error.message, true); }
});

$("#extract-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  try {
    const value = await request(`/api/grants/${encodeURIComponent(form.get("grantId"))}/read`, {
      method: "POST",
      body: JSON.stringify({ domain: form.get("domain"), relation: form.get("relation") }),
    });
    selectedEvidence.clear();
    announce(`Read ${value.documents} document${value.documents === 1 ? "" : "s"} into ${value.evidence} exact spans.`);
    await refresh();
    $("#soundings").scrollIntoView({ block: "start" });
  } catch (error) { announce(error.message, true); }
});

$("#claim-form").addEventListener("submit", (event) => {
  event.preventDefault();
  if (selectedEvidence.size === 0) return announce("Select at least one exact span before adding a claim.", true);
  const form = new FormData(event.currentTarget);
  const competingText = String(form.get("competingText") ?? "").trim();
  const prediction = String(form.get("prediction") ?? "").trim();
  if ((competingText && !prediction) || (!competingText && prediction)) return announce("A competing hypothesis and its discriminating prediction must be recorded together.", true);
  candidates.push({
    text: String(form.get("text")).trim(),
    domain: String(form.get("domain")).trim(),
    rationale: String(form.get("rationale")).trim(),
    evidenceIds: [...selectedEvidence].sort(),
    ...(String(form.get("handle") ?? "").trim() ? { handle: String(form.get("handle")).trim() } : {}),
    ...(competingText ? { competing: { text: competingText, evidenceIds: [...selectedEvidence].sort(), prediction } } : {}),
  });
  judgeOutputId = null;
  selectedEvidence.clear();
  event.currentTarget.reset();
  event.currentTarget.elements.domain.value = "general";
  renderPropositionChoices();
  renderSoundings();
  announce("Candidate added. Shore will compute support and a bounded agreement bet when you seal.");
});

$("#compile-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  try {
    const value = await request("/api/readings", {
      method: "POST",
      body: JSON.stringify({ subject: form.get("subject"), grantId: currentGrantId(), candidates, ...(judgeOutputId ? { judgeOutputId } : {}) }),
    });
    candidates = [];
    judgeOutputId = null;
    selectedReadingSeal = value.reading.seal;
    announce(`Reading sealed at ${short(value.reading.seal, 16)}.`);
    await refresh();
    $("#reading").scrollIntoView({ block: "start" });
  } catch (error) { announce(error.message, true); }
});

$("#grant-select").addEventListener("change", () => {
  selectedEvidence.clear();
  candidates = [];
  judgeOutputId = null;
  evidenceSearchIds = null;
  $("#evidence-search").value = "";
  renderSoundings();
});
$("#evidence-search").addEventListener("input", async (event) => {
  const query = event.currentTarget.value.trim();
  const epoch = ++evidenceSearchEpoch;
  if (!query) {
    evidenceSearchIds = null;
    renderSoundings();
    return;
  }
  try {
    const value = await request("/api/search", { method: "POST", body: JSON.stringify({ grantId: currentGrantId(), query }) });
    if (epoch !== evidenceSearchEpoch) return;
    evidenceSearchIds = new Set(value.hits.map((hit) => hit.evidenceId));
    renderSoundings();
  } catch (error) { announce(error.message, true); }
});
$("#egress-mode").addEventListener("change", (event) => {
  const enabled = event.currentTarget.value === "review-required";
  $("#egress-pinning").hidden = !enabled;
  for (const input of $$("input", $("#egress-pinning"))) input.required = enabled;
});
$("#proposition-handle").addEventListener("change", (event) => {
  const text = event.currentTarget.selectedOptions[0]?.dataset.text;
  if (text) event.currentTarget.form.elements.text.value = text;
});
$("#preview-judge").addEventListener("click", async () => {
  try {
    const subject = $("#judge-subject").value.trim();
    const value = await request(`/api/grants/${encodeURIComponent(currentGrantId())}/judge-preview`, {
      method: "POST",
      body: JSON.stringify({ subject }),
    });
    pendingJudgeRequest = value.request;
    $("#judge-packet").textContent = JSON.stringify(value.request, null, 2);
    $("#approve-judge").checked = false;
    $("#run-judge").disabled = true;
    $("#judge-dialog").showModal();
  } catch (error) { announce(error.message, true); }
});
$("#approve-judge").addEventListener("change", (event) => { $("#run-judge").disabled = !event.currentTarget.checked; });
$("#run-judge").addEventListener("click", async () => {
  if (!pendingJudgeRequest || !$("#approve-judge").checked) return;
  const button = $("#run-judge");
  button.disabled = true;
  button.textContent = "Invoking pinned judge…";
  try {
    const value = await request("/api/readings/judge", {
      method: "POST",
      body: JSON.stringify({
        subject: pendingJudgeRequest.subject,
        grantId: pendingJudgeRequest.grantId,
        approvedRequestDigest: pendingJudgeRequest.digest,
      }),
    });
    candidates = value.candidates;
    judgeOutputId = value.judgeOutputId;
    pendingJudgeRequest = null;
    $("#judge-dialog").close();
    renderCandidates();
    announce(`The pinned judge proposed ${candidates.length} claim${candidates.length === 1 ? "" : "s"}. Shore has not published or scored them yet.`);
  } catch (error) { announce(error.message, true); }
  finally {
    button.textContent = "Invoke pinned judge";
    button.disabled = !$("#approve-judge").checked;
  }
});
$("#revoke-grant").addEventListener("click", async () => {
  const grantId = currentGrantId();
  if (!grantId || !window.confirm("Revoke this grant? Shore will stop future readings from it. Existing Writ source history and sealed Shore records remain.")) return;
  try {
    await request(`/api/grants/${encodeURIComponent(grantId)}/revoke`, { method: "POST", body: "{}" });
    selectedEvidence.clear();
    candidates = [];
    announce("Grant revoked. Existing source history and sealed readings were not erased.");
    await refresh();
  } catch (error) { announce(error.message, true); }
});
$("#clear-caches").addEventListener("click", async () => {
  if (!window.confirm("Delete Shore’s derived packet and Sprint workspace caches? Writ source history and sealed Shore records will remain.")) return;
  try {
    const value = await request("/api/caches/clear", { method: "POST", body: "{}" });
    announce(`Cleared ${value.cleared.join(" and ")}. Source history and sealed records remain.`);
  } catch (error) { announce(error.message, true); }
});
$("#resolver").addEventListener("change", renderReading);
$("#reading-select").addEventListener("change", (event) => {
  selectedReadingSeal = event.currentTarget.value;
  shuffleEpoch = 0;
  renderReading();
});
$("#reshuffle").addEventListener("click", () => { shuffleEpoch += 1; renderReading(); });
$("#claims-only").addEventListener("click", () => {
  document.body.classList.remove("show-bets");
  $("#claims-only").setAttribute("aria-pressed", "true");
  $("#show-bets").setAttribute("aria-pressed", "false");
});
$("#show-bets").addEventListener("click", () => {
  document.body.classList.add("show-bets");
  $("#claims-only").setAttribute("aria-pressed", "false");
  $("#show-bets").setAttribute("aria-pressed", "true");
});
$("#download-pack").addEventListener("click", async () => {
  if (!activeReading) return;
  try {
    const value = await request("/api/review-packs", {
      method: "POST",
      body: JSON.stringify({ readingSeal: activeReading.seal, selectedEvidenceIds: [] }),
    });
    if (value.pack.selectedEvidence.length !== 0) throw new Error("privacy invariant failed: default pack contains evidence");
    downloadText(`${activeReading.readingId.replaceAll(":", "-")}-review.html`, value.html, "text/html");
    announce("No-install review exported. No quotations were included.");
  } catch (error) { announce(error.message, true); }
});
$("#download-pack-evidence").addEventListener("click", async () => {
  if (!activeReading) return;
  if (shareEvidence.size === 0) return announce("Inspect a claim and explicitly choose at least one excerpt first.", true);
  try {
    const value = await request("/api/review-packs", {
      method: "POST",
      body: JSON.stringify({ readingSeal: activeReading.seal, selectedEvidenceIds: [...shareEvidence].sort() }),
    });
    if (value.pack.selectedEvidence.length !== shareEvidence.size) throw new Error("explicit evidence selection did not round-trip");
    downloadText(`${activeReading.readingId.replaceAll(":", "-")}-review-with-evidence.html`, value.html, "text/html");
    announce(`Review exported with ${shareEvidence.size} explicitly chosen excerpt${shareEvidence.size === 1 ? "" : "s"}.`);
  } catch (error) { announce(error.message, true); }
});
$("#import-response").addEventListener("change", async (event) => {
  const file = event.currentTarget.files?.[0];
  if (!file) return;
  try {
    const bundle = JSON.parse(await file.text());
    const value = await request("/api/resolution-bundles", { method: "POST", body: JSON.stringify({ bundle }) });
    announce(`Imported ${value.imported} trusted-reader response${value.imported === 1 ? "" : "s"}. Duplicate imports are idempotent.`);
    event.currentTarget.value = "";
    await refresh();
  } catch (error) { announce(error.message, true); }
});

refresh().catch((error) => announce(`Shore could not open its local state: ${error.message}`, true));
