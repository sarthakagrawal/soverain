const corpus = Object.freeze({
  corpusRoot: "/fixtures/rn-only",
  documents: Object.freeze([
    Object.freeze({ path: "entities/cave.rn", kind: "rn", role: "entity-card", title: "cave", writable: true }),
    Object.freeze({ path: "research/darksight.rn", kind: "rn", role: "research", title: "darksight", writable: true }),
    Object.freeze({ path: "research/monochrome-destiny.rnd", kind: "rnd", role: "research", title: "monochrome destiny", writable: true }),
    Object.freeze({ path: "research/old-research.rnd", kind: "legacy-rnd", role: "research", title: "old research", writable: false }),
  ]),
  registry: Object.freeze({ status: "ready", digest: "browser-story", entities: 1, propositions: 0, tags: 0, dimensions: 0 }),
  counts: Object.freeze({ rn: 2, rnd: 2, entities: 1, propositions: 0, issues: 0 }),
  entryPoints: Object.freeze([{ path: "research/darksight.rn", label: "darksight", kind: "research" }]),
  issues: Object.freeze([]),
  authoring: Object.freeze({ rn: "available", rnd: "available" }),
});

const researchPath = "research/darksight.rn";
const definitionPath = "entities/cave.rn";
const rndPath = "research/monochrome-destiny.rnd";
let researchText = "{<The way out is through the darkness. ^cave>}\n";
let definitionText = "#!renown/1.1\n# cave\n\nCurrent definition:\n\nundefined\n";
let rndText = "# Monochrome destiny\n\n{<The first destiny is cast by glorious light. ^cave>}\n";
let rndToken = "rnd-v1";
let rndRecorded = false;
let rndApplied = false;
let legacyMigrated = false;
let configuredSettings = {
  "renown.corpusRoot": "",
  "renown.receipts.enabled": true,
  "renown.serverPath": "",
  "renown.inlineDiagnostics.enabled": true,
  "renown.inlineDiagnostics.maxLength": 120,
};

function corpusWithRnd(path, title) {
  return {
    ...corpus,
    documents: [...corpus.documents, { path, kind: "rnd", role: "research", title, writable: true }].sort((left, right) => left.path.localeCompare(right.path)),
    counts: { ...corpus.counts, rnd: corpus.counts.rnd + 1 },
  };
}

function migratedCorpus() {
  return {
    ...corpus,
    documents: corpus.documents.map((item) => item.path === "research/old-research.rnd" ? { ...item, kind: "rnd", writable: true } : item),
  };
}

function markLanguageCall(name) {
  const calls = new Set((document.documentElement.dataset.languageCalls ?? "").split(",").filter(Boolean));
  calls.add(name);
  document.documentElement.dataset.languageCalls = [...calls].join(",");
}

function markRndToolCall(name) {
  const calls = new Set((document.documentElement.dataset.rndToolCalls ?? "").split(",").filter(Boolean));
  calls.add(name);
  document.documentElement.dataset.rndToolCalls = [...calls].join(",");
}

function positionFor(text, offset) {
  const before = text.slice(0, offset);
  return { line: before.split("\n").length - 1, character: offset - before.lastIndexOf("\n") - 1 };
}

globalThis.__DARKSIGHT_TEST_BRIDGE__ = async (method, params) => {
  if (method === "system.hello") return { name: "darksight", protocolVersion: 2, renownBaseline: { version: "0.6.0" }, compatibility: "uncertified", blockedCapabilities: 15, receipt: null };
  if (method === "capabilities.list") {
    const response = await fetch("/src/capabilities.json");
    const catalog = await response.json();
    return { baseline: catalog.baseline, capabilities: catalog.capabilities.map((item) => ({ ...item, availability: item.backend === "shared" ? "available" : "awaiting-human-workbench-export" })) };
  }
  if (method === "settings.get") return { settings: configuredSettings };
  if (method === "settings.updateMany") {
    configuredSettings = { ...configuredSettings, ...params.values };
    document.documentElement.dataset.settingsUpdate = `${String(configuredSettings["renown.receipts.enabled"])}:${String(configuredSettings["renown.inlineDiagnostics.enabled"])}:${String(configuredSettings["renown.inlineDiagnostics.maxLength"])}`;
    return { settings: configuredSettings };
  }
  if (method === "workspace.open" || method === "workspace.refresh") return { corpus };
  if (method === "document.open") {
    const definition = params.path === definitionPath;
    return {
      path: params.path,
      text: definition ? definitionText : researchText,
      versionToken: definition ? "definition-v1" : "browser-v1",
      writable: true,
      authoring: "available",
    };
  }
  if (method === "document.save") {
    if (params.path === definitionPath) {
      if (params.versionToken !== "definition-v1") throw Object.assign(new Error("The definition changed outside Darksight."), { code: -32041 });
      if (params.definitionRevision === undefined) {
        throw Object.assign(new Error("Definition cards require an append-only classified revision."), { code: -32042, data: { handle: "cave" } });
      }
      document.documentElement.dataset.definitionRevision = params.definitionRevision.editKind;
      definitionText = "#!renown/1.1\n# cave\n\nCurrent definition:\n\nA place where shadows are first mistaken for the world. ^def-v1(active)\n";
      return { path: params.path, text: definitionText, versionToken: "definition-v2", commit: "fedcba9876543210", diagnostics: [] };
    }
    if (params.path !== researchPath || params.versionToken !== "browser-v1") throw Object.assign(new Error("The document changed outside Darksight."), { code: -32041 });
    researchText = params.text;
    return { path: params.path, text: researchText, versionToken: "browser-v2", commit: "0123456789abcdef", diagnostics: [] };
  }
  if (method === "rnd.open") {
    if (typeof params.path !== "string" || !params.path.endsWith(".rnd")) throw new Error("Unknown .rnd document.");
    if (params.path === "research/old-research.rnd" && !legacyMigrated) return {
      path: params.path,
      snapshot: { kind: "legacy", token: "legacy-v1", members: [{ sequenceId: "legacy-one", source: "{<An old sequence. ^cave>}" }] },
      projection: { text: "# Old research\n\n{<An old sequence. ^cave>}\n", spans: [], readonlyReason: "Legacy .rnd packages require migration before editing." },
    };
    return {
      path: rndPath,
      snapshot: {
        kind: "v2",
        token: rndToken,
        members: [
          { sequenceId: "seq-origin", pinnedSource: "{<The first destiny is cast by glorious light. ^cave>}" },
          { sequenceId: "seq-shadow", pinnedSource: "{<The shadow still carries the light. ^cave>}" },
        ],
      },
      projection: { text: rndText, spans: [], readonlyReason: null },
    };
  }
  if (method === "rnd.save") {
    if (params.snapshotToken !== rndToken) throw Object.assign(new Error("The .rnd snapshot changed outside Darksight."), { code: -32030 });
    if (params.identities === undefined || params.divergences === undefined) {
      return {
        saved: false,
        reconciliation: {
          kind: "reconcile",
          snapshotToken: rndToken,
          message: "Sequence identity and a recorded loose head require an explicit choice.",
          ambiguities: [{
            id: "split-1",
            kind: "split",
            oldSequenceIds: ["seq-origin"],
            nextIndexes: [0, 1],
            message: "One prior sequence became two. Choose which result retains its identity.",
          }],
          divergences: [{
            sequenceId: "seq-shadow",
            pinnedBlob: "pinned",
            looseBlob: "loose",
            projectionSource: "{<The editor follows one path. ^cave>}",
            looseSource: "{<The recorded loose head follows another. ^cave>}",
            recorded: true,
          }],
        },
      };
    }
    if (params.identities[0]?.ambiguityId !== "split-1" || params.identities[0]?.retainedNextIndex !== 1
      || params.divergences["seq-shadow"] !== "loose") throw new Error("Darksight submitted the wrong reconciliation choices.");
    document.documentElement.dataset.rndResolution = "split-1:1|seq-shadow:loose";
    rndText = params.text;
    rndToken = "rnd-v2";
    return {
      saved: true,
      snapshot: { kind: "v2", token: rndToken, members: [] },
      projection: { text: rndText, spans: [], readonlyReason: null },
      corpus,
    };
  }
  if (method === "rnd.preview") {
    markRndToolCall("preview");
    return { path: rndPath, snapshotToken: rndToken, markdown: "# Monochrome destiny\n\nThe chosen destiny is cast by glorious light.", lints: [] };
  }
  if (method === "rnd.inspectUpdates") {
    markRndToolCall("inspect");
    return {
      path: rndPath,
      legacy: false,
      updates: [
        ...(rndApplied ? [] : [{ sequenceId: "seq-shadow", pinnedBlob: "pinned", currentBlob: "recorded", currentPath: "research/shadow.rn", state: "newer", applicable: true, message: "A newer recorded loose-head revision is available." }]),
        ...(rndRecorded ? [] : [{ sequenceId: "seq-origin", pinnedBlob: "pinned", currentBlob: null, currentPath: "research/origin.rn", state: "unrecorded", applicable: false, message: "The loose head has unrecorded bytes. Record them before applying." }]),
      ],
    };
  }
  if (method === "rnd.compare") {
    markRndToolCall("compare");
    return { sequenceId: params.sequenceId, pinnedBlob: "pinned", currentBlob: "recorded", currentPath: "research/shadow.rn", pinnedSource: "{<The pinned shadow. ^cave>}", currentSource: "{<The recorded shadow carries more light. ^cave>}", state: "newer" };
  }
  if (method === "rnd.recordRevision") {
    if (params.path !== "research/origin.rn") throw new Error("Wrong loose head selected for recording.");
    markRndToolCall("record");
    rndRecorded = true;
    return { changed: true };
  }
  if (method === "rnd.applyUpdates") {
    if (params.path !== rndPath || params.sequenceIds[0] !== "seq-shadow") throw new Error("Wrong recorded update selected.");
    markRndToolCall("apply");
    rndApplied = true;
    return { value: { changed: true }, corpus };
  }
  if (method === "rnd.create") {
    document.documentElement.dataset.composeCall = `${method}:${params.path}`;
    return { value: { created: true }, corpus: corpusWithRnd(params.path, params.title) };
  }
  if (method === "rnd.adopt") {
    if (params.files.join(",") !== "research/darksight.rn,entities/cave.rn") throw new Error("Adoption order was lost.");
    document.documentElement.dataset.composeCall = `${method}:${params.path}`;
    return { value: { created: true }, corpus: corpusWithRnd(params.path, params.title) };
  }
  if (method === "rnd.convert") {
    if (params.sourcePath !== researchPath) throw new Error("Wrong conversion source.");
    document.documentElement.dataset.composeCall = `${method}:${params.targetPath}`;
    return { value: { created: true }, corpus: corpusWithRnd(params.targetPath, params.title) };
  }
  if (method === "rnd.migrate") {
    if (params.path !== "research/old-research.rnd") throw new Error("Wrong legacy document selected.");
    if (params.apply !== true) {
      document.documentElement.dataset.migrationCalls = "preview";
      return { migrated: false, previewToken: "migration-review-1", preview: { title: "Old research", recoveryPath: "/fixtures/rn-only/.renown/migrations/old-research-v1", members: [{ sequenceId: "legacy-one", source: "{<An old sequence. ^cave>}" }] } };
    }
    if (params.previewToken !== "migration-review-1") throw new Error("Migration review token was lost.");
    legacyMigrated = true;
    document.documentElement.dataset.migrationCalls = "preview,apply";
    return { migrated: true, snapshot: { kind: "v2", token: "migrated-v2", members: [] }, corpus: migratedCorpus() };
  }
  if (method === "lsp.completions") {
    markLanguageCall("completion");
    const caret = params.text.lastIndexOf("^") + 1;
    let end = caret;
    while (/[A-Za-z0-9_-]/.test(params.text[end] ?? "")) end += 1;
    return [{
      label: "cave",
      kind: 18,
      textEdit: { range: { start: positionFor(params.text, caret), end: positionFor(params.text, end) }, newText: "cave" },
      documentation: { kind: "markdown", value: "**def-v1**\n\nA place where shadows are first mistaken for the world." },
      command: { command: "renown.recordReceipt", arguments: [{ handle: "cave" }] },
    }];
  }
  if (method === "lsp.acceptCompletion") {
    markLanguageCall("receipt");
    return { recorded: true };
  }
  if (method === "lsp.hover") {
    markLanguageCall("hover");
    return { contents: { kind: "markdown", value: "**^cave**\n\n**def-v1**\n\nA place where shadows are first mistaken for the world." } };
  }
  if (method === "lsp.definition") {
    markLanguageCall("definition");
    return { uri: "file:///fixtures/rn-only/entities/cave.rn", range: { start: { line: 4, character: 0 }, end: { line: 4, character: 9 } } };
  }
  if (method === "lsp.inlayHints") {
    markLanguageCall("inlays");
    return [{ position: { line: 0, character: 7 }, label: ": philosophy", kind: 1 }];
  }
  if (method === "lsp.codeActions") {
    markLanguageCall("actions");
    return [{ title: "Keep the canonical cave atom", kind: "quickfix", edit: { changes: { "file:///fixtures/rn-only/research/darksight.rn": [{ range: { start: { line: 0, character: 43 }, end: { line: 0, character: 47 } }, newText: "cave" }] } } }];
  }
  if (method === "lsp.diagnostics") return params.text.includes("edited in Darksight") ? [] : [{ source: "renown", code: "story", severity: 3, message: "The corpus reached the editor.", range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } } }];
  if (method === "audit.run") {
    document.documentElement.dataset.auditCalls = "audit";
    return {
      ok: true,
      schema: "renown/audit@1",
      receipts: { records: 7, malformed: 0, files: 1 },
      informedUseRate: 0.75,
      rawUses: { count: 2, judged: 2, backlog: [] },
      findings: [{ code: "raw-use", path: "research/darksight.rn", message: "A visible use still needs a receipt." }],
    };
  }
  if (method === "runtime.restart") {
    document.documentElement.dataset.auditCalls = `${document.documentElement.dataset.auditCalls},restart`;
    return { restarted: true };
  }
  throw new Error(`Unexpected browser-story method: ${method}`);
};

const story = new URLSearchParams(location.search).get("story");
if (story === "theme") {
  if (sessionStorage.getItem("darksight-theme-story") !== "reloaded") {
    const toggleTheme = setInterval(() => {
      const toggle = document.getElementById("theme-toggle");
      if (!toggle) return;
      toggle.click();
      sessionStorage.setItem("darksight-theme-story", "reloaded");
      clearInterval(toggleTheme);
      location.reload();
    }, 25);
  }
} else if (story === "corpus" || story === "document" || story === "authoring" || story === "definition" || story === "language" || story === "rnd-reconcile" || story === "rnd" || story === "rnd-tools" || story === "audit" || story === "compose-create" || story === "compose-adopt" || story === "compose-convert" || story === "migrate" || story === "settings") {
  let attempts = 0;
  let definitionSubmitted = false;
  let rndSubmitted = false;
  let languageStep = 0;
  let rndToolStep = 0;
  let composeSubmitted = false;
  let migrationSubmitted = false;
  let settingsSubmitted = false;
  const drive = setInterval(() => {
    attempts += 1;
    const open = document.getElementById("open-corpus");
    const input = document.getElementById("corpus-path");
    if (document.body.dataset.workspaceState === "no-corpus" && open && input && !open.disabled) {
      input.value = "~/svrn-sarthak";
      open.click();
      return;
    }
    if (document.body.dataset.workspaceState === "corpus-open") {
      if (story === "corpus") {
        clearInterval(drive);
        return;
      }
      if (story === "settings") {
        if (!document.getElementById("settings-dialog")?.open && !settingsSubmitted) document.getElementById("show-settings")?.click();
      } else if (story === "audit") {
        if (!document.getElementById("audit-dialog")?.open && !document.documentElement.dataset.auditCalls) document.getElementById("run-audit")?.click();
      } else if (story.startsWith("compose-")) {
        if (!document.getElementById("compose-rnd-dialog")?.open && !document.documentElement.dataset.composeCall && !composeSubmitted) document.getElementById("compose-rnd")?.click();
      } else {
        const targetTitle = story === "definition" ? "cave" : story === "migrate" ? "old research" : story === "rnd" || story === "rnd-reconcile" || story === "rnd-tools" ? "monochrome destiny" : "darksight";
        const target = [...document.querySelectorAll(".tree-document")].find((item) => item.textContent.includes(targetTitle));
        if (target && document.getElementById("document-view")?.hidden) {
          target.click();
          if (story !== "authoring" && story !== "definition" && story !== "language" && story !== "rnd" && story !== "rnd-reconcile" && story !== "rnd-tools" && story !== "migrate") clearInterval(drive);
        }
      }
    }
    if (story === "settings" && document.getElementById("settings-dialog")?.open && !settingsSubmitted) {
      document.getElementById("settings-receipts").checked = false;
      document.getElementById("settings-inline-diagnostics").checked = false;
      document.getElementById("settings-diagnostic-length").value = "64";
      settingsSubmitted = true;
      document.getElementById("settings-form")?.requestSubmit();
    }
    if (story === "settings" && document.documentElement.dataset.settingsUpdate === "false:false:64"
      && [...document.querySelectorAll(".event")].some((item) => item.textContent.includes("Renown settings saved"))) {
      if (!document.getElementById("settings-dialog")?.open) document.getElementById("show-settings")?.click();
      else {
        document.documentElement.dataset.settingsStory = "complete";
        clearInterval(drive);
      }
    }
    if (story.startsWith("compose-") && document.getElementById("compose-rnd-dialog")?.open && !composeSubmitted) {
      const mode = story.slice("compose-".length);
      const expected = mode === "create" ? "created" : mode === "adopt" ? "adopted" : "converted";
      const modeSelect = document.getElementById("compose-rnd-mode");
      modeSelect.value = mode;
      modeSelect.dispatchEvent(new Event("change", { bubbles: true }));
      document.getElementById("compose-rnd-path").value = `research/${expected}.rnd`;
      document.getElementById("compose-rnd-document-title").value = `${expected} destiny`;
      if (mode === "create") document.getElementById("compose-rnd-source").value = "{<Created in Darksight. ^cave>}";
      if (mode === "adopt") document.getElementById("compose-rnd-files").value = "research/darksight.rn\nentities/cave.rn";
      if (mode === "convert") document.getElementById("compose-rnd-convert-source").value = researchPath;
      composeSubmitted = true;
      document.getElementById("compose-rnd-form")?.requestSubmit();
    }
    if (story.startsWith("compose-") && document.documentElement.dataset.composeCall
      && document.getElementById("document-path")?.textContent === `research/${story.slice("compose-".length) === "create" ? "created" : story.slice("compose-".length) === "adopt" ? "adopted" : "converted"}.rnd`) {
      document.documentElement.dataset.composeStory = story;
      clearInterval(drive);
    }
    if (story === "migrate" && document.getElementById("document-kind")?.textContent === "LEGACY-RND"
      && !document.getElementById("rnd-migration-dialog")?.open && !document.documentElement.dataset.migrationCalls) document.getElementById("rnd-migrate")?.click();
    if (story === "migrate" && document.getElementById("rnd-migration-dialog")?.open && !migrationSubmitted) {
      migrationSubmitted = true;
      document.getElementById("rnd-migration-form")?.requestSubmit();
    }
    if (story === "migrate" && document.documentElement.dataset.migrationCalls === "preview,apply"
      && document.getElementById("document-kind")?.textContent === "RND"
      && [...document.querySelectorAll(".event")].some((item) => item.textContent.includes("recovery preserved"))) {
      document.documentElement.dataset.migrationStory = "complete";
      clearInterval(drive);
    }
    if (story === "audit" && document.getElementById("audit-content")?.textContent.includes("raw-use")
      && document.documentElement.dataset.auditCalls === "audit") document.getElementById("restart-language")?.click();
    if (story === "audit" && document.documentElement.dataset.auditCalls === "audit,restart"
      && [...document.querySelectorAll(".event")].some((item) => item.textContent.includes("language service restarted"))) {
      document.documentElement.dataset.auditStory = "complete";
      clearInterval(drive);
    }
    if (story === "authoring" && document.getElementById("document-state")?.textContent === "saved"
      && !document.getElementById("document-editor")?.value.includes("edited in Darksight")) {
      const editor = document.getElementById("document-editor");
      editor.value = "{<edited in Darksight ^cave>}\n";
      editor.dispatchEvent(new Event("input", { bubbles: true }));
      document.getElementById("save-document")?.click();
    }
    if (story === "authoring" && document.getElementById("document-editor")?.value.includes("edited in Darksight")
      && document.getElementById("document-state")?.textContent === "saved"
      && [...document.querySelectorAll(".event")].some((item) => item.textContent.includes("saved research/darksight.rn"))) clearInterval(drive);
    if (story === "definition" && document.getElementById("document-state")?.textContent === "saved"
      && document.getElementById("document-editor")?.value.includes("undefined")) {
      const editor = document.getElementById("document-editor");
      editor.value = editor.value.replace("undefined", "A place where shadows are first mistaken for the world.");
      editor.dispatchEvent(new Event("input", { bubbles: true }));
      document.getElementById("save-document")?.click();
    }
    if (story === "definition" && document.getElementById("definition-revision")?.open && !definitionSubmitted) {
      definitionSubmitted = true;
      document.getElementById("definition-revision-form")?.requestSubmit();
    }
    if (story === "definition" && document.getElementById("document-view")?.dataset.versionToken === "definition-v2"
      && document.getElementById("document-state")?.textContent === "saved"
      && [...document.querySelectorAll(".event")].some((item) => item.textContent.includes("saved entities/cave.rn"))) clearInterval(drive);
    if ((story === "rnd" || story === "rnd-reconcile") && document.getElementById("document-state")?.textContent === "saved"
      && document.getElementById("document-editor")?.value.includes("first destiny")) {
      const editor = document.getElementById("document-editor");
      editor.value = editor.value.replace("first destiny", "chosen destiny");
      editor.dispatchEvent(new Event("input", { bubbles: true }));
      document.getElementById("save-document")?.click();
    }
    if (story === "rnd-reconcile" && document.getElementById("rnd-reconciliation")?.open) {
      document.documentElement.dataset.rndReconcileStory = "complete";
      clearInterval(drive);
    }
    if (story === "rnd" && document.getElementById("rnd-reconciliation")?.open && !rndSubmitted) {
      rndSubmitted = true;
      document.querySelector('input[name="identity:split-1"][value="next:1"]')?.click();
      document.querySelector('input[name="divergence:seq-shadow"][value="loose"]')?.click();
      document.getElementById("rnd-reconciliation-form")?.requestSubmit();
    }
    if (story === "rnd" && document.getElementById("document-view")?.dataset.versionToken === "rnd-v2"
      && document.getElementById("document-state")?.textContent === "saved"
      && document.documentElement.dataset.rndResolution === "split-1:1|seq-shadow:loose") {
      document.documentElement.dataset.rndStory = "complete";
      clearInterval(drive);
    }
    if (story === "rnd-tools" && document.getElementById("document-editor")?.readOnly === false) {
      if (rndToolStep === 0 && document.getElementById("document-editor")?.value.includes("first destiny")) {
        document.getElementById("rnd-preview")?.click();
        rndToolStep = 1;
      } else if (rndToolStep === 1 && document.getElementById("editor-assist-content")?.textContent.includes("chosen destiny is cast")) {
        document.getElementById("rnd-revisions")?.click();
        rndToolStep = 2;
      } else if (rndToolStep === 2) {
        const compare = [...document.querySelectorAll(".assist-choice")].find((item) => item.textContent.includes("compare · seq-shadow"));
        if (compare) { compare.click(); rndToolStep = 3; }
      } else if (rndToolStep === 3 && document.getElementById("editor-assist-content")?.textContent.includes("recorded shadow carries more light")) {
        document.getElementById("rnd-revisions")?.click();
        rndToolStep = 4;
      } else if (rndToolStep === 4) {
        const record = [...document.querySelectorAll(".assist-choice")].find((item) => item.textContent.includes("record · seq-origin"));
        if (record) { record.click(); rndToolStep = 5; }
      } else if (rndToolStep === 5 && document.documentElement.dataset.rndToolCalls?.includes("record")) {
        const apply = [...document.querySelectorAll(".assist-choice")].find((item) => item.textContent.includes("apply · seq-shadow"));
        if (apply) { apply.click(); rndToolStep = 6; }
      } else if (rndToolStep === 6 && document.documentElement.dataset.rndToolCalls?.includes("apply")
        && [...document.querySelectorAll(".event")].some((item) => item.textContent.includes("applied recorded revision · seq-shadow"))) {
        document.documentElement.dataset.rndToolsStory = "complete";
        clearInterval(drive);
      }
    }
    if (story === "language" && document.getElementById("document-editor")?.readOnly === false) {
      const editor = document.getElementById("document-editor");
      if (languageStep === 0 && editor?.value.includes("^cave")) {
        editor.value = editor.value.replace("^cave", "^ca");
        editor.setSelectionRange(editor.value.indexOf("^ca") + 3, editor.value.indexOf("^ca") + 3);
        editor.dispatchEvent(new Event("input", { bubbles: true }));
        document.getElementById("editor-complete")?.click();
        languageStep = 1;
      } else if (languageStep === 1 && document.getElementById("editor-assist-title")?.textContent === "completions" && document.querySelector(".assist-choice")) {
        document.querySelector(".assist-choice").click();
        languageStep = 2;
      } else if (languageStep === 2 && document.documentElement.dataset.languageCalls?.includes("receipt") && editor?.value.includes("^cave")) {
        const at = editor.value.indexOf("cave") + 2;
        editor.setSelectionRange(at, at);
        document.getElementById("editor-hover")?.click();
        languageStep = 3;
      } else if (languageStep === 3 && document.getElementById("editor-assist-content")?.textContent.includes("shadows are first mistaken")) {
        document.getElementById("editor-inlays")?.click();
        languageStep = 4;
      } else if (languageStep === 4 && document.getElementById("editor-assist-content")?.textContent.includes(": philosophy")) {
        document.getElementById("editor-actions")?.click();
        languageStep = 5;
      } else if (languageStep === 5 && document.getElementById("editor-assist-content")?.textContent.includes("Keep the canonical cave atom")) {
        document.getElementById("editor-definition")?.click();
        languageStep = 6;
      } else if (languageStep === 6 && document.getElementById("editor-assist-content")?.textContent.includes("entities/cave.rn")) {
        document.documentElement.dataset.languageStory = "complete";
        clearInterval(drive);
      }
    }
    if (attempts >= 100) clearInterval(drive);
  }, 25);
}
