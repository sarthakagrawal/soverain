/**
 * {<The seam every subprocess in this package goes through, and the interlock
 * that makes a real one impossible in a test by default. Three kinds, after
 * sprint-core's injected `Spawner`: supervised, recorded, mock.
 * ^module ^launcher ^reuse(sprint-core-spawner)>}
 *
 * {<A supervised launch is `superviseAgent` from `@soverain/harkness-run` and
 * nothing else, so every agent run in this product is one audited `proc.exec`
 * preflight under a grounded scope with the frozen eight-name environment
 * allowlist. ^supervised ^audited>}
 *
 * {<The honesty clause that module states is restated here rather than quietly
 * dropped: nothing in that path CONTAINS a child once it runs. The preflight
 * decides whether the process starts and what environment it starts with; its
 * filesystem behaviour afterwards is not mediated in advisory mode.
 * ^honest-limit ^no-overclaiming ^source(harkness-run-spawn-ts)>}
 *
 * {<A denial is an outcome, not an exception. `sprint-core`'s `SpawnResult` has
 * no representation for "the preflight said no", which is why this seam is a
 * near-copy rather than a direct reuse of that interface. ^denied-is-an-outcome>}
 */
import { createHash } from "node:crypto";
import { basename, resolve } from "node:path";

import type { Broker, GroundedScope } from "@soverain/harkness-core";
import { superviseAgent } from "@soverain/harkness-run";

/** {<A real subprocess requires this exact opt-in. Absent, the seam is recorded. ^interlock>} */
export const LIVE_INTERLOCK_ENV = "HARKNESS_PROVIDERS_LIVE";
export const LIVE_INTERLOCK_VALUE = "1";

export function liveAllowed(env: Readonly<Record<string, string | undefined>>): boolean {
  return env[LIVE_INTERLOCK_ENV] === LIVE_INTERLOCK_VALUE;
}

export interface Launch {
  readonly command: string;
  readonly args: readonly string[];
  /** {<Text for the child's stdin. The supervised seam cannot deliver it; see below. ^field>} */
  readonly stdin: string;
  readonly cwd: string;
  readonly timeoutMs: number;
}

export type LaunchOutcome =
  | {
      readonly kind: "ran";
      readonly exitCode: number | null;
      readonly stdout: string;
      readonly stderr: string;
      readonly timedOut: boolean;
    }
  | { readonly kind: "denied"; readonly reason: string };

export interface Launcher {
  readonly kind: "supervised" | "recorded" | "mock";
  launch(launch: Launch): LaunchOutcome;
}

/**
 * {<Fixture identity. The command is reduced to its basename and workspace-
 * relative paths are relativised, so a recorded fixture survives a different
 * temporary directory. stdin is digested in, because a different prompt is a
 * different call. ^function ^fixture-identity>}
 */
export function launchKey(launch: Launch): string {
  const root = resolve(launch.cwd).replace(/\/$/, "");
  const args = launch.args.map((arg) =>
    arg === root ? "." : arg.startsWith(`${root}/`) ? arg.slice(root.length + 1) : arg,
  );
  const canonical = JSON.stringify({
    args,
    command: basename(launch.command),
    stdin: launch.stdin,
    timeoutMs: launch.timeoutMs,
  });
  return createHash("sha256").update(canonical).digest("hex");
}

export interface RecordedLaunch {
  readonly key: string;
  readonly outcome: LaunchOutcome;
}

/**
 * {<How this package stays testable with no network and no model binary present.
 * An unrecorded call is a denial naming its own key, so writing the missing
 * fixture is mechanical. ^function ^offline>}
 */
export function recordedLauncher(fixtures: readonly RecordedLaunch[]): Launcher {
  const records = new Map(fixtures.map((fixture) => [fixture.key, fixture.outcome]));
  return Object.freeze({
    kind: "recorded" as const,
    launch(launch: Launch): LaunchOutcome {
      const found = records.get(launchKey(launch));
      if (found === undefined) return { kind: "denied", reason: `no recorded launch for ${launchKey(launch)}` };
      return found;
    },
  });
}

export interface SupervisedLauncherOptions {
  readonly scope: GroundedScope;
  readonly broker: Broker;
  readonly env?: Readonly<Record<string, string>>;
  /** {<Defaults to `process.env`; named so a test can prove the interlock. ^field>} */
  readonly processEnv?: Readonly<Record<string, string | undefined>>;
}

export class InterlockError extends Error {}

/**
 * {<Two refusals are deliberate and are refusals rather than throws. A launch
 * carrying stdin is denied, because `spawnScoped` passes no `input` to
 * `spawnSync` and silently dropping a prompt is worse than saying so. A launch
 * whose cwd is not the scope's canonical root is denied, because that seam pins
 * cwd to the workspace and a caller who believes otherwise is wrong about where
 * its work landed. ^two-refusals ^honest-failure>}
 */
export function supervisedLauncher(options: SupervisedLauncherOptions): Launcher {
  const env = options.processEnv ?? process.env;
  if (!liveAllowed(env)) {
    throw new InterlockError(
      `${LIVE_INTERLOCK_ENV}=${LIVE_INTERLOCK_VALUE} is required before this package launches a real process`,
    );
  }
  const root = options.scope.manifest.workspace.canonicalRoot;
  return Object.freeze({
    kind: "supervised" as const,
    launch(launch: Launch): LaunchOutcome {
      if (launch.stdin !== "") {
        return { kind: "denied", reason: "the supervised launch seam cannot deliver stdin to a child" };
      }
      if (resolve(launch.cwd) !== resolve(root)) {
        return {
          kind: "denied",
          reason: `launch cwd ${launch.cwd} is not the grounded workspace root ${root}`,
        };
      }
      const outcome = superviseAgent({
        prompt: "",
        agentCommand: launch.command,
        agentArgs: launch.args,
        scope: options.scope,
        broker: options.broker,
        stdio: "pipe",
        ...(options.env === undefined ? {} : { env: options.env }),
      });
      if (!outcome.ok) {
        return { kind: "denied", reason: `the proc.exec preflight denied this launch: ${String(outcome.preflight.reason)}` };
      }
      return {
        kind: "ran",
        exitCode: outcome.report.exitCode,
        stdout: outcome.report.stdout,
        stderr: outcome.report.stderr,
        timedOut: outcome.report.exitCode === null,
      };
    },
  });
}
