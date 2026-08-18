(() => {
  "use strict";

  const vscode = typeof acquireVsCodeApi === "function" ? acquireVsCodeApi() : null;
  const tauriInvoke = globalThis.__TAURI__?.core?.invoke ?? null;
  const pending = new Map();
  let sequence = 0;
  let capabilities = [];
  let selected = null;
  let activeKind = "all";

  const $ = (id) => document.getElementById(id);
  const elements = {
    list: $("capability-list"), count: $("capability-count"), title: $("capability-title"),
    kicker: $("capability-kicker"), description: $("capability-description"), availability: $("availability"),
    input: $("request-input"), result: $("result"), execute: $("execute"), duration: $("duration"),
    corpus: $("corpus-path"), open: $("open-corpus"), compatibility: $("compatibility"),
    baseline: $("baseline"), receipt: $("receipt"), shared: $("shared-count"), debt: $("debt-count"), log: $("event-log"),
  };

  class DarksightRpcError extends Error {
    constructor(failure) {
      super(typeof failure?.message === "string" ? failure.message : "Darksight request failed.");
      this.name = "DarksightRpcError";
      this.code = typeof failure?.code === "number" ? failure.code : -32603;
      this.data = failure?.data;
    }
  }

  function errorText(error) {
    if (!(error instanceof Error)) return String(error);
    if (!(error instanceof DarksightRpcError) || typeof error.data !== "object" || error.data === null) return error.message;
    const details = [];
    if (typeof error.data.input === "string") details.push(`input: ${JSON.stringify(error.data.input)}`);
    if (typeof error.data.path === "string" && error.data.path !== error.data.input) details.push(`resolved: ${error.data.path}`);
    if (Array.isArray(error.data.allowedRoots)) details.push(`allowed: ${error.data.allowedRoots.length ? error.data.allowedRoots.join(", ") : "no open workspace folders"}`);
    if (typeof error.data.reason === "string") details.push(`filesystem: ${error.data.reason}`);
    return details.length === 0 ? error.message : `${error.message}\n${details.join("\n")}`;
  }

  function addEvent(message) {
    const item = document.createElement("div");
    item.className = "event";
    item.textContent = message;
    elements.log.prepend(item);
    while (elements.log.childElementCount > 5) elements.log.lastElementChild?.remove();
  }

  async function mock(method) {
    if (method === "system.hello") return { name: "darksight", protocolVersion: 1, renownBaseline: { version: "0.5.0" }, compatibility: "uncertified", blockedCapabilities: 9, receipt: null };
    if (method === "capabilities.list") {
      const response = await fetch("../src/capabilities.json");
      if (!response.ok) throw new Error("The Darksight catalog is unavailable.");
      const catalog = await response.json();
      return {
        baseline: catalog.baseline,
        capabilities: catalog.capabilities.map((item) => ({
          ...item,
          availability: item.backend === "shared" ? "available" : "awaiting-human-workbench-export",
        })),
      };
    }
    throw new Error("Darksight is not attached to a desktop or VS Code host.");
  }

  async function rpc(method, params = {}) {
    const request = { jsonrpc: "2.0", id: `ui-${++sequence}`, method, params };
    if (tauriInvoke) {
      const response = await tauriInvoke("darksight_request", { request });
      if (response.error) throw new DarksightRpcError(response.error);
      return response.result;
    }
    if (vscode) {
      return await new Promise((resolve, reject) => {
        pending.set(request.id, { resolve, reject });
        vscode.postMessage({ type: "request", request });
        setTimeout(() => {
          if (!pending.has(request.id)) return;
          pending.delete(request.id);
          reject(new Error("Darksight service did not respond."));
        }, 30000);
      });
    }
    return mock(method, params);
  }

  window.addEventListener("message", (event) => {
    const response = event.data?.response;
    if (!response || !pending.has(response.id)) return;
    const handlers = pending.get(response.id);
    pending.delete(response.id);
    if (response.error) handlers.reject(new DarksightRpcError(response.error));
    else handlers.resolve(response.result);
  });

  const descriptions = {
    command: "Invoke the same Renown operation through Darksight's host-neutral service. The interaction may change; the resulting corpus state may not.",
    language: "See structure while it is still taking shape: meaning, diagnostics, navigation, and possible correction from the current document position.",
    setting: "Change one condition under which Renown work is interpreted. Settings remain local to this Darksight session until a host persists them.",
    surface: "Open one of Renown's visible forms through Darksight's monochrome interface.",
  };

  function inputTemplate(capability) {
    if (capability.kind === "setting") return { key: capability.id, value: null };
    if (capability.operation.startsWith("lsp.")) return { path: "notes/example.rn", position: { line: 0, character: 0 } };
    if (capability.operation === "rnd.open" || capability.operation === "rnd.preview" || capability.operation === "rnd.recordRevision") return { path: "notes/example.rnd" };
    if (capability.operation === "rnd.create") return { path: "notes/new.rnd", title: "Untitled research", sources: ["{<A first sequence. ^idea>}\n"] };
    if (capability.operation === "rnd.convert") return { sourcePath: "notes/example.rn", targetPath: "notes/example.rnd", title: "Example" };
    if (capability.operation === "rnd.applyUpdates") return { path: "notes/example.rnd", sequenceIds: [] };
    if (capability.operation === "rnd.compare") return { path: "notes/example.rnd", sequenceId: "" };
    if (capability.operation === "rnd.migrate") return { path: "notes/example.rnd", apply: false };
    return {};
  }

  function selectCapability(capability) {
    selected = capability;
    elements.title.textContent = capability.title;
    elements.kicker.textContent = `${capability.kind} · ${capability.presentation}`.toUpperCase();
    elements.description.textContent = descriptions[capability.kind] ?? descriptions.command;
    elements.availability.textContent = capability.availability === "available" ? "shared core available" : "protected boundary";
    elements.availability.className = `availability ${capability.availability === "available" ? "available" : "blocked"}`;
    elements.input.value = JSON.stringify(inputTemplate(capability), null, 2);
    elements.execute.disabled = false;
    elements.result.textContent = capability.availability === "available"
      ? "Ready. The result will appear here with no interpretation added."
      : "This capability is inventoried but cannot be certified until its semantics leave the VS Code product and enter the human-ratified workbench export.";
    renderCapabilities();
  }

  function renderCapabilities() {
    const visible = capabilities.filter((capability) => activeKind === "all" || capability.kind === activeKind);
    elements.list.replaceChildren(...visible.map((capability, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `capability${selected?.id === capability.id ? " active" : ""}${capability.availability === "available" ? "" : " debt"}`;
      button.innerHTML = `<span class="ordinal">${String(index + 1).padStart(2, "0")}</span><span class="cap-title"></span><span class="cap-state"></span>`;
      button.querySelector(".cap-title").textContent = capability.title;
      button.addEventListener("click", () => selectCapability(capability));
      return button;
    }));
  }

  async function executeSelected() {
    if (!selected) return;
    let input;
    try { input = JSON.parse(elements.input.value); }
    catch (error) { elements.result.textContent = `Invalid JSON: ${error.message}`; return; }
    const started = performance.now();
    elements.execute.disabled = true;
    elements.result.textContent = "Looking into the dark…";
    try {
      const result = await rpc("capability.execute", { capabilityId: selected.id, input });
      elements.result.textContent = JSON.stringify(result, null, 2);
      addEvent(`${selected.id} completed`);
    } catch (error) {
      elements.result.textContent = errorText(error);
      addEvent(`${selected.id} did not complete`);
    } finally {
      elements.duration.textContent = `${Math.round(performance.now() - started)} ms`;
      elements.execute.disabled = false;
    }
  }

  async function openCorpus() {
    const path = elements.corpus.value.trim();
    if (!path) return;
    elements.open.disabled = true;
    try {
      const result = await rpc("workspace.open", { path });
      elements.corpus.value = result.corpusRoot;
      elements.corpus.setAttribute("aria-invalid", "false");
      addEvent(`entered ${result.corpusRoot}`);
      elements.availability.textContent = selected ? elements.availability.textContent : "corpus open";
    } catch (error) {
      elements.corpus.setAttribute("aria-invalid", "true");
      elements.result.textContent = errorText(error);
      addEvent(`corpus rejected${error instanceof DarksightRpcError ? ` · ${error.code}` : ""}`);
    } finally { elements.open.disabled = false; }
  }

  async function initialize() {
    try {
      const [hello, listed] = await Promise.all([rpc("system.hello"), rpc("capabilities.list")]);
      capabilities = listed.capabilities;
      elements.count.textContent = String(capabilities.length).padStart(2, "0");
      elements.baseline.textContent = `v${listed.baseline.version}`;
      elements.receipt.textContent = hello.receipt ?? "none";
      elements.shared.textContent = String(capabilities.filter((item) => item.availability === "available").length);
      elements.debt.textContent = String(capabilities.filter((item) => item.availability !== "available").length);
      elements.compatibility.className = `compatibility ${hello.compatibility === "current" ? "current" : "uncertified"}`;
      elements.compatibility.lastElementChild.textContent = hello.compatibility;
      renderCapabilities();
      if (capabilities.length) selectCapability(capabilities[0]);
      addEvent(`service protocol ${hello.protocolVersion} ready`);
    } catch (error) {
      elements.result.textContent = errorText(error);
      addEvent("host bridge unavailable");
    }
  }

  document.querySelectorAll(".filter").forEach((button) => button.addEventListener("click", () => {
    activeKind = button.dataset.kind;
    document.querySelectorAll(".filter").forEach((item) => item.classList.toggle("active", item === button));
    renderCapabilities();
  }));
  elements.execute.addEventListener("click", executeSelected);
  elements.open.addEventListener("click", openCorpus);
  elements.corpus.addEventListener("keydown", (event) => { if (event.key === "Enter") void openCorpus(); });
  void initialize();
})();
