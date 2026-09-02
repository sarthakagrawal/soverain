const state = {
  csrf: "",
  defaultWorkspace: "",
  runs: [],
  current: null,
  view: "propose",
  saving: false,
  saveTimer: null,
  applyArmed: false,
  undoArmed: false,
};

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
const short = (value, length = 12) => value ? `${value.slice(0, length)}…` : "—";

function toast(message, error = false) {
  const element = $("#toast");
  element.textContent = message;
  element.className = error ? "show error" : "show";
  window.clearTimeout(toast.timer);
  toast.timer = window.setTimeout(() => { element.className = ""; }, 4200);
}

async function api(path, options = {}) {
  const headers = { ...(options.body ? { "content-type": "application/json" } : {}), ...(options.method && options.method !== "GET" ? { "x-shell-vibes-csrf": state.csrf } : {}), ...(options.headers ?? {}) };
  const response = await fetch(path, { ...options, headers, body: options.body ? JSON.stringify(options.body) : undefined });
  const value = await response.json();
  if (!response.ok) {
    const error = new Error(value.error ?? `Request failed (${response.status})`);
    error.code = value.code;
    throw error;
  }
  return value;
}

function statusLanguage(status) {
  return ({
    draft: "Opening the run", "compiling-context": "Compiling your language", questioning: "One question remains", proposing: "Forming alternatives", building: "Building a disposable candidate", "awaiting-review": "Your judgment is needed", reviewed: "Review sealed", schelling: "Testing stability", "ready-to-closeout": "Ready for exact approval", applying: "Applying verified bytes", "closed-out": "Closed out locally", refused: "Refused safely", "recovery-required": "Recovery required",
  })[status] ?? status;
}

function nextAction(run) {
  const status = run.state.status;
  if (status === "questioning") return "Answer the one decision-changing question.";
  if (status === "awaiting-review") return "Judge the assumptions, inspect the diff, then seal Review.";
  if (status === "ready-to-closeout") return run.approval ? "Approve the exact digest and apply." : "Prepare the exact closeout digest.";
  if (status === "closed-out") return run.receipt?.undoOf ? "Undo is recorded; inspect the receipt." : "Inspect the receipt or undo while bytes still match.";
  if (status === "refused" || status === "recovery-required") return "Inspect the refusal before taking further action.";
  return "Shell Vibes is compiling the next safe state.";
}

function unresolvedRisk(run) {
  if (run.state.error) return run.state.error;
  if (run.state.privacyStatus === "privacy-not-certified") return "Private AI isolation is not certified on macOS; only explicitly approved evidence is dispatched.";
  return "No unresolved risk is recorded.";
}

function renderRuns() {
  const list = $("#run-list");
  list.innerHTML = state.runs.map((run) => `<button class="run-item ${state.current?.state.runId === run.state.runId ? "is-active" : ""}" data-run="${esc(run.state.runId)}" data-status="${esc(run.state.status)}"><strong>${esc(run.request.text)}</strong><small><span>${esc(statusLanguage(run.state.status))}</span><i></i></small></button>`).join("") || `<p class="kicker">No runs yet</p>`;
  $$('[data-run]', list).forEach((button) => button.addEventListener("click", () => loadRun(button.dataset.run)));
}

function showComposer() {
  state.current = null;
  $("#empty-state").hidden = true;
  $("#run-view").hidden = true;
  $("#composer").hidden = false;
  $("#workspace").value = state.defaultWorkspace;
  $("#request").focus();
  renderRuns();
}

function showEmpty() {
  $("#empty-state").hidden = false;
  $("#composer").hidden = true;
  $("#run-view").hidden = true;
}

function setView(view) {
  state.view = view;
  $$("[data-view]").forEach((button) => button.classList.toggle("is-active", button.dataset.view === view));
  $$(".workflow-view").forEach((section) => { section.hidden = section.id !== `${view}-view`; });
  if (state.current) renderCurrent();
}

async function loadRun(id) {
  try {
    state.current = await api(`/api/runs/${encodeURIComponent(id)}`);
    $("#empty-state").hidden = true;
    $("#composer").hidden = true;
    $("#run-view").hidden = false;
    if (state.current.state.status === "questioning") state.view = "propose";
    else if (state.current.state.status === "awaiting-review") state.view = "review";
    else if (["reviewed", "schelling"].includes(state.current.state.status)) state.view = "schelling";
    else if (["ready-to-closeout", "applying", "closed-out", "recovery-required"].includes(state.current.state.status)) state.view = "history";
    renderCurrent();
    renderRuns();
  } catch (error) { toast(error.message, true); }
}

function renderCurrent() {
  const run = state.current;
  if (!run) return;
  $("#bluf").innerHTML = `<div><label>Bottom line</label><h1>${esc(run.candidate?.summary ?? run.proposalSet?.proposals.find((p) => p.id === run.proposalSet.recommendationId)?.summary ?? "Compiling a digest-bound recommendation.")}</h1></div><div><label>Next action</label><p>${esc(nextAction(run))}</p><span class="status-pill purple">${esc(statusLanguage(run.state.status))}</span></div><div><label>Unresolved risk</label><p>${esc(unresolvedRisk(run))}</p><span class="status-pill">${esc(run.state.runId)}</span></div>`;
  renderPropose(run);
  renderReview(run);
  renderSchelling(run);
  renderHistory(run);
  setVisibleView();
}

function setVisibleView() {
  $$(".workflow-view").forEach((section) => { section.hidden = section.id !== `${state.view}-view`; });
  $$("[data-view]").forEach((button) => button.classList.toggle("is-active", button.dataset.view === state.view));
}

function renderPropose(run) {
  const section = $("#propose-view");
  const question = run.question && !run.question.answer ? `<div class="question-chamber"><p class="kicker">Highest expected decision change · score ${run.question.score.toFixed(3)}</p><h3>${esc(run.question.prompt)}</h3><form id="answer-form"><div><label for="question-answer">Your answer</label><textarea id="question-answer" rows="3" required></textarea></div><button class="primary" type="submit">Answer & build</button></form></div>` : "";
  const proposals = run.proposalSet?.proposals ?? [];
  const proposalCards = proposals.map((proposal) => `<article class="proposal-card ${proposal.id === run.proposalSet.recommendationId ? "recommended" : ""}"><span class="tag">${proposal.id === run.proposalSet.recommendationId ? "Recommendation" : "Counterproposal"}</span><h3>${esc(proposal.title)}</h3><p>${esc(proposal.summary)}</p><div class="vector"><b>Outcome</b><br>${esc(proposal.decisionVector.outcome)}<br><b>Risk</b><br>${esc(proposal.decisionVector.risk)}</div></article>`).join("");
  const retrieval = run.context?.retrieval ?? [];
  section.innerHTML = `<header class="section-head"><div class="roman">I</div><div><h2>Propose</h2><p>Your request is resolved through exact Renown identities and authored influence paths, then tested against consequential alternatives before a candidate is built.</p></div></header><div class="section-body">${question}<div class="proposal-grid">${proposalCards || `<p>Proposals are compiling.</p>`}</div></div><details class="crevice"><summary>Renown retrieval paths</summary><div>${retrieval.map((hop) => `<div class="retrieval-path"><b>${esc(hop.via)}</b><span>${esc(hop.from ? `${hop.from} → ${hop.term}` : hop.term)} · ${esc(hop.definition)}<br><small>${esc(hop.source)} · depth ${hop.depth}</small></span></div>`).join("") || "No retrieval paths yet."}</div></details><details class="crevice"><summary>Digest-bound proposal record</summary><pre>${esc(JSON.stringify({ request: run.request, snapshot: run.snapshot, context: run.context, proposalSet: run.proposalSet }, null, 2))}</pre></details>`;
  $("#answer-form", section)?.addEventListener("submit", answerQuestion);
}

async function answerQuestion(event) {
  event.preventDefault();
  const button = $("button[type=submit]", event.currentTarget);
  button.disabled = true;
  button.textContent = "Building…";
  try {
    state.current = await api(`/api/runs/${state.current.state.runId}/question`, { method: "POST", body: { answer: $("#question-answer").value } });
    state.view = "review";
    await refreshRuns();
    renderCurrent();
    toast("Answer recorded. A fresh disposable candidate is ready for Review.");
  } catch (error) { toast(error.message, true); button.disabled = false; button.textContent = "Answer & build"; }
}

function reviewDraft(run) {
  return {
    selectedProposalId: run.review?.selectedProposalId ?? run.candidate?.proposalId ?? null,
    propositions: (run.review?.propositions ?? []).map((entry) => ({ propositionId: entry.propositionId, verdict: entry.verdict, correction: entry.correction, note: entry.note })),
    generalNote: run.review?.generalNote ?? "",
    sealed: false,
  };
}

function renderReview(run) {
  const section = $("#review-view");
  if (!run.review || !run.proposalSet || !run.candidate) {
    section.innerHTML = `<header class="section-head"><div class="roman">II</div><div><h2>Review</h2><p>A candidate must be built before Review begins.</p></div></header>`;
    return;
  }
  const answers = new Map(run.review.propositions.map((entry) => [entry.propositionId, entry]));
  const propositions = run.proposalSet.propositions.map((source) => {
    const answer = answers.get(source.id);
    const correctionNeeded = answer.verdict === "partly" || answer.verdict === "wrong";
    return `<article class="proposition" data-proposition="${esc(source.id)}"><div class="proposition-head"><h3>${esc(source.text)}</h3><div class="confidence">${answer.revealedConfidence ? `Model confidence<br><strong>${Math.round(source.confidence * 100)}%</strong>` : "Confidence sealed<br>until judgment"}</div></div><div class="verdicts">${["true", "partly", "wrong"].map((verdict) => `<button data-verdict="${verdict}" class="${answer.verdict === verdict ? "is-selected" : ""}">${verdict}</button>`).join("")}</div><div class="correction" ${correctionNeeded ? "" : "hidden"}><label>Correction required</label><textarea rows="3" data-field="correction">${esc(answer.correction)}</textarea></div><label>Note (optional)</label><textarea rows="2" data-field="note">${esc(answer.note)}</textarea></article>`;
  }).join("");
  const files = run.changeSet?.files ?? [];
  const diffs = files.map((file) => `<details class="diff-file"><summary>${esc(file.path)} <span>+${file.additions} / −${file.deletions} · ${esc(file.kind)}</span></summary><pre>${esc(file.diff || "No textual diff emitted.")}</pre></details>`).join("");
  const selection = run.proposalSet.proposals.map((proposal) => `<button data-proposal="${esc(proposal.id)}" class="${run.review.selectedProposalId === proposal.id ? "is-selected" : ""}">${esc(proposal.title)}</button>`).join("");
  section.innerHTML = `<header class="section-head"><div class="roman">II</div><div><h2>Review</h2><p>Judge each proposition before seeing its model confidence. Then inspect the actual candidate bytes and select the proposal they are meant to realize.</p></div></header><div class="section-body"><div class="candidate-banner"><div><h3>${esc(run.candidate.summary)}</h3><p>${files.length} changed file${files.length === 1 ? "" : "s"}; ${files.reduce((n, f) => n + f.additions, 0)} additions; ${files.reduce((n, f) => n + f.deletions, 0)} deletions. Candidate bytes remain disposable.</p></div><span id="save-state" class="save-state">${run.review.sealed ? "review sealed" : "saved · Git import pending"}</span></div>${propositions}<div class="review-footer"><div><label>Select the proposal these bytes should fulfill</label><div class="proposal-select">${selection}</div><label>General note</label><textarea id="general-note" rows="3">${esc(run.review.generalNote)}</textarea></div><button id="seal-review" class="primary" ${run.review.sealed ? "disabled" : ""}>${run.review.sealed ? "Review sealed" : "Seal Review"}</button></div><div class="diffs"><h3>Actual file effects</h3>${diffs}</div></div><details class="crevice"><summary>Capabilities, checks & exact digests</summary><pre>${esc(JSON.stringify({ candidate: run.candidate, capabilities: run.capabilities, checks: run.checks, review: run.review }, null, 2))}</pre></details>`;
  if (!run.review.sealed) bindReview(section);
}

function bindReview(section) {
  $$('[data-verdict]', section).forEach((button) => button.addEventListener("click", () => {
    const proposition = button.closest(".proposition");
    $$('[data-verdict]', proposition).forEach((item) => item.classList.toggle("is-selected", item === button));
    $(".correction", proposition).hidden = button.dataset.verdict === "true";
    queueReviewSave();
    renderConfidenceLocally(proposition);
  }));
  $$('[data-proposal]', section).forEach((button) => button.addEventListener("click", async () => {
    $$('[data-proposal]', section).forEach((item) => item.classList.toggle("is-selected", item === button));
    await saveReview(false);
  }));
  $$('textarea', section).forEach((field) => {
    field.addEventListener("blur", queueReviewSave);
    field.addEventListener("keydown", (event) => { if ((event.metaKey || event.ctrlKey) && event.key === "Enter") saveReview(false); });
  });
  $("#seal-review", section).addEventListener("click", () => saveReview(true));
}

function renderConfidenceLocally(proposition) {
  const id = proposition.dataset.proposition;
  const source = state.current.proposalSet.propositions.find((entry) => entry.id === id);
  $(".confidence", proposition).innerHTML = `Model confidence<br><strong>${Math.round(source.confidence * 100)}%</strong>`;
}

function readReviewForm(sealed) {
  return {
    selectedProposalId: $("[data-proposal].is-selected", $("#review-view"))?.dataset.proposal ?? null,
    propositions: $$('.proposition', $("#review-view")).map((element) => ({
      propositionId: element.dataset.proposition,
      verdict: $("[data-verdict].is-selected", element)?.dataset.verdict ?? "unanswered",
      correction: $('[data-field="correction"]', element)?.value ?? "",
      note: $('[data-field="note"]', element)?.value ?? "",
    })),
    generalNote: $("#general-note")?.value ?? "",
    sealed,
  };
}

function queueReviewSave() {
  window.clearTimeout(state.saveTimer);
  const indicator = $("#save-state");
  if (indicator) indicator.textContent = "saving…";
  state.saveTimer = window.setTimeout(() => saveReview(false), 350);
}

async function saveReview(sealed) {
  if (state.saving || !state.current?.review || state.current.review.sealed) return;
  state.saving = true;
  window.clearTimeout(state.saveTimer);
  const indicator = $("#save-state");
  if (indicator) indicator.textContent = "saving…";
  try {
    const priorCandidate = state.current.candidate?.digest;
    state.current = await api(`/api/runs/${state.current.state.runId}/review`, { method: "POST", body: { expectedRevision: state.current.review.revision, review: readReviewForm(sealed) } });
    if (priorCandidate !== state.current.candidate?.digest) toast("That counterproposal was built in a fresh disposable workspace. Candidate-specific Review has restarted.");
    if (sealed) { state.view = "schelling"; toast("Review sealed. Explicit corrections entered the Writ lineage; inference stayed unpromoted."); }
    await refreshRuns();
    renderCurrent();
  } catch (error) {
    if (indicator) indicator.textContent = error.code === "REVIEW_CONFLICT" ? "conflict" : "save failed";
    toast(error.message, true);
  } finally { state.saving = false; }
}

function renderSchelling(run) {
  const section = $("#schelling-view");
  const report = run.schelling;
  if (!report) {
    section.innerHTML = `<header class="section-head"><div class="roman">III</div><div><h2>Schelling</h2><p>No stability report exists yet.</p></div></header>`;
    return;
  }
  const dimensions = report.dimensions.map((entry) => `<article class="dimension"><span class="state">${esc(entry.status)}</span><h3>${esc(entry.dimension)}</h3><p>${entry.acceptedValue ? `<b>Selected:</b> ${esc(entry.acceptedValue)}<br>` : ""}${entry.alternatives.length ? `<b>Could reverse to:</b> ${esc(entry.alternatives.join(" · "))}` : "No consequential alternative recorded."}</p></article>`).join("");
  section.innerHTML = `<header class="section-head"><div class="roman">III</div><div><h2>Schelling</h2><p>The background loop asks what remains stable when load-bearing assumptions move. Before sealed human Review, it can rank questions but cannot declare a Schelling point.</p></div></header><div class="section-body"><div class="metric-row"><div><b>${report.pointIdentified ? "Yes" : "No"}</b><span>Reviewed point</span></div><div><b>${report.dimensions.filter((d) => d.status === "stable").length}</b><span>Stable</span></div><div><b>${report.dimensions.filter((d) => d.status === "contested").length}</b><span>Contested</span></div><div><b>${report.dimensions.filter((d) => d.status === "unknown").length}</b><span>Unknown</span></div></div>${report.nextQuestion ? `<div class="next-question"><p class="kicker">Best next Propose question · ${report.nextQuestion.score.toFixed(3)}</p><h3>${esc(report.nextQuestion.prompt)}</h3></div>` : ""}<div class="dimension-grid">${dimensions}</div></div><details class="crevice"><summary>Non-claims and power-user report</summary><pre>${esc(JSON.stringify(report, null, 2))}</pre></details>`;
}

function renderHistory(run) {
  const section = $("#history-view");
  const files = run.changeSet?.files ?? [];
  const status = run.state.status;
  let action = "";
  if (status === "ready-to-closeout" && !run.approval) action = `<button id="prepare-approval" class="primary">Prepare exact approval</button>`;
  if (status === "ready-to-closeout" && run.approval) action = `<p>Review the exact binding below. Apply remains a separate act.</p><code class="digest">${esc(run.approval.digest)}</code>${state.applyArmed ? `<div class="confirmation-chamber"><label for="apply-confirmation">Type ${esc(run.approval.digest.slice(0, 12))} to authorize these exact local effects</label><input id="apply-confirmation" autocomplete="off" spellcheck="false"><button id="apply-closeout" class="primary" disabled>Confirm exact apply</button></div>` : `<button id="arm-apply" class="primary">Apply exactly these effects</button>`}`;
  if (status === "closed-out" && run.receipt && !run.receipt.undoOf) action = `<p>Applied in local commit <code>${esc(short(run.receipt.targetCommit))}</code>. Undo is conflict-aware and only succeeds while applied bytes still match.</p>${state.undoArmed ? `<div class="confirmation-chamber"><p>This creates a second local commit and refuses if any affected byte changed.</p><button id="undo-closeout" class="quiet danger">Confirm conflict-aware undo</button></div>` : `<button id="arm-undo" class="quiet danger">Undo exact closeout</button>`}`;
  if (status === "closed-out" && run.receipt?.undoOf) action = `<p>This closeout was undone in commit <code>${esc(short(run.receipt.targetCommit))}</code>.</p>`;
  if (!["ready-to-closeout", "closed-out"].includes(status)) action = `<p>${esc(nextAction(run))}</p>`;
  section.innerHTML = `<header class="section-head"><div class="roman">IV</div><div><h2>Safe closeout</h2><p>Approval binds the request, base snapshot, chosen proposal, context, capabilities, checks, paths, before/after digests, and exact Review revision.</p></div></header><div class="section-body"><article class="closeout-card"><p class="kicker">${esc(statusLanguage(status))}</p><h3>${files.length} file effect${files.length === 1 ? "" : "s"} · no external effects</h3>${files.map((file) => `<p><b>${esc(file.kind)}</b> ${esc(file.path)} · ${short(file.beforeDigest)} → ${short(file.afterDigest)}</p>`).join("")}${action}</article></div><details class="crevice"><summary>Approval and receipt lineage</summary><pre>${esc(JSON.stringify({ approval: run.approval, receipt: run.receipt, memoirs: run.memoirs, state: run.state }, null, 2))}</pre></details>`;
  $("#prepare-approval", section)?.addEventListener("click", prepareApproval);
  $("#arm-apply", section)?.addEventListener("click", () => { state.applyArmed = true; renderHistory(state.current); });
  $("#apply-closeout", section)?.addEventListener("click", applyCloseout);
  $("#apply-confirmation", section)?.addEventListener("input", (event) => { $("#apply-closeout", section).disabled = event.currentTarget.value.trim() !== state.current.approval.digest.slice(0, 12); });
  $("#arm-undo", section)?.addEventListener("click", () => { state.undoArmed = true; renderHistory(state.current); });
  $("#undo-closeout", section)?.addEventListener("click", undoCloseout);
}

async function prepareApproval() {
  try {
    const approval = await api(`/api/runs/${state.current.state.runId}/approval`, { method: "POST" });
    state.current.approval = approval;
    renderCurrent();
    toast("Exact approval envelope prepared. No target bytes have changed.");
  } catch (error) { toast(error.message, true); }
}

async function applyCloseout() {
  const digest = state.current.approval?.digest;
  if (!digest) return;
  if ($("#apply-confirmation")?.value.trim() !== digest.slice(0, 12)) { toast("Type the displayed digest prefix to authorize exact apply.", true); return; }
  try {
    state.current = await api(`/api/runs/${state.current.state.runId}/apply`, { method: "POST", body: { approvalDigest: digest, confirmation: digest } });
    state.applyArmed = false;
    await refreshRuns(); renderCurrent(); toast("Verified bytes applied and committed locally. Receipt and undo boundary recorded.");
  } catch (error) { toast(error.message, true); }
}

async function undoCloseout() {
  try {
    state.current = await api(`/api/runs/${state.current.state.runId}/undo`, { method: "POST" });
    state.undoArmed = false;
    await refreshRuns(); renderCurrent(); toast("Closeout undone in a new local commit.");
  } catch (error) { toast(error.message, true); }
}

async function refreshRuns() {
  const value = await api("/api/runs");
  state.runs = value.runs;
  renderRuns();
}

$("#composer-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = $('button[type="submit"]', event.currentTarget);
  button.disabled = true; button.textContent = "Compiling…";
  try {
    state.current = await api("/api/runs", { method: "POST", body: { request: $("#request").value, workspace: $("#workspace").value } });
    await refreshRuns();
    $("#composer").hidden = true; $("#run-view").hidden = false; state.view = state.current.state.status === "questioning" ? "propose" : "review"; renderCurrent();
    toast(state.current.state.status === "questioning" ? "One reachable question can still change the build." : "Candidate built in a disposable workspace.");
  } catch (error) { toast(error.message, true); }
  finally { button.disabled = false; button.textContent = "Compile proposal"; }
});

$("#new-run").addEventListener("click", showComposer);
$$('[data-action="compose"]').forEach((button) => button.addEventListener("click", showComposer));
$$('[data-view]').forEach((button) => button.addEventListener("click", () => { if (state.current) setView(button.dataset.view); }));
$("#doctor-button").addEventListener("click", async () => {
  try { $("#doctor-output").textContent = JSON.stringify(await api("/api/doctor"), null, 2); } catch (error) { toast(error.message, true); }
});

async function boot() {
  try {
    const value = await api("/api/bootstrap");
    state.csrf = value.csrf;
    state.defaultWorkspace = value.defaultWorkspace;
    state.runs = value.runs;
    renderRuns();
    if (state.runs.length > 0) await loadRun(state.runs[0].state.runId);
    else showEmpty();
  } catch (error) {
    showEmpty(); toast(`Shell Vibes could not initialize: ${error.message}`, true);
  }
}

boot();
