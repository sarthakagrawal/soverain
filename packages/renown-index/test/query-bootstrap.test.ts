import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const CLI = fileURLToPath(new URL("../src/cli.ts", import.meta.url));

function git(args: readonly string[], cwd?: string) {
  const result = spawnSync("git", [...args], { cwd, encoding: "utf8" });
  if (result.status !== 0) throw new Error(result.stderr || result.stdout);
  return result.stdout;
}

function query(cwd: string, selector: string, db?: string, root?: string) {
  const args = [CLI, "query", "--written", selector];
  if (db !== undefined) args.push("--db", db);
  if (root !== undefined) args.push("--root", root);
  const result = spawnSync(process.execPath, args, {
    cwd,
    encoding: "utf8",
    env: { ...process.env, SOVERAIN_HOME: join(cwd, "external-home") },
  });
  return { code: result.status, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
}

function cloneFixture(): string {
  const source = mkdtempSync(join(tmpdir(), "renown-bootstrap-source-"));
  git(["init", "--quiet"], source);
  writeFileSync(join(source, ".gitignore"), ".soverain-dev/\n");
  writeFileSync(join(source, "decision.rn"), "#!renown/1.1\n{<Keep the index local. ^decision>}\n");
  git(["add", "."], source);
  git(["-c", "user.name=Renown Test", "-c", "user.email=renown@example.invalid", "commit", "--quiet", "-m", "fixture"], source);

  const parent = mkdtempSync(join(tmpdir(), "renown-bootstrap-clone-"));
  const clone = join(parent, "repo");
  git(["clone", "--quiet", "--no-local", source, clone]);
  return clone;
}

describe("repository-local query bootstrap", () => {
  test("a fresh clone builds locally, stays quiet while current, and refreshes when stale", () => {
    const clone = cloneFixture();
    const localDb = join(realpathSync(clone), ".soverain-dev", "renown", "index.db");

    const first = query(clone, "^decision");
    expect(first.code).toBe(0);
    expect(first.stdout).toContain("decision.rn");
    expect(first.stderr).toBe(`renown query: built repository index at ${localDb}\n`);
    expect(existsSync(localDb)).toBe(true);
    expect(git(["status", "--porcelain"], clone)).toBe("");

    const current = query(clone, "^decision");
    expect(current.code).toBe(0);
    expect(current.stdout).toBe(first.stdout);
    expect(current.stderr).toBe("");

    const file = join(clone, "decision.rn");
    writeFileSync(file, readFileSync(file, "utf8").replace("^decision", "^decision ^revised"));
    const stale = query(clone, "^revised");
    expect(stale.code).toBe(0);
    expect(stale.stdout).toContain("decision.rn");
    expect(stale.stderr).toBe(`renown query: refreshed repository index at ${localDb}\n`);
  });

  test("an explicit database remains authoritative and does not bootstrap the local database", () => {
    const clone = cloneFixture();
    const explicit = join(clone, "explicit", "index.db");
    const result = query(clone, "^decision", explicit);

    expect(result.code).toBe(2);
    expect(result.stderr).toContain("no indexed corpus");
    expect(existsSync(explicit)).toBe(true);
    expect(existsSync(join(clone, ".soverain-dev", "renown", "index.db"))).toBe(false);
  });

  test("an explicit root preserves the established default index without a local file effect", () => {
    const clone = cloneFixture();
    const home = join(clone, "external-home");
    const indexed = spawnSync(process.execPath, [CLI, "index", clone, "--json"], {
      cwd: clone,
      encoding: "utf8",
      env: { ...process.env, SOVERAIN_HOME: home },
    });
    expect(indexed.status).toBe(0);

    const localDb = join(clone, ".soverain-dev", "renown", "index.db");
    expect(existsSync(localDb)).toBe(false);

    const result = query(clone, "^decision", undefined, clone);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain("decision.rn");
    expect(result.stderr).toBe("");
    expect(existsSync(localDb)).toBe(false);
  });
});
