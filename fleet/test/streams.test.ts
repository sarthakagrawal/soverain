import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { run } from "../src/streams.ts";

const roots: string[] = [];

function git(root: string, ...args: string[]): string {
  const result = Bun.spawnSync(["git", ...args], { cwd: root });
  if (result.exitCode !== 0) throw new Error(result.stderr.toString());
  return result.stdout.toString().trim();
}

function repository(): string {
  const root = mkdtempSync(join(tmpdir(), "fleet-streams-"));
  roots.push(root);
  git(root, "init", "-q", "-b", "main");
  git(root, "config", "user.name", "Fleet Test");
  git(root, "config", "user.email", "fleet@example.invalid");
  writeFileSync(join(root, "file.txt"), "main\n");
  git(root, "add", "file.txt");
  git(root, "commit", "-q", "-m", "main subject");

  for (const branch of ["feature/with-row", "feature/missing-row"]) {
    git(root, "switch", "-q", "-c", branch, "main");
    writeFileSync(join(root, "file.txt"), `${branch}\n`);
    git(root, "commit", "-q", "-am", `${branch} subject`);
  }
  git(root, "switch", "-q", "main");
  return root;
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("fleet streams", () => {
  test("lists every branch with computed state and row presence", async () => {
    const root = repository();
    const statusPath = join(root, "dev_status.rn");
    writeFileSync(statusPath, "| stream | tip | owner | state | next | touched |\n|---|---|---|---|---|---|\n| `feature/with-row` | tip on this branch | — | — | — | — |\n");
    let stdout = "";

    const code = await run(["--no-merged", "main"], {
      root,
      statusPath,
      write: (text) => { stdout += text; },
    });

    expect(code).toBe(0);
    expect(stdout).toContain("branch\ttip\tahead\tbehind\tstatus-row\tlast subject\n");
    expect(stdout).toMatch(/feature\/with-row\t[0-9a-f]{12}\t1\t0\tyes\tfeature\/with-row subject/);
    expect(stdout).toMatch(/feature\/missing-row\t[0-9a-f]{12}\t1\t0\tno\tfeature\/missing-row subject/);
  });

  test("check reports missing branches and row tips that do not resolve", async () => {
    const root = repository();
    const statusPath = join(root, "dev_status.rn");
    writeFileSync(statusPath, "| stream | tip | owner | state | next | touched |\n|---|---|---|---|---|---|\n| `feature/with-row` | tip on this branch | — | — | — | — |\n| `feature/gone` | deadbeef | — | — | — | — |\n");
    let stdout = "";

    const red = await run(["check", "--no-merged", "main"], {
      root,
      statusPath,
      write: (text) => { stdout += text; },
    });

    expect(red).toBe(1);
    expect(stdout).toContain("missing-row feature/missing-row");
    expect(stdout).toContain("unresolved-row-tip feature/gone deadbeef");

    const withRowTip = git(root, "rev-parse", "feature/with-row");
    const missingRowTip = git(root, "rev-parse", "feature/missing-row");
    writeFileSync(statusPath, `| stream | tip | owner | state | next | touched |\n|---|---|---|---|---|---|\n| \`feature/with-row\` | ${withRowTip} | — | — | — | — |\n| \`feature/missing-row\` | ${missingRowTip} | — | — | — | — |\n`);
    stdout = "";

    const green = await run(["check", "--ref", "main"], {
      root,
      statusPath,
      write: (text) => { stdout += text; },
    });
    expect(green).toBe(0);
    expect(stdout).toBe("streams check: PASS against main\n");
  });
});
