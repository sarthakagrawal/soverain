import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";

import { loadProtectedManifest } from "../src/protected.ts";
import { stableJson } from "../src/util.ts";
import { inventoryDarksight } from "./inventory.ts";
import type { ParityReceipt } from "./model.ts";

interface CommandEvidence {
  readonly command: readonly [string, ...string[]];
  readonly ok: boolean;
  readonly output: string;
}

function run(root: string, command: readonly [string, ...string[]], env?: Readonly<Record<string, string>>): CommandEvidence {
  const [program, ...args] = command;
  const result = spawnSync(program, args, { cwd: root, encoding: "utf8", timeout: 30 * 60_000, env: env === undefined ? process.env : { ...process.env, ...env } });
  return { command, ok: result.status === 0, output: `${result.stdout}\n${result.stderr}`.trim().slice(-4000) };
}

function fileDigest(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

export function verifyDarksight(root: string, options: { readonly artifact?: string; readonly now?: string; readonly full?: boolean } = {}): { readonly ok: boolean; readonly errors: readonly string[]; readonly evidence: readonly CommandEvidence[]; readonly receipt: ParityReceipt | null; readonly receiptPath: string | null } {
  const now = options.now ?? new Date().toISOString();
  const inventory = inventoryDarksight(root, now);
  const browserEvidenceDirectory = join(root, "fleet/.local/darksight-browser-evidence", inventory.renownSourceDigest.slice(0, 16));
  const errors = inventory.issues.map((issue) => `${issue.id}: ${issue.message}`);
  const manifest = loadProtectedManifest(root);
  if (!manifest.humanRatified) errors.push("Protected-surface manifest has not been personally ratified by the human owner.");
  const clean = run(root, ["git", "status", "--porcelain=v1"]);
  if (!clean.ok || clean.output.trim().length > 0) errors.push("Darksight certification requires a clean authoritative checkout.");

  const commands: (readonly [string, ...string[]])[] = [
    ["bun", "test", "products/renown-vscode/test", "packages/renown-lsp/test"],
    ["bun", "test", "products/darksight/test", "fleet/test/darksight.test.ts"],
    ["bun", "test", "products/darksight/test/web-workspace.test.ts"],
    ["bun", "test", "products/darksight/test/browser-story.test.ts"],
    ["bunx", "tsc", "-p", "products/darksight/tsconfig.json", "--pretty", "false"],
    ["bunx", "tsc", "-p", "fleet/tsconfig.json", "--pretty", "false"],
  ];
  if (options.full) {
    commands.push(
      ["bun", "products/darksight/scripts/build-service.ts", "--target", "bun-darwin-arm64", "--target-triple", "aarch64-apple-darwin"],
      ["bun", "products/darksight/scripts/build-service.ts", "--target", "bun-darwin-x64", "--target-triple", "x86_64-apple-darwin"],
      ["cargo", "check", "--manifest-path", "products/darksight/src-tauri/Cargo.toml"],
    );
  } else {
    errors.push("Certification requires --full to build both service architectures and check the desktop shell.");
  }
  const evidence = commands.map((command) => run(
    root,
    command,
    command.includes("products/darksight/test/browser-story.test.ts")
      ? { DARKSIGHT_BROWSER_EVIDENCE_DIR: browserEvidenceDirectory }
      : undefined,
  ));
  for (const item of evidence) if (!item.ok) errors.push(`Command failed: ${item.command.join(" ")}`);
  const artifact = options.artifact === undefined ? null : resolve(root, options.artifact);
  if (artifact === null || !existsSync(artifact)) errors.push("Certification requires --artifact naming the packaged Darksight application artifact.");
  if (errors.length > 0 || artifact === null) return { ok: false, errors, evidence, receipt: null, receiptPath: null };

  const catalog = JSON.parse(readFileSync(join(root, "products/darksight/src/capabilities.json"), "utf8")) as { readonly capabilities: readonly { readonly id: string }[] };
  const adapters = JSON.parse(readFileSync(join(root, "products/darksight/src/adapters/native-adapters.json"), "utf8")) as { readonly adapters: readonly { readonly story: string }[] };
  const uiStories = [...new Set(adapters.adapters.map((item) => item.story))].sort();
  const uiScreenshots = ["corpus.png", "document.png", "authoring.png", "definition.png", "language.png", "rnd-reconcile.png", "rnd.png", "rnd-tools.png", "audit.png", "compose-create.png", "compose-adopt.png", "compose-convert.png", "migrate.png", "settings.png", "theme.png"].map((name) => {
    const path = join(browserEvidenceDirectory, name);
    if (!existsSync(path)) throw new Error(`Parity-critical browser evidence is missing: ${name}`);
    return { name, sha256: fileDigest(path) };
  });
  const receipt: ParityReceipt = {
    schemaVersion: 1,
    status: "current",
    renownVersion: inventory.renownVersion,
    renownSourceDigest: inventory.renownSourceDigest,
    catalogDigest: inventory.catalogDigest,
    adapterDigest: inventory.adapterDigest,
    protocolVersion: 2,
    darksightArtifactDigest: fileDigest(artifact),
    verifiedCapabilities: catalog.capabilities.map((item) => item.id).sort(),
    commands: evidence.map((item) => item.command),
    observedAt: now,
    evidence: [`artifact:${basename(artifact)}`, `sha256:${fileDigest(artifact)}`, `adapter-registry:${inventory.adapterDigest}`, "protocol:2"],
    uiStories,
    uiScreenshots,
  };
  const directory = join(root, "fleet/.local/darksight-receipts");
  mkdirSync(directory, { recursive: true });
  const receiptPath = join(directory, `${inventory.renownSourceDigest.slice(0, 16)}.json`);
  writeFileSync(receiptPath, stableJson(receipt), { encoding: "utf8", mode: 0o600 });
  return { ok: true, errors: [], evidence, receipt, receiptPath };
}
