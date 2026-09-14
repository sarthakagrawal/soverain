(() => {
  "use strict";
  // {<This runtime reads a canonical build-time projection. UI controls select
  // existing records and CSS attributes; none infer or reparse rags. ^invariant>}
  const data = JSON.parse(document.getElementById("trellis-data").textContent);
  const $ = id => document.getElementById(id);
  const docs = new Map(data.documents.map(doc => [doc.path, doc]));
  const claims = new Map(data.documents.flatMap(doc => doc.claims).map(claim => [claim.id, claim]));
  const labels = {
    "start-here.rn": "Research overview", "a6/research.rn": "A6: the selected direction", "a6/design.rn": "24 spatial design directions", "a6/semantics.rn": "Graph & time semantics", "a6/roadmap.rn": "Lean, Rust & next steps", "a6/validation.rn": "Studio verification", "recommendations.rn": "40 recommendations",
    "architectures.rn": "Six architectures", "foundations.rn": "Mathematical foundations",
    "experience.rn": "Developer, agent & UI", "worked-example.rn": "A worked example",
    "experiments.rn": "Research experiments", "integration-baseline.rn": "Integration baseline",
    "sources.rn": "Sources & literature", "experiments/admission-interleavings.rn": "Admission model results",
    "validation.rn": "Validation record", "retrieval-debt.rn": "Retrieval debt",
  };
  const primaryRags = ["decision", "proof-target","recommendation", "alternative", "theorem-target", "experiment", "risk", "assumption", "evidence"];
  const shortRags = { decision: "Decisions", "proof-target": "Proof targets", recommendation: "Recommendations", alternative: "Alternatives", "theorem-target": "Theorem targets", experiment: "Experiments", risk: "Risks", assumption: "Assumptions", evidence: "Evidence" };
  const state = { path: docs.has("a6/research.rn") ? "a6/research.rn" : docs.has("recommendations.rn") ? "recommendations.rn" : data.documents[0].path, rag: "", query: "", scope: "written", source: false, selected: null };
  let inspectorTrigger = null;
  const current = () => docs.get(state.path);
  const names = claim => state.scope === "written" ? claim.writtenNames : claim.fullNames;
  const make = (tag, text, className) => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  };
  const prettify = rag => rag.replace(/[-_]/g, " ");

  function updateHash() {
    const params = new URLSearchParams({ doc: state.path });
    if (state.rag) params.set("rag", state.rag);
    if (state.query) params.set("q", state.query);
    if (state.scope !== "written") params.set("scope", state.scope);
    if (state.source) params.set("view", "source");
    if (state.selected) params.set("claim", state.selected);
    // {<Fragment navigation also works from file URLs, without storage or a
    // server. replaceState is optional because some file hosts reject it. ^why>}
    try { history.replaceState(null, "", `#${params}`); } catch { location.hash = params.toString(); }
  }

  function fillNavigation() {
    $("document-count").textContent = String(data.documents.length).padStart(2, "0");
    $("corpus-id").textContent = data.manifest.corpusDigest.slice(0, 10);
    const fragment = document.createDocumentFragment();
    data.documents.forEach((doc, index) => {
      const link = make("a", undefined, "document-link");
      link.href = `#doc=${encodeURIComponent(doc.path)}`;
      link.dataset.doc = doc.path;
      link.append(make("span", String(index + 1).padStart(2, "0"), "document-number"), make("span", labels[doc.path] || doc.title));
      fragment.append(link);
    });
    $("document-list").replaceChildren(fragment);
  }

  function fillRags() {
    const all = [...new Set(current().claims.flatMap(names))].sort();
    const controls = ["", ...primaryRags.filter(rag => all.includes(rag))];
    $("rag-pills").replaceChildren(...controls.map(rag => {
      const button = make("button", rag ? shortRags[rag] : "Everything", "rag-pill");
      button.type = "button";
      button.dataset.filterRag = rag;
      button.setAttribute("aria-pressed", String(state.rag === rag));
      return button;
    }));
    $("rag-select").replaceChildren(new Option("All rags", ""), ...all.map(rag => new Option(`^${rag}`, rag)));
    $("rag-select").value = state.rag;
  }

  function setDocument(path, preserve = false) {
    if (!docs.has(path)) return;
    state.path = path;
    if (!preserve) { state.rag = ""; state.query = ""; state.source = false; closeInspector(false); }
    $("search").value = state.query;
    $("scope").value = state.scope;
    document.title = `${current().title} — Trellis`;
    $("reader-heading").textContent = current().title;
    $("document-category").textContent = labels[path] || "Research";
    $("claim-count").textContent = `${current().claims.length} annotated sequences`;
    $("grammar-version").textContent = current().grammar;
    document.querySelectorAll("[data-doc]").forEach(link => {
      if (link.dataset.doc === path) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    });
    fillRags();
    render();
    document.body.classList.remove("nav-open");
    $("menu-toggle").setAttribute("aria-expanded", "false");
  }

  function applyScope() {
    document.querySelectorAll("#reader .rn-sequence").forEach(node => {
      node.dataset.rags = state.scope === "written" ? node.dataset.writtenRags : node.dataset.fullRags;
    });
  }

  function render() {
    const doc = current();
    const filtered = Boolean(state.rag || state.query.trim());
    $("reader").hidden = state.source;
    $("raw-source").hidden = !state.source;
    $("read-view").setAttribute("aria-pressed", String(!state.source));
    $("source-view").setAttribute("aria-pressed", String(state.source));
    $("rag-select").disabled = state.source;
    document.querySelectorAll("[data-filter-rag]").forEach(button => {
      button.disabled = state.source;
      button.setAttribute("aria-pressed", String(button.dataset.filterRag === state.rag));
    });
    if (state.source) {
      $("raw-source").textContent = doc.source;
      $("results-bar").textContent = "Exact source · Reading filters do not alter this view";
    } else if (!filtered) {
      $("reader").innerHTML = doc.html;
      $("results-bar").textContent = state.scope === "full" ? "Whole subtree · Styles include rags written on descendant sequences" : "Full document · Choose a rag to bring related claims together";
    } else {
      const query = state.query.trim().toLowerCase();
      const matched = doc.claims.filter(claim => (!state.rag || names(claim).includes(state.rag)) && (!query || `${claim.heading}\n${claim.text}`.toLowerCase().includes(query)));
      const matchingIds = new Set(matched.map(claim => claim.id));
      const roots = matched.filter(claim => {
        let parent = claim.parent;
        while (parent) { if (matchingIds.has(parent)) return false; parent = claims.get(parent)?.parent; }
        return true;
      });
      const fragment = document.createDocumentFragment();
      roots.forEach(claim => {
        const result = make("section", undefined, "claim-result");
        result.append(make("h2", claim.heading, "result-heading"));
        const content = make("div");
        content.innerHTML = claim.html;
        result.append(content);
        fragment.append(result);
      });
      if (!roots.length) {
        const empty = make("div", undefined, "empty-state");
        empty.append(make("span", "∅", "empty-symbol"), make("h2", "No matching sequences"), make("p", "Try another rag or a shorter search. Search covers annotated sequences and their headings."));
        fragment.append(empty);
      }
      $("reader").replaceChildren(fragment);
      $("results-bar").textContent = `${matched.length} matching ${matched.length === 1 ? "sequence" : "sequences"}${state.rag ? ` · ^${state.rag}` : ""} · Clear filters to read surrounding prose`;
    }
    applyScope();
    document.querySelectorAll(".rn-sequence").forEach(node => node.classList.toggle("is-selected", node.dataset.claimId === state.selected));
    updateHash();
    if (state.selected) renderInspector(state.selected);
  }

  function showRagTrees(container, trees) {
    container.replaceChildren();
    if (!trees.length) { container.append(make("p", "None written here.", "muted")); return; }
    function treeNode(tree) {
      const li = make("li");
      li.append(make("code", `^${tree.name}`));
      if (tree.modifier) li.append(make("span", JSON.stringify(tree.modifier), "modifier"));
      if (tree.children.length) {
        const children = make("ul", undefined, "meta-rags");
        children.append(...tree.children.map(treeNode));
        li.append(children);
      }
      return li;
    }
    const list = make("ul", undefined, "rag-tree");
    list.append(...trees.map(treeNode));
    container.append(list);
  }

  function renderInspector(id) {
    const claim = claims.get(id);
    if (!claim) return;
    $("inspector").hidden = false;
    document.body.classList.add("inspector-open");
    $("inspector-heading").textContent = claim.heading;
    $("inspector-location").textContent = `${claim.path} · lines ${claim.span.startLine}–${claim.span.endLine} · UTF-8 bytes ${claim.span.startByte}–${claim.span.endByte}`;
    showRagTrees($("written-rags"), claim.meta);
    const descendants = claim.full.filter(pair => pair.source !== claim.canonicalId);
    $("inherited-rags").replaceChildren();
    if (!descendants.length) $("inherited-rags").append(make("p", "No additional descendant rags.", "muted"));
    else descendants.forEach(pair => {
      const row = make("p", undefined, "inherited-rag");
      row.append(make("code", `^${pair.name}`), make("span", `from ${pair.source.split("#").at(-1)}`));
      $("inherited-rags").append(row);
    });
    const styled = [...document.querySelectorAll("#reader .rn-sequence")].find(node => node.dataset.claimId === id);
    const label = styled ? getComputedStyle(styled).getPropertyValue("--rag-label").trim().replace(/^"|"$/g, "") : "Sequence";
    $("style-explanation").textContent = document.body.classList.contains("plain-reading") ? "Rag styling is off. Source and rag membership are unchanged." : `${label || "Sequence"} presentation. CSS composes the active rags; its cascade resolves overlapping rules.`;
    $("css-selector").textContent = names(claim).map(rag => `[data-rags~="${rag}"]`).join("\n") || ".rn-sequence";
    $("claim-source").textContent = claim.source;
    $("claim-record").textContent = JSON.stringify({ canonicalId: claim.canonicalId, parent: claim.parent, span: claim.span, written: claim.written, full: claim.full, meta: claim.meta }, null, 2);
  }

  function inspect(id, trigger) {
    state.selected = id;
    inspectorTrigger = trigger || null;
    renderInspector(id);
    document.querySelectorAll(".rn-sequence").forEach(node => node.classList.toggle("is-selected", node.dataset.claimId === id));
    updateHash();
    $("inspector-close").focus({ preventScroll: true });
  }
  function closeInspector(restore = true) {
    state.selected = null;
    $("inspector").hidden = true;
    document.body.classList.remove("inspector-open");
    document.querySelectorAll(".is-selected").forEach(node => node.classList.remove("is-selected"));
    if (restore && inspectorTrigger?.isConnected) inspectorTrigger.focus({ preventScroll: true });
    updateHash();
  }

  function loadHash() {
    const params = new URLSearchParams(location.hash.slice(1));
    if (docs.has(params.get("doc"))) state.path = params.get("doc");
    state.rag = params.get("rag") || "";
    state.query = params.get("q") || "";
    state.scope = params.get("scope") === "full" ? "full" : "written";
    state.source = params.get("view") === "source";
    const selected = params.get("claim");
    state.selected = claims.get(selected)?.path === state.path ? selected : null;
    if (!state.selected) { $("inspector").hidden = true; document.body.classList.remove("inspector-open"); }
    setDocument(state.path, true);
  }

  document.addEventListener("click", event => {
    const inspectButton = event.target.closest("[data-inspect]");
    if (inspectButton) { inspect(inspectButton.dataset.inspect, inspectButton); return; }
    const filter = event.target.closest("[data-filter-rag]");
    if (filter) { state.rag = filter.dataset.filterRag; $("rag-select").value = state.rag; render(); return; }
    const link = event.target.closest("a");
    if (!link) return;
    if (link.dataset.doc) { event.preventDefault(); setDocument(link.dataset.doc); window.scrollTo({ top: 0 }); return; }
    const href = link.getAttribute("href") || "";
    if (href.startsWith("#doc=")) return;
    if (/^[a-z][a-z\d+.-]*:/i.test(href) || href.startsWith("//")) return;
    const target = new URL(href, `https://trellis.invalid/${state.path}`).pathname.slice(1);
    if (docs.has(decodeURIComponent(target))) { event.preventDefault(); setDocument(decodeURIComponent(target)); window.scrollTo({ top: 0 }); }
  });
  $("search").addEventListener("input", () => { state.query = $("search").value; render(); });
  $("rag-select").addEventListener("change", () => { state.rag = $("rag-select").value; render(); });
  $("scope").addEventListener("change", () => { state.scope = $("scope").value; fillRags(); render(); });
  $("theme").addEventListener("change", () => { document.body.dataset.theme = $("theme").value; if (state.selected) renderInspector(state.selected); });
  $("styling-toggle").addEventListener("change", () => { document.body.classList.toggle("plain-reading", !$("styling-toggle").checked); if (state.selected) renderInspector(state.selected); });
  $("badges-toggle").addEventListener("change", () => document.body.classList.toggle("show-rags", $("badges-toggle").checked));
  $("read-view").addEventListener("click", () => { state.source = false; render(); });
  $("source-view").addEventListener("click", () => { state.source = true; render(); });
  $("inspector-close").addEventListener("click", () => closeInspector());
  $("menu-toggle").addEventListener("click", () => { const open = document.body.classList.toggle("nav-open"); $("menu-toggle").setAttribute("aria-expanded", String(open)); });
  $("top-button").addEventListener("click", () => { window.scrollTo({ top: 0, behavior: "instant" }); $("reader-heading").focus({ preventScroll: true }); });
  $("download-source").addEventListener("click", () => {
    const url = URL.createObjectURL(new Blob([current().source], { type: "text/plain;charset=utf-8" }));
    const link = make("a");
    link.href = url;
    link.download = state.path.split("/").at(-1);
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  $("about-open").addEventListener("click", () => $("about-dialog").showModal());
  ["about-close", "about-done"].forEach(id => $(id).addEventListener("click", () => $("about-dialog").close()));
  document.addEventListener("keydown", event => { if (event.key === "Escape" && !$("about-dialog").open) { closeInspector(); document.body.classList.remove("nav-open"); $("menu-toggle").setAttribute("aria-expanded", "false"); } });
  window.addEventListener("hashchange", loadHash);
  $("build-details").textContent = `${data.manifest.documents} documents · ${data.manifest.claims} sequences\n${data.manifest.parser} · ${data.manifest.host}\nCorpus SHA-256 ${data.manifest.corpusDigest}`;
  fillNavigation();
  loadHash();
})();
