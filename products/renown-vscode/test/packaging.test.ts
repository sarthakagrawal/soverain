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
 * Task 4, subtask 2 of 2: 4 tests (13 for the task).
 */
import { describe, test, expect } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, statSync } from "node:fs";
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
  test("the pinned package script exits 0 and produces renown-vscode.vsix", () => {
    const out = run(["run", "package"], 300_000);
    expect(out.status).toBe(0);
    expect(existsSync(join(PRODUCT, "renown-vscode.vsix"))).toBe(true);
  }, 310_000);

  test("the vsix listing meets the frozen floor: manifest + both bundles under extension/", () => {
    const vsix = join(PRODUCT, "renown-vscode.vsix");
    if (!existsSync(vsix)) throw new Error("red: the package script has not produced renown-vscode.vsix");
    try {
      const listing = spawnSync("unzip", ["-l", vsix], { encoding: "utf8" });
      expect(listing.status).toBe(0);
      expect(listing.stdout).toContain("extension/package.json");
      expect(listing.stdout).toContain("extension/dist/extension.js");
      expect(listing.stdout).toContain("extension/dist/server.js");
    } finally {
      rmSync(vsix, { force: true });
    }
  });
});
