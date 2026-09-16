import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

// {<Exercise the actual shell validator against tar member names, including the trailing slash emitted for directories. ^contract>}
const source = readFileSync(new URL("../linux/podman/verify-project.sh", import.meta.url), "utf8");
const start = source.indexOf("    while IFS= read -r entry; do");
const terminator = "    done < /workspace/dependency-paths";
const end = source.indexOf(terminator, start);
if (start < 0 || end < start) throw new Error("Dependency archive validator is missing.");
const program = source.slice(start, end + terminator.length).replace("/workspace/dependency-paths", '"$1"');
const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });

function validate(entries: readonly string[]) {
  const root = mkdtempSync(join(tmpdir(), "fleet-archive-paths-"));
  roots.push(root);
  const input = join(root, "members");
  writeFileSync(input, entries.join("\n") + "\n");
  return spawnSync("/bin/sh", ["-ceu", program, "archive-paths", input], { encoding: "utf8" });
}

test("dependency tar directory entries and nested workspaces are accepted", () => {
  const result = validate(["./node_modules/", "./node_modules/arktype/", "./node_modules/arktype/package.json", "./app/node_modules/", "./app/node_modules/react/package.json"]);
  expect(result.stderr).toBe("");
  expect(result.status).toBe(0);
});

test.each([
  "./node_modules/../../outside",
  "./node_modules//package.json",
  "./node_modules//",
  "/app/node_modules/package.json",
  "./src/index.ts",
  "./node_modules/@soverain/renown-core/package.json",
  "./node_modules/.bun/@soverain+renown-core@1.0.0/",
])("unsafe or materialized authority tar member is rejected: %s", (entry) => {
  expect(validate([entry]).status).toBe(74);
});
