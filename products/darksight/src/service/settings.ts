import { randomUUID } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";

import { DarksightRequestError } from "./protocol.js";

export const DARKSIGHT_SETTING_DEFAULTS = Object.freeze({
  "renown.corpusRoot": "",
  "renown.receipts.enabled": true,
  "renown.serverPath": "",
  "renown.inlineDiagnostics.enabled": true,
  "renown.inlineDiagnostics.maxLength": 120,
});

export type DarksightSettingKey = keyof typeof DARKSIGHT_SETTING_DEFAULTS;
export interface DarksightSettings {
  readonly "renown.corpusRoot": string;
  readonly "renown.receipts.enabled": boolean;
  readonly "renown.serverPath": string;
  readonly "renown.inlineDiagnostics.enabled": boolean;
  readonly "renown.inlineDiagnostics.maxLength": number;
}
type DarksightSettingValue = string | boolean | number;

function dataDirectory(env: Readonly<Record<string, string | undefined>>): string {
  const configured = env.SOVERAIN_HOME;
  if (configured === undefined) return join(homedir(), ".darksight");
  if (!isAbsolute(configured)) throw new DarksightRequestError(-32060, "SOVERAIN_HOME must be absolute before Darksight settings can be loaded", { path: configured });
  return join(configured, "darksight");
}

function validate(key: DarksightSettingKey, value: unknown): DarksightSettingValue {
  if (key === "renown.corpusRoot" || key === "renown.serverPath") {
    if (typeof value !== "string") throw new DarksightRequestError(-32602, `${key} must be a string`, { key });
    return value;
  }
  if (key === "renown.receipts.enabled" || key === "renown.inlineDiagnostics.enabled") {
    if (typeof value !== "boolean") throw new DarksightRequestError(-32602, `${key} must be a boolean`, { key });
    return value;
  }
  if (!Number.isInteger(value) || Number(value) < 40 || Number(value) > 240) {
    throw new DarksightRequestError(-32602, "renown.inlineDiagnostics.maxLength must be an integer from 40 through 240", { key });
  }
  return Number(value);
}

function readStored(path: string): DarksightSettings {
  if (!existsSync(path)) return { ...DARKSIGHT_SETTING_DEFAULTS };
  try {
    if (lstatSync(path).isSymbolicLink()) throw new Error("settings path is a symbolic link");
    const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error("settings file is not an object");
    const stored = parsed as Record<string, unknown>;
    const value = (key: DarksightSettingKey): DarksightSettingValue => key in stored ? validate(key, stored[key]) : DARKSIGHT_SETTING_DEFAULTS[key];
    return {
      "renown.corpusRoot": value("renown.corpusRoot") as string,
      "renown.receipts.enabled": value("renown.receipts.enabled") as boolean,
      "renown.serverPath": value("renown.serverPath") as string,
      "renown.inlineDiagnostics.enabled": value("renown.inlineDiagnostics.enabled") as boolean,
      "renown.inlineDiagnostics.maxLength": value("renown.inlineDiagnostics.maxLength") as number,
    };
  } catch (error) {
    if (error instanceof DarksightRequestError) throw error;
    throw new DarksightRequestError(-32060, "Darksight settings could not be read", { path, reason: error instanceof Error ? error.message : String(error) });
  }
}

export class DarksightSettingsStore {
  readonly #directory: string;
  readonly #path: string;
  #settings: DarksightSettings;

  constructor(env: Readonly<Record<string, string | undefined>> = process.env) {
    this.#directory = dataDirectory(env);
    this.#path = join(this.#directory, "settings.json");
    this.#settings = readStored(this.#path);
  }

  all(): DarksightSettings { return structuredClone(this.#settings); }

  get(key: DarksightSettingKey): DarksightSettingValue { return this.#settings[key]; }

  update(values: Readonly<Partial<Record<DarksightSettingKey, unknown>>>): DarksightSettings {
    const next = { ...this.#settings } as Record<DarksightSettingKey, DarksightSettingValue>;
    for (const [key, value] of Object.entries(values)) {
      if (!(key in DARKSIGHT_SETTING_DEFAULTS)) throw new DarksightRequestError(-32602, "Unknown Darksight setting", { key });
      next[key as DarksightSettingKey] = validate(key as DarksightSettingKey, value);
    }
    try {
      mkdirSync(this.#directory, { recursive: true, mode: 0o700 });
      if (lstatSync(this.#directory).isSymbolicLink()) throw new Error("settings directory is a symbolic link");
      const temporary = join(this.#directory, `.settings-${String(process.pid)}-${randomUUID()}.tmp`);
      try {
        writeFileSync(temporary, `${JSON.stringify(next, null, 2)}\n`, { encoding: "utf8", flag: "wx", mode: 0o600 });
        renameSync(temporary, this.#path);
      } catch (error) {
        try { unlinkSync(temporary); } catch { /* The atomic write may have completed before cleanup. */ }
        throw error;
      }
    } catch (error) {
      throw new DarksightRequestError(-32060, "Darksight settings could not be saved", { path: this.#path, reason: error instanceof Error ? error.message : String(error) });
    }
    this.#settings = next as DarksightSettings;
    return this.all();
  }

  set(key: DarksightSettingKey, value: unknown): DarksightSettingValue {
    return this.update({ [key]: value })[key];
  }
}
