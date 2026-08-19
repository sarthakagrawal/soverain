(() => {
  "use strict";
  const session = window.SHELL_VIBES_SESSION;
  const state = { dossier: null, review: null, timer: null, saving: false };
  const $ = (id) => document.getElementById(id);
  const escape = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
  const setSave = (text, kind) => { $("save-state").textContent = text; $("save-state").dataset.kind = kind; };
  const markdown = (source) => escape(source || "").split(/\n\n+/).map((block) => {
    if (/^#{1,4} /.test(block)) { const match = /^(#{1,4})\s+([\s\S]+)/.exec(block); return `<h${match[1].length}>${match[2]}</h${match[1].length}>`; }
    return `<p>${block.replace(/\n/g, "<br>").replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>").replace(/`([^`]+)`/g, "<code>$1</code>")}</p>`;
  }).join("");

  async function api(path, options = {}) {
    const response = await fetch(path, { ...options, headers: { "content-type": "application/json", "x-shell-vibes-csrf": session.csrf, ...(options.headers || {}) } });
    const payload = await response.json();
    if (!response.ok) { const error = new Error(payload.error || `request failed (${response.status})`); error.status = response.status; throw error; }
    return payload;
  }

  function currentPayload(sealed = state.review.sealed) {
    return {
      selectedProposalId: state.review.selectedProposalId,
      propositions: state.review.propositions,
      generalNote: $("general-note").value,
      sealed,
    };
  }

  async function save(sealed = false) {
    if (state.saving) return;
    clearTimeout(state.timer);
    state.saving = true;
    setSave("Saving", "saving");
    try {
      const payload = await api("/api/review", { method: "POST", body: JSON.stringify({ expectedRevision: state.review.revision, review: currentPayload(sealed) }) });
      state.review = payload.review;
      setSave(`Saved to review · r${state.review.revision} · Git import pending`, "saved");
      render();
    } catch (error) {
      setSave(error.status === 409 ? "Conflict — reload required" : `Save failed — ${error.message}`, "error");
    } finally { state.saving = false; }
  }
  const queueSave = () => { clearTimeout(state.timer); state.timer = setTimeout(() => save(false), 350); };

  function render() {
    const { dossier, review } = state;
    const set = dossier.proposalSet;
    const recommended = set.proposals.find((proposal) => proposal.id === set.recommendationId);
    $("hero-title").textContent = recommended.title;
    $("hero-summary").textContent = recommended.summary;
    $("next-action").textContent = review.sealed ? "Finalize the tracked Review, then inspect the closeout digest" : "Judge every proposition and select one proposal";
    $("unresolved-risk").textContent = dossier.schelling.nextQuestion?.prompt || "No surviving question candidate";
    $("closeout-state").textContent = review.sealed ? "Review sealed; apply still unauthorized" : "Not authorized";
    $("state-grid").innerHTML = [
      ["State", dossier.state.status], ["Privacy", dossier.state.privacyStatus], ["Review", `revision ${review.revision}`], ["Closeout", review.sealed ? "review sealed" : "not authorized"],
    ].map(([label, value]) => `<div><span>${escape(label)}</span><strong>${escape(value)}</strong></div>`).join("");
    $("proposals").innerHTML = set.proposals.map((proposal) => {
      const distance = dossier.distances.find((entry) => entry.proposalId === proposal.id);
      return `<label class="proposal ${review.selectedProposalId === proposal.id ? "selected" : ""}"><input type="radio" name="proposal" value="${escape(proposal.id)}" ${review.selectedProposalId === proposal.id ? "checked" : ""}><p class="eyebrow">${proposal.id === set.recommendationId ? "RECOMMENDATION" : "COUNTERPROPOSAL"}</p><h3>${escape(proposal.title)}</h3><p>${escape(proposal.summary)}</p><p class="distance">${Math.round((distance?.decisionDistance || 0) * 100)}%</p><small>consequential distance from the model default</small></label>`;
    }).join("");
    document.querySelectorAll("input[name=proposal]").forEach((input) => input.addEventListener("change", () => { state.review = { ...state.review, selectedProposalId: input.value }; queueSave(); render(); }));
    $("propositions").innerHTML = set.propositions.map((proposition) => {
      const answer = review.propositions.find((entry) => entry.propositionId === proposition.id);
      const buttons = [["true", "True"], ["partly", "Partly"], ["wrong", "Wrong"]].map(([value, label]) => `<button type="button" data-verdict="${value}" aria-pressed="${answer.verdict === value}">${label}</button>`).join("");
      return `<article class="proposition" data-id="${escape(proposition.id)}"><div><p class="eyebrow">${escape(proposition.assumptionId)}</p><p class="proposition-text">${escape(proposition.text)}</p>${answer.revealedConfidence ? `<p class="confidence">Model confidence at sealing: ${Math.round(proposition.confidence * 100)}%</p>` : ""}</div><div><div class="verdicts">${buttons}</div><textarea class="correction" rows="3" placeholder="Correction required for Partly or Wrong">${escape(answer.correction)}</textarea><textarea class="correction note" rows="2" placeholder="Optional note">${escape(answer.note)}</textarea></div></article>`;
    }).join("");
    document.querySelectorAll(".proposition").forEach((article) => {
      const id = article.dataset.id;
      const index = state.review.propositions.findIndex((entry) => entry.propositionId === id);
      article.querySelectorAll("[data-verdict]").forEach((button) => button.addEventListener("click", () => {
        const copy = [...state.review.propositions]; copy[index] = { ...copy[index], verdict: button.dataset.verdict, revealedConfidence: true }; state.review = { ...state.review, propositions: copy }; queueSave(); render();
      }));
      const correction = article.querySelector(".correction:not(.note)"); const note = article.querySelector(".note");
      for (const [node, field] of [[correction, "correction"], [note, "note"]]) {
        node.addEventListener("input", () => { const copy = [...state.review.propositions]; copy[index] = { ...copy[index], [field]: node.value }; state.review = { ...state.review, propositions: copy }; });
        node.addEventListener("blur", queueSave); node.addEventListener("keydown", (event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); queueSave(); } });
      }
    });
    $("general-note").value = review.generalNote;
    const complete = review.selectedProposalId && review.propositions.every((entry) => entry.verdict !== "unanswered" && (!(["partly", "wrong"].includes(entry.verdict)) || entry.correction.trim()));
    $("seal").disabled = !complete || review.sealed; $("seal").textContent = review.sealed ? "Review sealed" : "Seal review";
    $("seal-help").textContent = review.sealed ? "Sealing closes the feedback record; it does not apply a mutation." : complete ? "This binds your judgments and selection. Applying remains separate." : "Select one proposal and answer every proposition first.";
    $("distances").innerHTML = dossier.distances.map((entry) => `<div class="distance-row"><span>${escape(entry.title)}</span><strong>${Math.round(entry.decisionDistance * 100)}%</strong></div>`).join("");
    $("next-question").innerHTML = dossier.schelling.nextQuestion ? `<p><strong>${escape(dossier.schelling.nextQuestion.prompt)}</strong></p><p>Expected decision-changing value: ${dossier.schelling.nextQuestion.score.toFixed(3)}</p>` : "<p>No question candidate survived the burden/risk gate.</p>";
    $("corpus").textContent = JSON.stringify(dossier.corpusStats, null, 2); $("context").textContent = JSON.stringify(dossier.contextSummary, null, 2);
    $("final-document").innerHTML = markdown(dossier.finalSynthesis); $("build-id").textContent = `${dossier.state.runId} · ${dossier.state.baseHead.slice(0, 12)}`;
  }

  $("general-note").addEventListener("input", () => { state.review = { ...state.review, generalNote: $("general-note").value }; });
  $("general-note").addEventListener("blur", queueSave);
  $("general-note").addEventListener("keydown", (event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); queueSave(); } });
  $("seal").addEventListener("click", () => save(true));
  Promise.all([api("/api/run"), api("/api/review")]).then(([dossier, review]) => { state.dossier = dossier; state.review = review.review; setSave(`Saved to review · r${state.review.revision} · Git import pending`, "saved"); render(); }).catch((error) => setSave(`Load failed — ${error.message}`, "error"));
})();
