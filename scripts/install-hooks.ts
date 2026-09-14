#!/usr/bin/env bun
/**
 * Make the hook wiring travel with the repository.
 *
 * Every mechanical gate in this tree — the ADR guard, the commit-message check,
 * the scoped-test runner — hangs off one git config line, `core.hooksPath`, which
 * lives in .git/config and is therefore NOT tracked. A fresh clone runs with zero
 * hooks and nothing says so. The measured consequence is in
 * research/process-integrity/theories/T2-policy-without-mechanism.rn: policies with
 * a working mechanism are violated at 1.1%, prose-only policies at 33.7%, and every
 * violation of the enforced class happened where the mechanism did not reach.
 *
 * Run by `bun install` through the `prepare` script, and idempotent by hand:
 *   bun run scripts/install-hooks.ts
 *
 * It never fails an install. A broken bootstrap that blocks `bun install` for
 * everyone is worse than an unwired hook — but an unwired hook must be LOUD,
 * because silence is the failure mode this whole script exists to end.
 */
import { accessSync, constants, existsSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";

export interface HookCheck {
  ok: boolean;
  configured: string | null;
  resolved: string | null;
  problems: string[];
}

function git(args: string[], cwd: string): { code: number; out: string } {
  const p = Bun.spawnSync(["git", ...args], { cwd });
  return { code: p.exitCode, out: new TextDecoder().decode(p.stdout).trim() };
}

/** The gates are wired only if the path is configured, resolves onto disk, and is executable. */
export function verifyHooks(cwd: string, hooks: readonly string[] = ["pre-commit", "commit-msg", "post-commit"]): HookCheck {
  const problems: string[] = [];
  const top = git(["rev-parse", "--show-toplevel"], cwd);
  if (top.code !== 0) return { ok: false, configured: null, resolved: null, problems: ["not a git repository"] };
  const configured = git(["config", "core.hooksPath"], cwd).out || null;
  if (configured === null) {
    return { ok: false, configured: null, resolved: null, problems: ["core.hooksPath is unset — every gate in this repository is off"] };
  }
  if (isAbsolute(configured)) {
    problems.push(`core.hooksPath is absolute (${configured}); it will not survive a clone or a move`);
  }
  const resolved = resolve(top.out, configured);
  if (!existsSync(resolved)) problems.push(`core.hooksPath resolves to ${resolved}, which does not exist`);
  else {
    for (const hook of hooks) {
      const path = resolve(resolved, hook);
      if (!existsSync(path)) {
        problems.push(`${hook} is missing from ${resolved}`);
        continue;
      }
      try {
        accessSync(path, constants.X_OK);
      } catch {
        problems.push(`${hook} is not executable`);
      }
    }
  }
  return { ok: problems.length === 0, configured, resolved, problems };
}

if (import.meta.main) {
  const cwd = process.cwd();
  const top = git(["rev-parse", "--show-toplevel"], cwd);
  if (top.code !== 0) {
    console.log("install-hooks: not a git repository (a package install, probably); nothing to wire");
    process.exit(0);
  }
  const init = Bun.spawnSync(["bun", "run", resolve(top.out, "subagent/orchestrator-commands/init.ts")], { cwd: top.out });
  const check = verifyHooks(top.out);
  if (check.ok) {
    console.log(`install-hooks: core.hooksPath=${check.configured} — pre-commit, commit-msg, post-commit wired and executable`);
    process.exit(0);
  }
  const initErr = new TextDecoder().decode(init.stderr).trim();
  console.error("");
  console.error("  ⚠  GATES ARE NOT WIRED IN THIS CHECKOUT  ⚠");
  for (const p of check.problems) console.error(`     - ${p}`);
  if (initErr) console.error(`     init.ts said: ${initErr.split("\n")[0]}`);
  console.error("     Every commit in this checkout bypasses the ADR guard, the commit-message");
  console.error("     check and the scoped tests. Fix with: bun run scripts/install-hooks.ts");
  console.error("");
  process.exit(0); // never break an install; see the header
}
