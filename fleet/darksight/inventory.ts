import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";

import type { DarksightInventory, InventoryIssue } from "./model.ts";

interface ExtensionManifest {
  readonly version?: string;
  readonly activationEvents?: readonly string[];
  readonly contributes?: {
    readonly commands?: readonly { readonly command?: string }[];
    readonly keybindings?: readonly { readonly command?: string }[];
    readonly configuration?: { readonly properties?: Readonly<Record<string, unknown>> };
    readonly customEditors?: readonly { readonly viewType?: string }[];
    readonly views?: Readonly<Record<string, readonly { readonly id?: string }[]>>;
  };
}

interface CapabilityCatalog {
  readonly capabilities?: readonly {
    readonly id?: string;
    readonly kind?: string;
    readonly backend?: string;
    readonly adapter?: string;
  }[];
}

interface NativeAdapterRegistry {
  readonly schemaVersion?: unknown;
  readonly adapters?: readonly {
    readonly capabilityId?: unknown;
    readonly module?: unknown;
    readonly export?: unknown;
    readonly story?: unknown;
  }[];
}

interface OwnershipFile {
  readonly schemaVersion: 1;
  readonly "host-adapter": readonly string[];
  readonly "extension-semantics": readonly string[];
  readonly "service-entrypoint": readonly string[];
}

function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (typeof value === "object" && value !== null) {
    return `{${Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => `${JSON.stringify(key)}:${stable(item)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

function digest(source: string): string {
  return createHash("sha256").update(source).digest("hex");
}

function sorted(values: Iterable<string>): readonly string[] {
  return [...new Set(values)].sort();
}

function sourceFiles(root: string): readonly string[] {
  return readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".ts"))
    .map((entry) => entry.name)
    .sort();
}

function commandRegistrations(sourceRoot: string, files: readonly string[]): readonly string[] {
  const ids: string[] = [];
  for (const file of files) {
    const source = readFileSync(join(sourceRoot, file), "utf8");
    const constants = new Map<string, string>();
    for (const match of source.matchAll(/(?:export\s+)?const\s+([A-Za-z_$][\w$]*)\s*=\s*["']([^"']+)["']/g)) {
      if (match[1] !== undefined && match[2] !== undefined) constants.set(match[1], match[2]);
    }
    const pattern = /(?:vscode|api)\.commands\.(?:registerCommand|registerTextEditorCommand)\(\s*(?:["']([^"']+)["']|([A-Za-z_$][\w$]*))/g;
    for (const match of source.matchAll(pattern)) {
      const id = match[1] ?? (match[2] === undefined ? undefined : constants.get(match[2]));
      if (id !== undefined) ids.push(id);
    }
  }
  return sorted(ids);
}

function sourceDigest(sourceRoot: string, files: readonly string[], manifestSource: string): string {
  const hash = createHash("sha256");
  hash.update("package.json\0").update(manifestSource).update("\0");
  for (const file of files) hash.update(file).update("\0").update(readFileSync(join(sourceRoot, file))).update("\0");
  return hash.digest("hex");
}

function inside(root: string, path: string): boolean {
  const rel = relative(root, path);
  return rel !== "" && !rel.startsWith("../") && !isAbsolute(rel);
}

function adapterIssues(root: string, catalog: CapabilityCatalog, registrySource: string): InventoryIssue[] {
  const issues: InventoryIssue[] = [];
  let registry: NativeAdapterRegistry;
  try { registry = JSON.parse(registrySource) as NativeAdapterRegistry; }
  catch {
    return [{ id: "native-adapter-registry", kind: "native-adapter-invalid", severity: "release-blocking", message: "Darksight native-adapter registry is invalid JSON", evidence: [] }];
  }
  if (registry.schemaVersion !== 1 || !Array.isArray(registry.adapters)) {
    return [{ id: "native-adapter-registry", kind: "native-adapter-invalid", severity: "release-blocking", message: "Darksight native-adapter registry has an unsupported schema", evidence: [] }];
  }
  const native = sorted((catalog.capabilities ?? []).filter((item) => item.adapter === "native" && item.id !== undefined).map((item) => item.id as string));
  const rawRegistered = registry.adapters.flatMap((item) => typeof item.capabilityId === "string" ? [item.capabilityId] : []);
  const registered = sorted(rawRegistered);
  const mismatch = mismatchIssue("native-adapter-bijection", "native-adapter-invalid", "catalog native claims", native, "executable adapter registry", registered);
  if (mismatch !== null) issues.push(mismatch);
  const duplicateIds = sorted(rawRegistered.filter((id, index) => rawRegistered.indexOf(id) !== index));
  if (duplicateIds.length > 0) issues.push({
    id: "native-adapter-duplicates",
    kind: "native-adapter-invalid",
    severity: "release-blocking",
    message: "Native adapter capability IDs must be unique",
    evidence: duplicateIds,
  });
  for (const entry of registry.adapters) {
    if (typeof entry.capabilityId !== "string" || typeof entry.module !== "string" || typeof entry.export !== "string" || typeof entry.story !== "string") {
      issues.push({ id: `native-adapter-shape:${String(entry.capabilityId ?? "unknown")}`, kind: "native-adapter-invalid", severity: "release-blocking", message: "Native adapter entries require capabilityId, module, export, and story", evidence: [] });
      continue;
    }
    const modulePath = resolve(root, entry.module);
    const storyPath = resolve(root, entry.story);
    const evidence: string[] = [];
    if (!inside(root, modulePath) || !existsSync(modulePath)) evidence.push(`missing or escaping module: ${entry.module}`);
    if (!inside(root, storyPath) || !existsSync(storyPath)) evidence.push(`missing or escaping story: ${entry.story}`);
    if (evidence.length === 0) {
      const moduleSource = readFileSync(modulePath, "utf8");
      const storySource = readFileSync(storyPath, "utf8");
      const escaped = entry.export.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      if (!new RegExp(`export\\s+(?:async\\s+)?function\\s+${escaped}\\b|export\\s+(?:const|let|var)\\s+${escaped}\\b`).test(moduleSource)) evidence.push(`missing export ${entry.export} in ${entry.module}`);
      if (/\b(?:test|describe)\.skip\b/.test(storySource)) evidence.push(`parity story is skipped: ${entry.story}`);
    }
    if (evidence.length > 0) issues.push({
      id: `native-adapter:${entry.capabilityId}`,
      kind: "native-adapter-invalid",
      severity: "release-blocking",
      message: `${entry.capabilityId} does not have executable native-presentation evidence`,
      capabilityId: entry.capabilityId,
      evidence,
    });
  }
  return issues;
}

function mismatchIssue(id: string, kind: InventoryIssue["kind"], leftName: string, left: readonly string[], rightName: string, right: readonly string[]): InventoryIssue | null {
  const missing = left.filter((item) => !right.includes(item));
  const extra = right.filter((item) => !left.includes(item));
  if (missing.length === 0 && extra.length === 0) return null;
  return {
    id,
    kind,
    severity: "release-blocking",
    message: `${leftName} and ${rightName} are not a bijection`,
    evidence: [`missing from ${rightName}: ${missing.join(", ") || "none"}`, `extra in ${rightName}: ${extra.join(", ") || "none"}`],
  };
}

export function inventoryDarksight(authorityRoot: string, now = new Date().toISOString()): DarksightInventory {
  const root = resolve(authorityRoot);
  const manifestPath = join(root, "products/renown-vscode/package.json");
  const sourceRoot = join(root, "products/renown-vscode/src");
  const catalogPath = join(root, "products/darksight/src/capabilities.json");
  const adapterPath = join(root, "products/darksight/src/adapters/native-adapters.json");
  const ownershipPath = join(root, "fleet/darksight/source-ownership.json");
  const manifestSource = readFileSync(manifestPath, "utf8");
  const catalogSource = readFileSync(catalogPath, "utf8");
  const adapterSource = existsSync(adapterPath) ? readFileSync(adapterPath, "utf8") : "{}";
  const manifest = JSON.parse(manifestSource) as ExtensionManifest;
  const catalog = JSON.parse(catalogSource) as CapabilityCatalog;
  const ownership = JSON.parse(readFileSync(ownershipPath, "utf8")) as OwnershipFile;
  const files = sourceFiles(sourceRoot);

  const manifestCommands = sorted([
    ...(manifest.contributes?.commands ?? []).flatMap((item) => item.command === undefined ? [] : [item.command]),
    ...(manifest.contributes?.keybindings ?? []).flatMap((item) => item.command === undefined ? [] : [item.command]),
  ]);
  const registeredCommands = commandRegistrations(sourceRoot, files);
  const catalogCommands = sorted((catalog.capabilities ?? []).filter((item) => item.kind === "command" && item.id !== undefined).map((item) => item.id as string));
  const manifestSettings = sorted(Object.keys(manifest.contributes?.configuration?.properties ?? {}));
  const catalogSettings = sorted((catalog.capabilities ?? []).filter((item) => item.kind === "setting" && item.id !== undefined).map((item) => item.id as string));
  const issues: InventoryIssue[] = [];
  for (const issue of [
    mismatchIssue("commands-manifest-registration", "registration-drift", "manifest commands", manifestCommands, "registered commands", registeredCommands),
    mismatchIssue("commands-manifest-catalog", "manifest-drift", "manifest commands", manifestCommands, "Darksight catalog commands", catalogCommands),
    mismatchIssue("settings-manifest-catalog", "manifest-drift", "manifest settings", manifestSettings, "Darksight catalog settings", catalogSettings),
  ]) if (issue !== null) issues.push(issue);
  issues.push(...adapterIssues(root, catalog, adapterSource));

  const classifiedSources: Record<string, "host-adapter" | "extension-semantics" | "service-entrypoint"> = {};
  for (const kind of ["host-adapter", "extension-semantics", "service-entrypoint"] as const) {
    for (const file of ownership[kind]) classifiedSources[file] = kind;
  }
  const unknown = files.filter((file) => classifiedSources[file] === undefined);
  const stale = Object.keys(classifiedSources).filter((file) => !files.includes(file));
  if (unknown.length > 0 || stale.length > 0) {
    issues.push({
      id: "source-ownership",
      kind: "unclassified-source",
      severity: "release-blocking",
      message: "Every Renown extension source must have an explicit host/semantic ownership classification",
      evidence: [`unclassified: ${unknown.join(", ") || "none"}`, `stale classifications: ${stale.join(", ") || "none"}`],
    });
  }

  for (const capability of catalog.capabilities ?? []) {
    if (capability.id === undefined) continue;
    if (capability.backend === "protected-boundary") {
      issues.push({
        id: `shared-semantics:${capability.id}`,
        kind: "shared-semantics-missing",
        severity: "release-blocking",
        message: `${capability.id} still depends on semantics owned by the VS Code product`,
        capabilityId: capability.id,
        evidence: ["backend=protected-boundary", "requires human-ratified @soverain/renown-workbench export"],
      });
    } else if (capability.adapter === "generic") {
      issues.push({
        id: `presentation:${capability.id}`,
        kind: "presentation-missing",
        severity: "repairable",
        message: `${capability.id} has shared semantics but no Darksight-native presentation`,
        capabilityId: capability.id,
        evidence: ["adapter=generic"],
      });
    }
  }

  const views = sorted(Object.values(manifest.contributes?.views ?? {}).flatMap((items) => items.flatMap((item) => item.id === undefined ? [] : [item.id])));
  return {
    schemaVersion: 1,
    generatedAt: now,
    renownVersion: manifest.version ?? "unknown",
    renownSourceDigest: sourceDigest(sourceRoot, files, manifestSource),
    catalogDigest: digest(stable(JSON.parse(catalogSource))),
    adapterDigest: digest(stable(JSON.parse(adapterSource))),
    commands: { manifest: manifestCommands, registered: registeredCommands, catalog: catalogCommands },
    settings: { manifest: manifestSettings, catalog: catalogSettings },
    activationEvents: sorted(manifest.activationEvents ?? []),
    customEditors: sorted((manifest.contributes?.customEditors ?? []).flatMap((item) => item.viewType === undefined ? [] : [item.viewType])),
    views,
    classifiedSources,
    issues,
  };
}

export function inventorySummary(inventory: DarksightInventory): string {
  const blocking = inventory.issues.filter((item) => item.severity === "release-blocking").length;
  const repairable = inventory.issues.filter((item) => item.severity === "repairable").length;
  return [
    `Renown ${inventory.renownVersion}: ${String(inventory.commands.manifest.length)} commands, ${String(inventory.settings.manifest.length)} settings.`,
    `${String(Object.keys(inventory.classifiedSources).length)} source files classified.`,
    `${String(blocking)} release-blocking issue(s); ${String(repairable)} repairable presentation debt(s).`,
  ].join(" ");
}
