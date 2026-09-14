/**
 * {<The one place C3 touches the world: a `ProbeRunner` that actually runs a
 * command. Kept in its own module so the channel's arithmetic stays pure and
 * testable without a shell, and so a caller running versions inside containers,
 * inside a `hark` scope or on another machine substitutes its own runner without
 * touching the measure. ^module ^io-seam ^one-place>}
 *
 * {<The environment is passed explicitly and minimally rather than inherited.
 * This repository's standing rule is that a suite which shells out must never
 * address the development repository by accident — `test-preload.ts` wraps the
 * spawn seam precisely because git exports `GIT_DIR` to its hooks and those
 * outrank `cwd` — and a differential runner that inherits an ambient environment
 * would make two versions' outcomes depend on who ran them, which is exactly the
 * confound this channel exists to avoid. ^explicit-env ^hermetic ^origin(test-preload)>}
 */
import { spawnSync } from "node:child_process";
import type { ProbeRun, ProbeRunner } from "./behavioural.js";

export interface SpawnRunnerOptions {
  readonly cwd?: string;
  readonly timeoutMs?: number;
  /** {<Passed to the child verbatim. Defaults to a minimal PATH and nothing else. ^option>} */
  readonly env?: Readonly<Record<string, string>>;
  readonly maxOutputBytes?: number;
}

const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_MAX_OUTPUT = 1 << 20;

/** {<A runner that spawns each probe once, synchronously, with an explicit environment and a timeout. ^function>} */
export function spawnProbeRunner(options: SpawnRunnerOptions = {}): ProbeRunner {
  const env = options.env ?? { PATH: "/usr/bin:/bin:/usr/sbin:/sbin" };
  const timeout = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxBuffer = options.maxOutputBytes ?? DEFAULT_MAX_OUTPUT;
  return {
    run(argv: readonly string[]): ProbeRun {
      const [command, ...args] = argv;
      if (command === undefined) return { status: null, stdout: "", stderr: "", error: "empty argv" };
      const result = spawnSync(command, args, {
        encoding: "utf8",
        env: { ...env },
        timeout,
        maxBuffer,
        ...(options.cwd === undefined ? {} : { cwd: options.cwd }),
      });
      if (result.error !== undefined) {
        return { status: null, stdout: result.stdout ?? "", stderr: result.stderr ?? "", error: result.error.message };
      }
      if (result.signal !== null && result.signal !== undefined) {
        return {
          status: null,
          stdout: result.stdout ?? "",
          stderr: result.stderr ?? "",
          error: `killed by ${result.signal}`,
        };
      }
      return { status: result.status, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
    },
  };
}
