/**
 * Red-phase suite for products/renown-vscode — task 4 of the R3 lsp
 * stream, subtask 2: the bun CJS bundles and the headless vsix packaging
 * smoke.
 * Contract: specs/contracts/r3-interfaces.md §2.4 (both bundles explicitly
 * CJS — the extension host `require()`s the manifest main and bun emits
 * ESM by default; client externalizes "vscode"; the server bundle is
 * self-contained off src/server-main.ts and never relies on
 * import.meta.main), §2.5 (the pinned `package` script runs headlessly:
 * exit 0, the vsix exists, and `unzip -l` lists extension/package.json +
 * extension/dist/extension.js + extension/dist/server.js — the frozen
 * listing floor; `unzip` is a recorded dev-machine tool assumption),
 * ADR-0010 §4 (the vsce adjudication).
 *
 * The suite runs the scaffold's own scripts as subprocesses in the
 * product directory (the bundles resolve ../../../packages/renown-lsp, so
 * the build cannot be relocated to a temp dir). The vsix is removed after
 * the listing assertion — dist/ is gitignored, the vsix is not.
 *
 * [ADR-0013] adds the manifest surface this file now pins: the
 * `contributes.commands` set bidirectionally against the registered ids
 * (D3), `contributes.languages` still bound to `.rn` alone (D5), and the
 * `contributes.configuration` set with its types and defaults (D2/D5). No
 * §2.5 assertion is inverted — the vsix listing floor is unchanged and no
 * manifest field appears in the listing — so the four tests above are
 * carried forward unchanged.
 *
 * [ADR-0014] widens both pinned sets: two more commands
 * (renown.showVersionLens, renown.showResolutionPanel) and one more
 * setting (renown.authoring.enabled), version 0.2.0 -> 0.3.0. Same two
 * tests, same style, updated pinned tables -- see the note at their
 * definition below.
 *
 * Counts, mechanically: 4 pre-ADR-0013 tests here + 2 new = 6;
 * extension.test.ts 10 + 13 = 23. Task 4, subtask 2 of 2 (29 for the
 * task). The e960e1a headers disagreed — this file claimed 13 for the
 * task, extension.test.ts claimed 14, and the true total was 10 + 4 = 14:
 * the R3-gate R1 amendment added a test to the sibling and updated only
 * that file's header. Both headers are corrected together here.
 */
import { describe, test, expect } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const PRODUCT = fileURLToPath(new URL("..", import.meta.url));

function run(args: readonly string[], timeout: number, env: Readonly<Record<string, string>> = {}): { status: number | null; stdout: string; stderr: string } {
  const out = spawnSync(process.execPath, args, { cwd: PRODUCT, encoding: "utf8", timeout, env: { ...process.env, ...env } });
  return { status: out.status, stdout: out.stdout ?? "", stderr: out.stderr ?? "" };
}

/** No ESM syntax may survive into a CJS bundle the extension host will require(). */
function expectCjs(bundle: string): void {
  expect(/^\s*import\s.+\sfrom\s/m.test(bundle)).toBe(false);
  expect(/^\s*export\s+(default|const|function|class|\{)/m.test(bundle)).toBe(false);
}

describe("the bun CJS bundles (§2.4)", () => {
  test("build:client emits dist/extension.js as CJS with vscode external", () => {
    const out = run(["run", "build:client"], 120_000);
    expect(out.status).toBe(0);
    const bundlePath = join(PRODUCT, "dist", "extension.js");
    expect(existsSync(bundlePath)).toBe(true);
    const bundle = readFileSync(bundlePath, "utf8");
    expectCjs(bundle);
    // The editor API stays external: the host injects it at require time.
    expect(/require\(["']vscode["']\)/.test(bundle)).toBe(true);
  }, 130_000);

  test("build:server emits dist/server.js as a self-contained CJS server", () => {
    const out = run(["run", "build:server"], 120_000);
    expect(out.status).toBe(0);
    const bundlePath = join(PRODUCT, "dist", "server.js");
    expect(existsSync(bundlePath)).toBe(true);
    const bundle = readFileSync(bundlePath, "utf8");
    expectCjs(bundle);
    // Self-contained: the LSP framework and the renown packages are bundled
    // in, never required from disk (§2.4; node builtins stay external).
    expect(/require\(["']vscode-languageserver["']\)/.test(bundle)).toBe(false);
    expect(/require\(["']@soverain\//.test(bundle)).toBe(false);
    expect(bundle).toContain("startLspServer");
    expect(statSync(bundlePath).size).toBeGreaterThan(100_000);
  }, 130_000);
});

describe("the vsix packaging smoke (§2.5)", () => {
  test("the package script writes to a temporary path and leaves the user's VSIX untouched", () => {
    const existingPath = join(PRODUCT, "renown-vscode.vsix");
    const existing = existsSync(existingPath) ? readFileSync(existingPath) : null;
    const directory = mkdtempSync(join(tmpdir(), "renown-vsix-smoke-"));
    const vsix = join(directory, "renown-vscode.vsix");
    try {
      const out = run(["run", "package"], 300_000, { RENOWN_VSIX_OUT: vsix });
      expect(out.status).toBe(0);
      expect(existsSync(vsix)).toBe(true);
      const listing = spawnSync("unzip", ["-l", vsix], { encoding: "utf8" });
      expect(listing.status).toBe(0);
      expect(listing.stdout).toContain("extension/package.json");
      expect(listing.stdout).toContain("extension/dist/extension.js");
      expect(listing.stdout).toContain("extension/dist/server.js");
      expect(listing.stdout).toContain("extension/media/renown-caret.svg");
      expect(listing.stdout).toContain("extension/language-configuration.json");
      expect(listing.stdout).toContain("extension/syntaxes/renown.tmLanguage.json");
      expect(listing.stdout).toContain("extension/syntaxes/renown-embedded.tmLanguage.json");
      expect(listing.stdout).toContain("extension/syntaxes/renown-injection.tmLanguage.json");
      expect(listing.stdout).toContain("extension/themes/renown-obsidian-color-theme.json");
      expect(listing.stdout).toContain("extension/themes/renown-paper-color-theme.json");
      expect(existsSync(existingPath) ? readFileSync(existingPath) : null).toEqual(existing);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  }, 310_000);
});

// ─── [ADR-0013] the contributed manifest surface (D2, D3, D5) ────────────────

interface ContributedCommand {
  command: string;
  title: string;
}

interface ContributedLanguage {
  id: string;
  extensions?: string[];
  aliases?: string[];
  filenamePatterns?: string[];
  configuration?: string;
}

interface ConfigurationProperty {
  type: string;
  default?: unknown;
  description?: string;
}

interface Manifest {
  version: string;
  engines: { vscode: string };
  capabilities?: { untrustedWorkspaces?: { supported: string; description: string; restrictedConfigurations: string[] } };
  contributes: {
    // Optional in the type, mandatory in the assertions: an absent block must
    // read as a clear red, not as a TypeError from a non-null assumption.
    commands?: ContributedCommand[];
    configuration?: { title: string; properties: Record<string, ConfigurationProperty> };
    languages?: ContributedLanguage[];
    viewsContainers?: { secondarySidebar?: { id: string; title: string; icon: string }[] };
    views?: Record<string, { id: string; name: string; type?: string }[]>;
    viewsWelcome?: { view: string; contents: string }[];
    customEditors?: { viewType: string; displayName: string; selector: { filenamePattern: string }[]; priority: string }[];
    keybindings?: { command: string; key: string; when: string }[];
    grammars?: { language?: string; scopeName: string; path: string; injectTo?: string[] }[];
    themes?: { label: string; uiTheme: string; path: string }[];
  };
}

function readManifest(): Manifest {
  const path = join(PRODUCT, "package.json");
  if (!existsSync(path)) throw new Error(`vacuity: no extension manifest at ${path}`);
  return JSON.parse(readFileSync(path, "utf8")) as Manifest;
}

/**
 * The ids the extension actually registers, read out of the source rather
 * than imported: this file has no vscode mock seam (that is extension.test.ts,
 * and §2.3 pins it to exactly two mocked specifiers). The pinned call style is
 * a literal id at each `registerCommand("…")` site, which is what
 * src/extension.ts already does; the count assertion below turns a scan that
 * matches nothing into a red test rather than a vacuous pass.
 */
function registeredCommandIds(): string[] {
  const root = join(PRODUCT, "src");
  const sources = readdirSync(root).filter((name) => name.endsWith(".ts")).map((name) => readFileSync(join(root, name), "utf8")).join("\n");
  return [...sources.matchAll(/registerCommand\(\s*"([^"]+)"/g)].map((match) => match[1]!);
}

describe("the contributed command and configuration surface (ADR-0013 D3/D5)", () => {
  // [ADR-0014] widens the pinned surface: two new commands
  // (renown.showVersionLens, renown.showResolutionPanel) and one new
  // setting (renown.authoring.enabled), version 0.2.0 -> 0.3.0. The vsix
  // listing floor below is untouched -- no manifest field appears in that
  // listing, so none of its assertions are inverted by this widening.
  const PINNED_COMMANDS: Record<string, string> = {
    "renown.refreshAudit": "Renown: Refresh Audit Status",
    "renown.restartServer": "Renown: Restart Language Server",
    "renown.showAudit": "Renown: Show Audit Report",
    "renown.showCard": "Renown: Show Entity Card",
    "renown.showResolutionPanel": "Renown: Show Definition Viewer",
    "renown.showVersionLens": "Renown: Show Version Lens",
    "renown.showDefinitionViewer": "Renown: Show Definition Viewer",
    "renown.selectDefinitionLens": "Renown: Select Definition Lens",
    "renown.migratePins": "Renown: Migrate Legacy Definition Pins",
    "renown.retrySaveCommits": "Renown: Retry Save Commits",
    "renown.splitDefinition": "Renown: Split Definition",
    "renown.mergeDefinition": "Renown: Merge Definition",
    "renown.createReknownNote": "Renown: Create Reknown Note",
    "renown.openReknownNote": "Renown: Open Reknown Note",
    "renown.adoptReknownNote": "Renown: Adopt Reknown Note",
    "renown.previewReknownNote": "Renown: Preview Reknown Note",
    "renown.recordSequenceRevision": "Renown: Record Sequence Revision",
    "renown.applySequenceUpdate": "Renown: Apply Sequence Update",
    "renown.compareSequenceRevision": "Renown: Compare Sequence Revision",
    "renown.migrateLegacyRnd": "Renown: Migrate Legacy Document",
    "renown.convertRnToRnd": "Renown: Convert .rn to .rnd",
    "renown.multimodal.start": "Renown: Start Voice + ASL Input",
    "renown.multimodal.stop": "Renown: Stop Voice + ASL Input",
    "renown.multimodal.teach": "Renown: Teach a Rag Sign",
    "renown.multimodal.calibrateNumbers": "Renown: Calibrate ASL Numbers 1–5",
    "renown.multimodal.installModel": "Renown: Install Private SignRep Model",
    "renown.multimodal.trainModel": "Renown: Train Personal ASL Model",
    "renown.multimodal.exportArchive": "Renown: Export ASL Dataset",
    "renown.multimodal.backupArchive": "Renown: Back Up Encrypted Recording Archive",
    "renown.multimodal.moveArchive": "Renown: Move Recording Archive",
    "renown.multimodal.purgeArchive": "Renown: Purge All Recordings",
  };

  const PINNED_CONFIGURATION: Record<string, { type: string; default: unknown }> = {
    "renown.authoring.enabled": { type: "boolean", default: true },
    "renown.corpusRoot": { type: "string", default: "" },
    "renown.receipts.enabled": { type: "boolean", default: true },
    "renown.serverPath": { type: "string", default: "" },
    "renown.saveCommits.enabled": { type: "boolean", default: true },
    "renown.saveCommits.includeAutoSaves": { type: "boolean", default: false },
    "renown.saveCommits.metadata": { type: "object", default: {} },
    "renown.saveCommits.validators": { type: "array", default: [] },
    "renown.inlineDiagnostics.enabled": { type: "boolean", default: true },
    "renown.inlineDiagnostics.maxLength": { type: "integer", default: 120 },
    "renown.multimodal.codesignIdentity": { type: "string", default: "-" },
  };

  test("the contributed v0.6 commands, language hosts, and .rnd opener are pinned", () => {
    const manifest = readManifest();
    const contributed = manifest.contributes.commands;
    if (contributed === undefined) throw new Error("red: contributes.commands is not declared");
    expect(Array.isArray(contributed)).toBe(true);
    expect(contributed.length).toBe(31);

    const contributedIds = contributed.map((entry) => entry.command).sort();
    expect(contributedIds).toEqual(Object.keys(PINNED_COMMANDS).sort());
    for (const entry of contributed) {
      expect(entry.title).toBe(PINNED_COMMANDS[entry.command]);
    }

    // Bidirectional: a contributed id the extension never registers is a
    // palette entry that does nothing; a registered id that is not contributed
    // is unreachable from the palette. Both directions are pinned here.
    const registered = registeredCommandIds();
    expect(registered.length).toBe(31);
    expect([...registered].sort()).toEqual(contributedIds);

    expect(manifest.contributes.languages).toEqual([
      { id: "renown", extensions: [".rn"], aliases: ["Renown"], configuration: "./language-configuration.json" },
      { id: "typescript", filenamePatterns: ["*.ts.rn", "*.mts.rn", "*.cts.rn"] },
      { id: "typescriptreact", filenamePatterns: ["*.tsx.rn"] },
      { id: "javascript", filenamePatterns: ["*.js.rn", "*.mjs.rn", "*.cjs.rn"] },
      { id: "javascriptreact", filenamePatterns: ["*.jsx.rn"] },
      { id: "python", filenamePatterns: ["*.py.rn", "*.pyi.rn"] },
    ]);

    expect(manifest.version).toBe("0.6.0");
    expect(manifest.engines.vscode).toBe("^1.106.0");
    expect(manifest.capabilities?.untrustedWorkspaces?.supported).toBe("limited");
    expect(manifest.capabilities?.untrustedWorkspaces?.description).toContain("all Git hooks, validators, definition writes, migrations, and revision publication are disabled");
    expect(manifest.contributes.customEditors).toEqual([{
      viewType: "renown.rndDocument",
      displayName: "Reknown Document",
      selector: [{ filenamePattern: "*.rnd" }],
      priority: "default",
    }]);
    expect(manifest.contributes.keybindings).toEqual([{
      command: "renown.createSequenceFromSelection",
      key: "tab",
      when: "editorTextFocus && editorLangId == renown && resourceScheme == file && editorHasSelection && !editorHasMultipleSelections && !inSnippetMode && !suggestWidgetVisible && config.renown.authoring.enabled && isWorkspaceTrusted",
    }]);
    expect(manifest.contributes.grammars?.map((grammar) => grammar.scopeName)).toEqual([
      "text.html.markdown.renown",
      "source.renown.embedded",
      "renown.injection",
    ]);
    expect(manifest.contributes.themes).toEqual([
      { label: "Renown Obsidian", uiTheme: "vs-dark", path: "./themes/renown-obsidian-color-theme.json" },
      { label: "Renown Paper", uiTheme: "vs", path: "./themes/renown-paper-color-theme.json" },
    ]);
  });

  test("the manifest contributes exactly one lowercase renown Secondary Side Bar webview", () => {
    const manifest = readManifest();
    expect(manifest.contributes.viewsContainers?.secondarySidebar).toEqual([
      { id: "renown", title: "renown", icon: "media/renown-caret.svg" },
    ]);
    expect(manifest.contributes.views?.renown).toEqual([
      { id: "renown.sidecar", name: "renown", type: "webview" },
    ]);
    expect(manifest.contributes.viewsWelcome).toHaveLength(1);
    const notesWelcome = manifest.contributes.viewsWelcome?.[0];
    expect(notesWelcome?.view).toBe("renown.reknownNotes");
    expect(notesWelcome?.contents).toContain("small regular manifest");
    expect(notesWelcome?.contents).toContain("visible `.rn` sequence heads");
    expect(notesWelcome?.contents).toContain("command:renown.createReknownNote");
    expect(notesWelcome?.contents).toContain("command:renown.adoptReknownNote");
  });

  test("contributes.configuration includes deterministic-save and inline-diagnostic settings", () => {
    const manifest = readManifest();
    const configuration = manifest.contributes.configuration;
    if (configuration === undefined) throw new Error("red: contributes.configuration is not declared");
    // The pinned form is the single object, not the array form.
    expect(Array.isArray(configuration)).toBe(false);
    expect(configuration.title).toBe("Renown");

    const properties = configuration.properties;
    expect(Object.keys(properties).sort()).toEqual(Object.keys(PINNED_CONFIGURATION).sort());

    for (const [key, pinned] of Object.entries(PINNED_CONFIGURATION)) {
      const property = properties[key];
      if (property === undefined) throw new Error(`vacuity: ${key} is not contributed`);
      expect(property.type).toBe(pinned.type);
      // Declared, not merely absent-and-falsy: VS Code shows the declared
      // default in the settings UI, and D2's semantics are stated in terms of
      // it (receipts on by default, both paths empty by default).
      expect(Object.hasOwn(property, "default")).toBe(true);
      expect(property.default).toEqual(pinned.default);
      expect(typeof property.description).toBe("string");
      expect((property.description ?? "").length).toBeGreaterThan(0);
    }
  });
});
