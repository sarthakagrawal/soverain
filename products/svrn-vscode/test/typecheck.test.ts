import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

test("svrn product typechecks from the root script contract", () => {
  const root = resolve(import.meta.dir, "../../..");
  const out = spawnSync(process.execPath, ["x", "tsc", "-p", "products/svrn-vscode", "--pretty", "false"], { cwd: root, encoding: "utf8" });
  expect(out.status, `${out.stdout}\n${out.stderr}`).toBe(0);
});
