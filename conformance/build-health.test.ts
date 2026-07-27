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

test("soverain-kernel dist imports under Node and exports evaluate", () => {
  const r = sh("node", [
    "-e",
    "import('./packages/soverain-kernel/dist/index.js').then(m => { if (typeof m.evaluate !== 'function' || typeof m.encodeRuleCanonical !== 'function') process.exit(2); }).catch(() => process.exit(3));",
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

test("no .ts-extension relative imports remain in emitted package sources", () => {
  const r = sh("grep", ["-rn", "--include=*.ts", "-E", "from \"\\.{1,2}/[^\"]+\\.ts\"", "packages/renown-core/src", "packages/soverain-kernel/src", "packages/soverain-ir/src"]);
  expect(r.stdout.trim()).toBe("");
});
