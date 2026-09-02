import { test, expect } from "bun:test";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));

function sh(cmd: string, args: string[], timeout = 240_000) {
  return spawnSync(cmd, args, { encoding: "utf8", cwd: repoRoot, timeout });
}

test("tsc -b typechecks the project references cleanly", () => {
  const r = sh("bunx", ["tsc", "-b", "--force"]);
  const out = (r.stdout ?? "") + (r.stderr ?? "");
  expect(out).not.toMatch(/error TS\d+/);
  expect(r.status).toBe(0);
}, 300_000);

test("renown-vscode product typechecks standalone in bundler mode", () => {
  const r = sh("bunx", ["tsc", "-p", "products/renown-vscode"]);
  const out = (r.stdout ?? "") + (r.stderr ?? "");
  expect(out).not.toMatch(/error TS\d+/);
  expect(r.status).toBe(0);
}, 300_000);

test("soverain-kernel dist imports under Node and exports evaluate", () => {
  const r = sh("node", [
    "-e",
    "import('./packages/soverain-kernel/dist/index.js').then(m => { if (typeof m.evaluate !== 'function' || typeof m.encodeRuleCanonical !== 'function') process.exit(2); }).catch(() => process.exit(3));",
  ], 30_000);
  expect(r.status).toBe(0);
});

test("goodwill-core dist imports under Node and exports deterministic evaluation", () => {
  const r = sh("node", [
    "-e",
    "import('./packages/goodwill-core/dist/index.js').then(m => { if (typeof m.evaluateGoodwill !== 'function' || typeof m.createGoodwillEvaluator !== 'function' || typeof m.goodwillDigest !== 'function') process.exit(2); }).catch(() => process.exit(3));",
  ], 30_000);
  expect(r.status).toBe(0);
});

test("soverain-ir dist imports under Node and exports encodeCanonical", () => {
  const r = sh("node", [
    "-e",
    "import('./packages/soverain-ir/dist/index.js').then(m => { if (typeof m.encodeCanonical !== 'function' || typeof m.decodeDefinition !== 'function') process.exit(2); }).catch(() => process.exit(3));",
  ], 30_000);
  expect(r.status).toBe(0);
});

test("renown-core dist imports under Node and exports parseDocument", () => {
  const r = sh("node", [
    "-e",
    "import('./packages/renown-core/dist/index.js').then(m => { if (typeof m.parseDocument !== 'function' || typeof m.stripDocument !== 'function') process.exit(2); }).catch(() => process.exit(3));",
  ], 30_000);
  expect(r.status).toBe(0);
});

test("renown-algebra dist imports under Node and exports parseInfix", () => {
  const r = sh("node", [
    "-e",
    "import('./packages/renown-algebra/dist/index.js').then(m => { if (typeof m.parseInfix !== 'function' || typeof m.evaluate !== 'function') process.exit(2); }).catch(() => process.exit(3));",
  ], 30_000);
  expect(r.status).toBe(0);
});

test("renown-identity dist imports under Node and exports readCard", () => {
  const r = sh("node", [
    "-e",
    "import('./packages/renown-identity/dist/index.js').then(m => { if (typeof m.readCard !== 'function' || typeof m.computeLock !== 'function') process.exit(2); }).catch(() => process.exit(3));",
  ], 30_000);
  expect(r.status).toBe(0);
});

test("renown-calibrate dist imports under Node and exports calibrate", () => {
  const r = sh("node", [
    "-e",
    "import('./packages/renown-calibrate/dist/index.js').then(m => { if (typeof m.calibrate !== 'function' || typeof m.pool !== 'function') process.exit(2); }).catch(() => process.exit(3));",
  ], 30_000);
  expect(r.status).toBe(0);
});

test("renown-embed dist imports under Node and exports charNgramVector", () => {
  const r = sh("node", [
    "-e",
    "import('./packages/renown-embed/dist/index.js').then(m => { if (typeof m.charNgramVector !== 'function' || typeof m.cosine !== 'function') process.exit(2); }).catch(() => process.exit(3));",
  ], 30_000);
  expect(r.status).toBe(0);
});

test("renown-lsp dist imports under Node and exports parseReceiptLine", () => {
  const r = sh("node", [
    "-e",
    "import('./packages/renown-lsp/dist/index.js').then(m => { if (typeof m.parseReceiptLine !== 'function' || typeof m.byteOffsetToPosition !== 'function') process.exit(2); }).catch(() => process.exit(3));",
  ], 30_000);
  expect(r.status).toBe(0);
});

test("renown-mcp dist imports under Node and exports handleMessage", () => {
  const r = sh("node", [
    "-e",
    "import('./packages/renown-mcp/dist/index.js').then(m => { if (typeof m.handleMessage !== 'function' || typeof m.createMcpServer !== 'function') process.exit(2); }).catch(() => process.exit(3));",
  ], 30_000);
  expect(r.status).toBe(0);
});

test("no .ts-extension relative imports remain in emitted package sources", () => {
  const r = sh("grep", ["-rn", "--include=*.ts", "-E", "from \"\\.{1,2}/[^\"]+\\.ts\"", "packages/goodwill-core/src", "packages/renown-core/src", "packages/soverain-kernel/src", "packages/soverain-ir/src", "packages/renown-algebra/src", "packages/renown-identity/src", "packages/renown-calibrate/src", "packages/renown-embed/src", "packages/renown-lsp/src", "packages/renown-mcp/src"]);
  expect(r.stdout.trim()).toBe("");
});
