/**
 * doors/doors.test.ts — the six-doors claim, checked mechanically.
 *
 * Track H (plans/PLAN_portrait-one-shot_20260902.rn): READMEv2's Overview
 * claims the six primitives "may be run as individual systems." This suite
 * is the only thing standing behind that claim in this tree: for each of
 * `doors/auteur.rn`, `doors/renown.rn`, `doors/typeset.rn`, `doors/hue.rn`,
 * `doors/arc.rn`, `doors/klint.rn`, it extracts the door's one fenced ```ts
 * block, substitutes this repository's absolute path for the bare word
 * `REPO`, writes the result to a file in the OS temp directory, runs it
 * with `bun run`, and asserts exit 0. Nothing is mocked at this level —
 * each door's own script is free to fake what it needs internally (a
 * recorded spawner, a recorded judge, an in-memory store), but the process
 * this suite launches is a real `bun` subprocess with no special handling.
 *
 * Sub-L6 calls made here and not referred back to the orchestrator (plan
 * §0: "sub-L6 calls are the implementer's, recorded as `^decision`
 * sequences in the module header"):
 *
 * {<The six door filenames are enumerated by hand, not discovered by
 * globbing `doors/*.rn`. `doors/README.rn` lives in this same directory,
 * is prose only, and has no `ts` block of its own to run — a glob would
 * either have to special-case it or fail loudly on it every time this
 * suite runs. Enumerating the six also means adding a stray `.rn` file to
 * this directory later can never silently join "the six doors" without a
 * matching line in this list. ^decision>}
 *
 * {<The `REPO` token is a bare-word placeholder, substituted with a plain
 * string replace rather than a smarter import-rewriter, because every door
 * controls its own block and never uses the literal substring `REPO`
 * anywhere else — verified below, once, for all six files at once, so a
 * future door that violates this is caught here rather than by a confusing
 * downstream import failure. The replacement value is computed from
 * `import.meta.dir`, never hard-coded, so the suite is correct if this
 * worktree is ever relocated or this plan lands under a different absolute
 * path on `main`. ^decision>}
 *
 * {<The subprocess is launched through `node:child_process.spawnSync`
 * rather than `Bun.spawnSync`, so that this repo's `bunfig.toml` test
 * preload (`test-preload.ts`, which patches `node:child_process`'s
 * `spawn`/`spawnSync` to strip inherited `GIT_*` environment variables)
 * applies to it automatically — the Typeset door's script runs a real
 * `git init` and a real commit inside its own `mkdtemp`'d directory, and
 * this is the mechanism the plan's own rules point to ("the repo preload
 * already isolates git") rather than reimplementing env sanitization here.
 * No `env` key is passed in the spawn options, on purpose, so the
 * preload's wrapper supplies the sanitized environment instead of leaving
 * the call alone. ^decision>}
 *
 * {<The subprocess is run as `bun run <file>` — literally `["run",
 * scriptPath]` — per the brief, not `bun test`, not `bun x`, not a bare
 * `bun <file>`. A 30-second timeout turns a hang into a failed assertion
 * instead of a stuck suite; a door this small has no legitimate reason to
 * run anywhere near that long. ^decision>}
 *
 * {<Temp files are written under `node:os`'s `tmpdir()` via `mkdtempSync`
 * and never cleaned up afterward, matching the convention already
 * established by `packages/writ-core/test` and `packages/sprint-core/test`
 * (grep confirms neither package's suite calls `rmSync` on its scratch
 * directories) — OS temp-directory GC is the cleanup mechanism this
 * codebase already relies on elsewhere. ^decision>}
 */
import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const REPO_ROOT = join(import.meta.dir, "..");
const DOORS_DIR = join(REPO_ROOT, "doors");

/** The six doors, in the order Track H's spec lists them. Not a glob — see the header decision. */
const DOORS = ["auteur", "renown", "typeset", "hue", "arc", "klint"] as const;

const TS_FENCE = /```ts\n([\s\S]*?)```/g;

function tsBlocks(source: string): readonly string[] {
  return [...source.matchAll(TS_FENCE)].map((match) => match[1] ?? "");
}

/** Extracts the door's one `ts` block, failing loudly on zero or on more than one. */
function extractSoleTsBlock(doorName: string, source: string): string {
  const blocks = tsBlocks(source);
  if (blocks.length !== 1) {
    throw new Error(`doors/${doorName}.rn: expected exactly one \`\`\`ts block, found ${String(blocks.length)}`);
  }
  return blocks[0]!;
}

function runDoor(doorName: string, code: string): { readonly status: number | null; readonly stdout: string; readonly stderr: string } {
  const scratch = mkdtempSync(join(tmpdir(), `door-${doorName}-`));
  const scriptPath = join(scratch, `${doorName}.ts`);
  writeFileSync(scriptPath, code);

  // No `env` key here, on purpose — see the header decision on hermetic git.
  const result = spawnSync("bun", ["run", scriptPath], {
    cwd: scratch,
    encoding: "utf8",
    timeout: 30_000,
  });

  return { status: result.status, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
}

describe("doors — every primitive named in READMEv2's Overview, run alone", () => {
  test("no door's block relies on the literal word REPO for anything but the placeholder", () => {
    for (const name of DOORS) {
      const source = readFileSync(join(DOORS_DIR, `${name}.rn`), "utf8");
      const block = extractSoleTsBlock(name, source);
      // Every occurrence of REPO must open an import path (`"REPO/...`) —
      // otherwise a plain string replace could corrupt the script.
      const stray = [...block.matchAll(/REPO/g)].filter((match) => block.slice(match.index, match.index! + 5) !== "REPO/");
      expect(stray).toHaveLength(0);
    }
  });

  test("doors/README.rn is prose only — it is not, and does not need to be, a seventh door", () => {
    const readme = readFileSync(join(DOORS_DIR, "README.rn"), "utf8");
    expect(tsBlocks(readme)).toHaveLength(0);
  });

  for (const name of DOORS) {
    test(`${name}: the door's own block runs standalone and exits 0`, () => {
      const source = readFileSync(join(DOORS_DIR, `${name}.rn`), "utf8");
      const block = extractSoleTsBlock(name, source);
      const runnable = block.split("REPO").join(REPO_ROOT);

      const { status, stdout, stderr } = runDoor(name, runnable);

      if (status !== 0) {
        throw new Error(
          `door ${name} exited ${String(status)}\n--- stdout ---\n${stdout}\n--- stderr ---\n${stderr}`,
        );
      }
      expect(status).toBe(0);
    });
  }
});
