import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { goodwillDigest } from "@soverain/goodwill-core";

export interface GoodwillInterfaceRecord {
  readonly interfaceId: string;
  readonly root: string;
  readonly entrypoint: string;
  readonly scope: "in-scope" | "excluded-developer-tool" | "excluded-terminal";
  readonly disposition: "verified" | "existing-debt" | "excluded";
  readonly darkMode: boolean;
  readonly lightMode: boolean;
  readonly configurable: boolean;
  readonly persistedPreference: boolean;
  readonly influenceReceipt: boolean;
  readonly principleRevision: "def-v4";
  readonly reasons: readonly string[];
}

function publicEntrypoints(root: string): string[] {
  const results: string[] = [];
  const visit = (directory: string, depth: number): void => {
    if (depth > 4) return;
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if ([".git", ".worktrees", "node_modules", "dist", "conformance", "fleet/.local"].includes(entry.name)) continue;
      const path = join(directory, entry.name);
      if (entry.isDirectory()) visit(path, depth + 1);
      else if (entry.isFile() && entry.name === "index.html" && dirname(path).endsWith("/public")) results.push(relative(root, path));
    }
  };
  visit(root, 0);
  return results.sort();
}

function inspectWebInterface(root: string, entrypoint: string): GoodwillInterfaceRecord {
  const directory = dirname(entrypoint);
  const html = readFileSync(join(root, entrypoint), "utf8");
  const css = existsSync(join(root, directory, "styles.css")) ? readFileSync(join(root, directory, "styles.css"), "utf8") : "";
  const js = existsSync(join(root, directory, "app.js")) ? readFileSync(join(root, directory, "app.js"), "utf8") : "";
  const combined = `${html}\n${css}\n${js}`;
  const darkMode = /data-theme=["']dark["']|data-theme\s*=\s*["']dark["']|prefers-color-scheme:\s*dark|color-scheme:\s*dark/u.test(combined);
  const lightMode = /data-theme=["']light["']|data-theme\s*=\s*["']light["']|prefers-color-scheme:\s*light|color-scheme:\s*(?:dark\s+light|light\s+dark|light)/u.test(combined);
  const configurable = /theme|color mode/iu.test(html) && /addEventListener/u.test(js) && /data\.theme|dataset\.theme/u.test(js);
  const persistedPreference = /localStorage\.(?:setItem|getItem)/u.test(js);
  const influenceReceipt = entrypoint === "fleet/goodwill-inbox/index.html" && existsSync(join(root, "fleet/examples/goodwill/inbox-influence-receipt.json"));
  const reasons: string[] = [];
  if (!darkMode) reasons.push("dark mode not detected");
  if (!lightMode) reasons.push("light mode not detected");
  if (!configurable) reasons.push("user configuration control not detected");
  if (!persistedPreference) reasons.push("persisted preference not detected");
  if (!influenceReceipt) reasons.push("exact b&w-thinking influence receipt not detected");
  const appRoot = directory.endsWith("/public") ? dirname(directory) : directory;
  return Object.freeze({ interfaceId: `interface:${appRoot}`, root: appRoot, entrypoint, scope: "in-scope", disposition: reasons.length === 0 ? "verified" : "existing-debt", darkMode, lightMode, configurable, persistedPreference, influenceReceipt, principleRevision: "def-v4", reasons: Object.freeze(reasons) });
}

export function scanGoodwillInterfaces(root: string): readonly GoodwillInterfaceRecord[] {
  const records = publicEntrypoints(root).map((entrypoint) => inspectWebInterface(root, entrypoint));
  const inbox = "fleet/goodwill-inbox/index.html";
  if (existsSync(join(root, inbox))) records.push(inspectWebInterface(root, inbox));
  if (existsSync(join(root, "products/renown-vscode/package.json"))) records.push(Object.freeze({ interfaceId: "interface:products/renown-vscode", root: "products/renown-vscode", entrypoint: "products/renown-vscode/package.json", scope: "excluded-developer-tool" as const, disposition: "excluded" as const, darkMode: false, lightMode: false, configurable: false, persistedPreference: false, influenceReceipt: false, principleRevision: "def-v4" as const, reasons: Object.freeze(["VS Code extension is excluded by the principle scope"]) }));
  return Object.freeze(records.sort((left, right) => left.interfaceId.localeCompare(right.interfaceId)));
}

export function goodwillInterfaceCensusDigest(records: readonly GoodwillInterfaceRecord[]): string {
  return goodwillDigest(records);
}
