import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FileShelf } from "../../writ-core/src/shelf.ts";
import { compileDate, main } from "../src/cli.ts";

function run(cwd: string, shelf: FileShelf, args: readonly string[]): { readonly code: number; readonly out: string; readonly err: string } {
  let out = "";
  let err = "";
  const code = main(args, { cwd, shelf, io: { out: (value) => { out += value; }, err: (value) => { err += value; } } });
  return { code, out, err };
}

describe("writ", () => {
  test("tracks, keeps, reads history, and restores with no Git repository", () => {
    const cwd = mkdtempSync(join(tmpdir(), "writ-cli-workspace-"));
    const shelf = new FileShelf({ root: mkdtempSync(join(tmpdir(), "writ-cli-shelf-")) });
    writeFileSync(join(cwd, "poem.txt"), "first\n");
    expect(run(cwd, shelf, ["track", ".", "--name", "poetry"]).code).toBe(0);
    const kept = run(cwd, shelf, ["keep", "-m", "first", "--json"]);
    expect(kept.code).toBe(0);
    const id = (JSON.parse(kept.out) as { deskId: string }).deskId;
    const firstWriting = (JSON.parse(run(cwd, shelf, ["was", "poem.txt", "--json"]).out) as readonly { versionId: string }[])[0]!.versionId;
    expect(run(cwd, shelf, ["was", "poetry"]).out).toContain(id);
    writeFileSync(join(cwd, "poem.txt"), "second\n");
    expect(run(cwd, shelf, ["now", "--json"]).out).toContain("modified");
    expect(run(cwd, shelf, ["keep", "-m", "second"]).code).toBe(0);
    const fileLine = JSON.parse(run(cwd, shelf, ["was", "poem.txt", "--json"]).out) as readonly { versionId: string }[];
    expect(fileLine).toHaveLength(2);
    unlinkSync(join(cwd, "poem.txt"));
    expect(JSON.parse(run(cwd, shelf, ["was", "poem.txt", "--json"]).out)).toHaveLength(2);
    expect(run(cwd, shelf, ["between", firstWriting, fileLine[0]!.versionId, "--json"]).code).toBe(0);
    expect(run(cwd, shelf, ["back", id]).code).toBe(0);
    const exported = mkdtempSync(join(tmpdir(), "writ-cli-export-"));
    expect(run(cwd, shelf, ["init", "poetry", "--to", exported]).code).toBe(0);
    expect(existsSync(join(exported, ".git", "HEAD"))).toBe(true);
    expect(readFileSync(join(exported, ".git", "HEAD"), "utf8")).toBe("ref: refs/heads/main\n");
  });

  test("compiles invalid flags before opening a shelf", () => {
    const cwd = mkdtempSync(join(tmpdir(), "writ-cli-invalid-"));
    const result = run(cwd, null as unknown as FileShelf, ["was", "--at", "not-a-date"]);
    expect(result.code).toBe(2);
    expect(result.err).toContain("invalid date");
  });

  test("compiles unix and natural-language dates before execution", () => {
    expect(compileDate("0").toISOString()).toBe("1970-01-01T00:00:00.000Z");
    const reference = new Date(2026, 7, 21, 15, 30);
    const yesterday = compileDate("yesterday", reference);
    expect([yesterday.getFullYear(), yesterday.getMonth(), yesterday.getDate(), yesterday.getHours()]).toEqual([2026, 7, 20, 0]);
    expect(compileDate("last monday", reference).getDay()).toBe(1);
    expect(() => compileDate("2026-02-30", reference)).toThrow("invalid date");
  });

  test("tracks, keeps, lists, and initializes a Git-readable repository with Git absent from PATH", () => {
    const cwd = mkdtempSync(join(tmpdir(), "writ-cli-no-git-workspace-"));
    const home = mkdtempSync(join(tmpdir(), "writ-cli-no-git-home-"));
    const emptyPath = join(home, "empty-path");
    mkdirSync(emptyPath);
    writeFileSync(join(cwd, "poem.txt"), "first\n");
    const env = { PATH: emptyPath, SOVERAIN_HOME: home };
    const invoke = (args: readonly string[]): { readonly code: number; readonly out: string; readonly err: string } => {
      let out = "";
      let err = "";
      const code = main(args, { cwd, env, io: { out: (value) => { out += value; }, err: (value) => { err += value; } } });
      return { code, out, err };
    };
    expect(invoke(["track", ".", "--name", "poetry", "--json"]).code).toBe(0);
    expect(invoke(["keep", "-m", "first", "--json"]).code).toBe(0);
    expect(JSON.parse(invoke(["was", "poetry", "--json"]).out)).toHaveLength(1);
    const target = mkdtempSync(join(tmpdir(), "writ-cli-no-git-export-"));
    expect(invoke(["init", "poetry", "--to", target, "--json"]).code).toBe(0);
    const verified = spawnSync("git", ["rev-list", "--count", "HEAD"], { cwd: target, encoding: "utf8" });
    expect(verified.status).toBe(0);
    expect(verified.stdout.trim()).toBe("1");
  });
});
