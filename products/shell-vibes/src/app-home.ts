import { homedir, platform } from "node:os";
import { dirname, join, resolve } from "node:path";
import { chmodSync, mkdirSync, realpathSync } from "node:fs";

export interface AppPaths {
  readonly home: string;
  readonly ledger: string;
  readonly runtime: string;
  readonly runs: string;
  readonly tokens: string;
}

export function resolveAppPaths(explicitHome = process.env.SHELL_VIBES_HOME): AppPaths {
  const home = resolve(explicitHome ?? (platform() === "darwin"
    ? join(homedir(), "Library", "Application Support", "Shell Vibes")
    : join(homedir(), ".local", "share", "shell-vibes")));
  return Object.freeze({
    home,
    ledger: join(home, "ledger"),
    runtime: join(home, "runtime"),
    runs: join(home, "runtime", "runs"),
    tokens: join(home, "runtime", "tokens"),
  });
}

export function ensureAppPaths(paths: AppPaths): void {
  for (const directory of [paths.home, paths.ledger, paths.runtime, paths.runs, paths.tokens]) {
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    chmodSync(directory, 0o700);
  }
}

export function assertRuntimePath(paths: AppPaths, target: string): string {
  const root = realpathSync(paths.runtime);
  const parent = realpathSync(dirname(resolve(target)));
  if (parent !== root && !parent.startsWith(`${root}/`)) throw new Error(`runtime path escapes app home: ${target}`);
  return resolve(target);
}
