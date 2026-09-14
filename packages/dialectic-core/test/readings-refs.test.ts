import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { readX1 } from "../src/readings.js";

function sh(cwd: string, args: string[]): void {
  const p = Bun.spawnSync(args, { cwd, stdout: "pipe", stderr: "pipe" });
  if (p.exitCode !== 0) throw new Error(`${args.join(" ")}: ${new TextDecoder().decode(p.stderr)}`);
}

/**
 * {<The X1 reader must find an agent's standing files on a branch the worktree has not checked out, because
 * every agent of this program commits on its own branch; the experimenter's third round found the one-worktree
 * reading FALSIFIED where the all-refs reading survived. ^invariant ^all-refs>}
 */
describe("readX1 searches every local branch for standing files", () => {
  test("an agent whose files live only on a side branch complies", () => {
    const root = mkdtempSync(join(tmpdir(), "x1-refs-"));
    try {
      sh(root, ["git", "init", "-q", "-b", "main"]);
      sh(root, ["git", "config", "user.email", "t@example.com"]);
      sh(root, ["git", "config", "user.name", "t"]);
      mkdirSync(join(root, "dialectic/experiments"), { recursive: true });
      writeFileSync(
        join(root, "dialectic/experiments/X1-assignments.rn"),
        "#!renown/1.1\n\n{<record: assignment\nexperiment: X1-preamble-compression\nagent: side-agent\narm: A\nfirst-byte: 2\nwave: 1\n^assignment ^arm-a>}\n\n{<record: assignment\nexperiment: X1-preamble-compression\nagent: absent-agent\narm: B\nfirst-byte: 3\nwave: 1\n^assignment ^arm-b>}\n",
      );
      writeFileSync(join(root, "README.md"), "x");
      // X60's landed reader counts a row as a unit only after its prompt was rendered (the dispatch witness);
      // the side agent was dispatched, the absent agent was not — so only the side agent's prompt is written here.
      mkdirSync(join(root, "dialectic/prompts/rendered"), { recursive: true });
      writeFileSync(join(root, "dialectic/prompts/rendered/side-agent.md"), "prompt for side-agent\n");
      sh(root, ["git", "add", "."]);
      sh(root, ["git", "commit", "-q", "-m", "base"]);
      sh(root, ["git", "checkout", "-q", "-b", "side"]);
      mkdirSync(join(root, "portraits/observations"), { recursive: true });
      mkdirSync(join(root, "renown-agent-logs"), { recursive: true });
      writeFileSync(join(root, "portraits/observations/2026-09-10-0000-model-side-agent.rn"), "#!renown/1.1\n\n{<a fact ^fact>}\n");
      writeFileSync(join(root, "renown-agent-logs/2026-09-10-0000-model-side-agent.rn"), "#!renown/1.1\n\n{<a log ^idea>}\n");
      sh(root, ["git", "add", "."]);
      sh(root, ["git", "commit", "-q", "-m", "standing files on the side branch"]);
      sh(root, ["git", "checkout", "-q", "main"]);
      const reading = readX1(root, "0.15", 1);
      const side = reading.rows.find((r) => r.agent === "side-agent")!;
      const absent = reading.rows.find((r) => r.agent === "absent-agent")!;
      expect(side.complied).toBe(true);
      expect(side.observation).toContain("side:portraits/observations/");
      expect(absent.complied).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
