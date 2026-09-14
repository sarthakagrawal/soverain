import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const repository = resolve(import.meta.dir, "../../../..");
const inventoryPath = resolve(process.argv[2] ?? resolve(import.meta.dir, "recovery-inventory.json"));
const retainedManifestRelative = ".soverain-dev/clean-main-completion/inventory/retained-ignored-files.jsonl";
const retainedManifestPath = resolve(repository, retainedManifestRelative);
const inventory = JSON.parse(readFileSync(inventoryPath, "utf8"));
const lines: string[] = [];
let lineNumber = 1;

function digest(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

for (const worktree of inventory.worktrees) {
  for (const status of worktree.statuses) {
    const retained = status.retainedInventory;
    if (!retained || !Array.isArray(retained.entries)) continue;
    const entries = retained.entries;
    const manifestId = digest(`${worktree.path}\0${status.path}`).slice(0, 24);
    const start = lineNumber;
    for (const entry of entries) {
      lines.push(JSON.stringify({ manifestId, worktree: worktree.path, ignoredRoot: status.path, ...entry }));
      lineNumber += 1;
    }
    status.retainedInventory = {
      state: retained.state,
      entryCount: entries.length,
      manifestId,
      manifestStartLine: entries.length > 0 ? start : 0,
      manifestEndLine: entries.length > 0 ? lineNumber - 1 : 0,
      entriesSha256: digest(`${entries.map((entry: unknown) => JSON.stringify(entry)).join("\n")}\n`),
      privateManifest: retainedManifestRelative,
      errors: retained.errors,
      limit: retained.limit,
      limitReached: retained.limitReached,
      regularBytesHashed: retained.regularBytesHashed,
    };
  }
}

const bytes = `${lines.join("\n")}${lines.length > 0 ? "\n" : ""}`;
inventory.retainedIgnoredManifest = {
  path: retainedManifestRelative,
  sha256: digest(bytes),
  rows: lines.length,
  format: "json-lines",
};
mkdirSync(dirname(retainedManifestPath), { recursive: true });
writeFileSync(retainedManifestPath, bytes, { mode: 0o600 });
writeFileSync(inventoryPath, `${JSON.stringify(inventory, null, 2)}\n`);
process.stdout.write(`${JSON.stringify({ inventoryPath, retainedManifestPath, rows: lines.length, sha256: inventory.retainedIgnoredManifest.sha256 })}\n`);
