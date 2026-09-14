import { existsSync, realpathSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join, resolve } from "node:path";

export const WINNOW_SETUP_COMMAND = "bun products/winnow/scripts/setup.ts";
export const WINNOW_SOURCE_ADAPTER = "fleet/.local/winnow-runtime/python/bin/python";

export interface SourceAdapterProbeResult {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

export type SourceAdapterProbeRunner = (python: string, bridge: string) => SourceAdapterProbeResult;

export interface SourceAdapterCapability {
  readonly available: boolean;
  readonly detail: string;
}

function runProbe(python: string, bridge: string): SourceAdapterProbeResult {
  const result = spawnSync(python, [bridge], {
    input: JSON.stringify({ action: "probe" }),
    encoding: "utf8",
    timeout: 10_000,
    maxBuffer: 1_048_576,
    env: { PATH: process.env.PATH, PYTHONDONTWRITEBYTECODE: "1", PYTHONNOUSERSITE: "1" },
  });
  return { status: result.status, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
}

/** {<The Winnow source-adapter prerequisite is present only when the canonical setup runtime, or an explicitly selected WINNOW_PYTHON runtime, completes a no-write bridge handshake. File presence alone cannot establish that the pinned Python modules load. ^contract ^build-prerequisite ^capability-probe>} */
export function inspectWinnowSourceAdapter(
  root: string,
  configuredPython?: string,
  runner: SourceAdapterProbeRunner = runProbe,
): SourceAdapterCapability {
  const selected = configuredPython === undefined ? join(root, WINNOW_SOURCE_ADAPTER) : resolve(configuredPython);
  if (!existsSync(selected)) {
    return {
      available: false,
      detail: configuredPython === undefined
        ? `missing ${WINNOW_SOURCE_ADAPTER}`
        : `WINNOW_PYTHON does not exist: ${configuredPython}`,
    };
  }
  const python = configuredPython === undefined ? selected : realpathSync(selected);
  const bridge = join(root, "products/winnow/legislation/bridge.py");
  if (!existsSync(bridge)) return { available: false, detail: "missing products/winnow/legislation/bridge.py" };
  const probe = runner(python, bridge);
  if (probe.status !== 0) return { available: false, detail: `probe exited ${probe.status ?? "without status"}` };
  try {
    const body = JSON.parse(probe.stdout) as { readonly ok?: unknown; readonly result?: { readonly adapter?: unknown } };
    if (body.ok === true && body.result?.adapter === "winnow-source-adapter/1") return { available: true, detail: "available" };
  } catch {
    return { available: false, detail: "probe returned invalid JSON" };
  }
  return { available: false, detail: "probe did not identify winnow-source-adapter/1" };
}

export function winnowSourceAdapterPresent(
  root: string,
  configuredPython?: string,
  runner?: SourceAdapterProbeRunner,
): boolean {
  return inspectWinnowSourceAdapter(root, configuredPython, runner).available;
}
