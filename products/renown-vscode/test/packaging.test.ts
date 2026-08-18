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
 * the build cannot be relocated to a temp dir). Packaging accepts an
 * explicit output path: tests own and remove a temporary vsix, while the
 * tracked release artifact is proved byte-identical before and after.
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
import { afterAll, beforeAll, describe, test, expect } from "bun:test";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const PRODUCT = fileURLToPath(new URL("..", import.meta.url));

function run(args: readonly string[], timeout: number): { status: number | null; stdout: string; stderr: string } {
  const out = spawnSync(process.execPath, args, { cwd: PRODUCT, encoding: "utf8", timeout });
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
  const trackedVsix = join(PRODUCT, "renown-vscode.vsix");
  const originalBytes = readFileSync(trackedVsix);
  const originalDigest = createHash("sha256").update(originalBytes).digest("hex");
  const temporaryDirectory = mkdtempSync(join(tmpdir(), "renown-vscode-package-"));
  const temporaryVsix = join(temporaryDirectory, "renown-vscode-test.vsix");
  let packageResult: ReturnType<typeof run> = { status: null, stdout: "", stderr: "not run" };

  beforeAll(() => {
    packageResult = run(["run", "scripts/package-vsix.ts", temporaryVsix], 300_000);
  });

  afterAll(() => {
    rmSync(temporaryDirectory, { recursive: true, force: true });
  });

  test("the package helper exits 0 and writes only the explicit output", () => {
    expect(packageResult.status).toBe(0);
    expect(packageResult.stderr).not.toContain("error:");
    expect(existsSync(temporaryVsix)).toBe(true);
  }, 310_000);

  test("the temporary vsix is self-contained and contains exactly both bundles", () => {
    if (!existsSync(temporaryVsix)) throw new Error("red: the package helper did not produce its explicit output");
    const listing = spawnSync("unzip", ["-l", temporaryVsix], { encoding: "utf8" });
    expect(listing.status).toBe(0);
    expect(listing.stdout).toContain("extension/package.json");
    expect(listing.stdout.match(/extension\/dist\/extension\.js/g)?.length).toBe(1);
    expect(listing.stdout.match(/extension\/dist\/server\.js/g)?.length).toBe(1);
    expect(listing.stdout).not.toMatch(/\.node(?:\s|$)/m);
    expect(listing.stdout).not.toContain("extension/dev-plan.md");

    for (const bundle of ["extension/dist/extension.js", "extension/dist/server.js"]) {
      const extracted = spawnSync("unzip", ["-p", temporaryVsix, bundle], {
        encoding: "utf8",
        maxBuffer: 8 * 1024 * 1024,
      });
      expect(extracted.status).toBe(0);
      expect(extracted.stdout).not.toMatch(/require\(["']@soverain\//);
    }
  });

  test("packaging never changes or deletes the tracked release artifact", () => {
    const afterBytes = readFileSync(trackedVsix);
    expect(createHash("sha256").update(afterBytes).digest("hex")).toBe(originalDigest);
    expect(afterBytes.equals(originalBytes)).toBe(true);
    const status = spawnSync("git", ["status", "--short", "--", "renown-vscode.vsix"], {
      cwd: PRODUCT,
      encoding: "utf8",
    });
    expect(status.status).toBe(0);
    expect(status.stdout).toBe("");
  });
});

// ─── [ADR-0013] the contributed manifest surface (D2, D3, D5) ────────────────

interface ContributedCommand {
  command: string;
  title: string;
}

interface ContributedLanguage {
  id: string;
  extensions: string[];
  aliases: string[];
}

interface ConfigurationProperty {
  type: string;
  default?: unknown;
  description?: string;
}

interface Manifest {
  version: string;
  contributes: {
    // Optional in the type, mandatory in the assertions: an absent block must
    // read as a clear red, not as a TypeError from a non-null assumption.
    commands?: ContributedCommand[];
    configuration?: { title: string; properties: Record<string, ConfigurationProperty> };
    languages?: ContributedLanguage[];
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
  };

  const PINNED_AI_COMMANDS: Record<string, string> = {
    "renown.ai.openPanel": "Renown AI: Open Panel",
    "renown.ai.preview": "Renown AI: Local Preview",
    "renown.ai.proposeInsertion": "Renown AI: Propose Insertion",
    "renown.ai.createMachineZone": "Renown AI: Create Machine Zone",
    "renown.ai.showSessionAudit": "Renown AI: Show Session Audit",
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
  };

  const PINNED_AI_CONFIGURATION: Record<string, { type: string; default: unknown }> = {
    "renown.ai.mode": { type: "string", default: "off" },
    "renown.ai.insertionPolicy": { type: "string", default: "machine-zones" },
    "renown.ai.vocabularyRetries": { type: "integer", default: 2 },
  };

  test("the v0.4 command surface is frozen while AI commands are exact and additive", () => {
    const manifest = readManifest();
    const contributed = manifest.contributes.commands;
    if (contributed === undefined) throw new Error("red: contributes.commands is not declared");
    expect(Array.isArray(contributed)).toBe(true);
    expect(contributed.length).toBe(21);

    const contributedIds = contributed.map((entry) => entry.command).sort();
    expect(contributedIds).toEqual([...Object.keys(PINNED_COMMANDS), ...Object.keys(PINNED_AI_COMMANDS)].sort());
    for (const entry of contributed) {
      expect(entry.title).toBe(PINNED_COMMANDS[entry.command] ?? PINNED_AI_COMMANDS[entry.command]);
    }

    // This is deliberately a subset pin: every inherited v0.4 id/title must
    // survive unchanged even as the exact additive AI table is asserted too.
    for (const [id, title] of Object.entries(PINNED_COMMANDS)) {
      expect(contributed).toContainEqual({ command: id, title });
    }

    // Bidirectional: a contributed id the extension never registers is a
    // palette entry that does nothing; a registered id that is not contributed
    // is unreachable from the palette. Both directions are pinned here.
    const registered = registeredCommandIds();
    expect(registered.length).toBe(21);
    expect([...registered].sort()).toEqual(contributedIds);

    // D5: contributes.languages is unchanged. Reach is widened by the D1
    // selector, NOT by binding more extensions to the "renown" language id —
    // adding ".md" here would retype every markdown file in every workspace
    // as renown and break markdown editing outside this extension entirely.
    expect(manifest.contributes.languages).toEqual([
      { id: "renown", extensions: [".rn"], aliases: ["Renown"] },
    ]);

    // [ADR-0014]: the increment ships as 0.3.0.
    expect(manifest.version).toBe("0.5.0");
  });

  test("the eight v0.4 settings are frozen and the three AI settings default fail-closed", () => {
    const manifest = readManifest();
    const configuration = manifest.contributes.configuration;
    if (configuration === undefined) throw new Error("red: contributes.configuration is not declared");
    // The pinned form is the single object, not the array form.
    expect(Array.isArray(configuration)).toBe(false);
    expect(configuration.title).toBe("Renown");

    const properties = configuration.properties;
    expect(Object.keys(properties).sort()).toEqual([
      ...Object.keys(PINNED_CONFIGURATION),
      ...Object.keys(PINNED_AI_CONFIGURATION),
    ].sort());

    for (const [key, pinned] of Object.entries({ ...PINNED_CONFIGURATION, ...PINNED_AI_CONFIGURATION })) {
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
