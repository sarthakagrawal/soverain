import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import type { CapabilityManifest, RuntimeFileChange } from "./app-types.ts";

interface EngineResponse<T> {
  readonly ok: boolean;
  readonly result: T | null;
  readonly error: string | null;
}

export interface EngineReceipt {
  readonly schema: "shell-vibes/engine-receipt@1";
  readonly status: "applying" | "applied" | "undone" | "recovered";
  readonly candidateDigest: string;
  readonly changes: readonly RuntimeFileChange[];
}

function defaultBinary(): string {
  const explicit = process.env.SHELL_VIBES_ENGINE;
  if (explicit !== undefined && explicit !== "") return resolve(explicit);
  const debug = resolve(import.meta.dir, "../engine/target/debug/shell-vibes-engine");
  if (existsSync(debug)) return debug;
  return resolve(import.meta.dir, "../engine/target/release/shell-vibes-engine");
}

function ensureBinary(): string {
  let binary = defaultBinary();
  if (existsSync(binary)) return binary;
  const manifest = resolve(import.meta.dir, "../engine/Cargo.toml");
  const built = Bun.spawnSync(["cargo", "build", "--offline", "--manifest-path", manifest], { cwd: resolve(import.meta.dir, ".."), stdout: "pipe", stderr: "pipe" });
  binary = defaultBinary();
  if (built.exitCode !== 0 || !existsSync(binary)) throw new Error(`Shell Vibes Rust engine is not built and offline compilation failed: ${built.stderr.toString().trim()}`);
  return binary;
}

function engineRequest<T>(request: unknown): T {
  const binary = ensureBinary();
  const result = Bun.spawnSync([binary], { stdin: Buffer.from(JSON.stringify(request)), stdout: "pipe", stderr: "pipe" });
  const output = result.stdout.toString().trim();
  let parsed: EngineResponse<T>;
  try {
    parsed = JSON.parse(output) as EngineResponse<T>;
  } catch {
    throw new Error(`Shell Vibes engine returned invalid JSON: ${result.stderr.toString().trim() || output}`);
  }
  if (result.exitCode !== 0 || !parsed.ok || parsed.result === null) throw new Error(parsed.error ?? `Shell Vibes engine failed with exit ${result.exitCode}`);
  return parsed.result;
}

function engineCapabilities(manifest: CapabilityManifest): Record<string, unknown> {
  return {
    schema: manifest.schema,
    writePaths: manifest.writePaths,
    commands: manifest.commands,
    refused: manifest.refused,
  };
}

function engineChanges(changes: readonly RuntimeFileChange[]): readonly Record<string, unknown>[] {
  return changes.map((change) => ({
    path: change.path,
    kind: change.kind,
    beforeDigest: change.beforeDigest,
    afterDigest: change.afterDigest,
    beforeText: change.beforeText,
    afterText: change.afterText,
    beforeMode: change.beforeMode,
    afterMode: change.afterMode,
  }));
}

export function engineDoctor(): Record<string, unknown> {
  return engineRequest({ command: "doctor" });
}

export function enginePreview(workspace: string, changes: readonly RuntimeFileChange[], capabilities: CapabilityManifest): Record<string, unknown> {
  return engineRequest({ command: "preview", workspace, changes: engineChanges(changes), capabilities: engineCapabilities(capabilities) });
}

export function engineApply(workspace: string, changes: readonly RuntimeFileChange[], capabilities: CapabilityManifest, candidateDigest: string, journal: string): EngineReceipt {
  return engineRequest({
    command: "apply",
    workspace,
    changes: engineChanges(changes),
    capabilities: engineCapabilities(capabilities),
    candidate_digest: candidateDigest,
    approved_digest: candidateDigest,
    journal,
  });
}

export function engineUndo(workspace: string, receipt: EngineReceipt): EngineReceipt {
  return engineRequest({ command: "undo", workspace, receipt });
}

export function engineRecover(workspace: string, journal: string): Record<string, unknown> {
  if (!existsSync(journal)) return { schema: "shell-vibes/recovery@1", status: "not-required" };
  return engineRequest({ command: "recover", workspace, journal });
}

export function readEngineJournal(path: string): EngineReceipt {
  return JSON.parse(readFileSync(path, "utf8")) as EngineReceipt;
}

export function engineBinaryPath(): string {
  return ensureBinary();
}
