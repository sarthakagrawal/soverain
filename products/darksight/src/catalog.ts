import { readFileSync } from "node:fs";
import embeddedCatalog from "./capabilities.json" with { type: "json" };

export type DarksightCapabilityKind = "command" | "setting" | "language" | "surface";
export type DarksightBackend = "shared" | "protected-boundary";
export type DarksightAdapter = "native" | "generic";

export interface DarksightCapability {
  readonly id: string;
  readonly kind: DarksightCapabilityKind;
  readonly title: string;
  readonly operation: string;
  readonly presentation: string;
  readonly backend: DarksightBackend;
  readonly adapter: DarksightAdapter;
}

export interface DarksightCatalog {
  readonly schemaVersion: 1;
  readonly baseline: {
    readonly product: "renown-vscode";
    readonly version: string;
    readonly commandCount: number;
    readonly settingCount: number;
  };
  readonly capabilities: readonly DarksightCapability[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseCapability(value: unknown): DarksightCapability {
  if (!isRecord(value)) throw new Error("Darksight capability entries must be objects");
  const strings = ["id", "kind", "title", "operation", "presentation", "backend", "adapter"] as const;
  for (const key of strings) if (typeof value[key] !== "string" || value[key].length === 0) throw new Error(`Darksight capability ${key} must be a non-empty string`);
  if (!["command", "setting", "language", "surface"].includes(value.kind as string)) throw new Error(`Unsupported capability kind: ${String(value.kind)}`);
  if (!["shared", "protected-boundary"].includes(value.backend as string)) throw new Error(`Unsupported capability backend: ${String(value.backend)}`);
  if (!["native", "generic"].includes(value.adapter as string)) throw new Error(`Unsupported capability adapter: ${String(value.adapter)}`);
  return value as unknown as DarksightCapability;
}

export function loadDarksightCatalog(path?: string): DarksightCatalog {
  const value: unknown = path === undefined ? embeddedCatalog : JSON.parse(readFileSync(path, "utf8"));
  if (!isRecord(value) || value.schemaVersion !== 1 || !isRecord(value.baseline) || !Array.isArray(value.capabilities)) {
    throw new Error("Darksight capability catalog is not schema version 1");
  }
  const capabilities = value.capabilities.map(parseCapability);
  const ids = new Set<string>();
  for (const capability of capabilities) {
    if (ids.has(capability.id)) throw new Error(`Duplicate Darksight capability: ${capability.id}`);
    ids.add(capability.id);
  }
  if (typeof value.baseline.version !== "string" || typeof value.baseline.commandCount !== "number" || typeof value.baseline.settingCount !== "number") {
    throw new Error("Darksight baseline metadata is incomplete");
  }
  return { schemaVersion: 1, baseline: value.baseline as unknown as DarksightCatalog["baseline"], capabilities };
}
