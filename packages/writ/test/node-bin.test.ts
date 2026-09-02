import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const compiledCli = join(repositoryRoot, "packages", "writ", "dist", "cli.js");

function successful(command: string, args: readonly string[], options: { readonly cwd: string; readonly env?: NodeJS.ProcessEnv }): string {
  const result = spawnSync(command, args, { ...options, encoding: "utf8", timeout: 120_000 });
  if (result.status !== 0) throw new Error(`${command} ${args.join(" ")} failed (${result.status ?? "no status"}):\n${result.stdout}${result.stderr}`);
  return result.stdout.trim();
}

describe("installed Writ bin", () => {
  test("tracks, keeps, restores, and exports under stock Node with no Git on PATH", () => {
    successful("bunx", ["tsc", "-b", "packages/version-core", "packages/writ-core", "packages/writ"], { cwd: repositoryRoot });
    expect(existsSync(compiledCli)).toBe(true);

    const node = successful("node", ["-p", "process.execPath"], { cwd: repositoryRoot });
    expect(Number(successful(node, ["-p", "process.versions.node.split('.')[0]"], { cwd: repositoryRoot }))).toBeGreaterThanOrEqual(24);

    const installRoot = mkdtempSync(join(tmpdir(), "writ-node-bin-install-"));
    const bin = join(installRoot, "bin");
    const home = join(installRoot, "home");
    const workspace = join(installRoot, "poetry");
    const exported = join(installRoot, "exported");
    mkdirSync(bin, { recursive: true });
    mkdirSync(home, { recursive: true });
    mkdirSync(workspace, { recursive: true });
    chmodSync(compiledCli, 0o755);
    symlinkSync(node, join(bin, "node"));
    symlinkSync(compiledCli, join(bin, "writ"));

    const env = { ...process.env, PATH: bin, SOVERAIN_HOME: home };
    const missingGit = spawnSync("git", ["--version"], { cwd: workspace, env, encoding: "utf8" });
    expect((missingGit.error as NodeJS.ErrnoException | undefined)?.code).toBe("ENOENT");
    const writ = (...args: string[]): string => successful("writ", args, { cwd: workspace, env });
    writeFileSync(join(workspace, "poem.txt"), "first\n");
    writ("track", ".", "--name", "poetry", "--json");
    const kept = JSON.parse(writ("keep", "-m", "first", "--json")) as { readonly deskId: string };
    expect(JSON.parse(writ("was", "poetry", "--json"))).toHaveLength(1);

    writeFileSync(join(workspace, "poem.txt"), "unkept\n");
    writ("back", kept.deskId, "--json");
    expect(readFileSync(join(workspace, "poem.txt"), "utf8")).toBe("first\n");
    writ("init", "poetry", "--to", exported, "--json");

    expect(existsSync(join(bin, "git"))).toBe(false);
    expect(successful("git", ["rev-list", "--count", "HEAD"], { cwd: exported })).toBe("1");
    expect(successful("git", ["fsck", "--full", "--no-dangling"], { cwd: exported })).toBe("");
    expect(successful("git", ["status", "--porcelain"], { cwd: exported })).toBe("");
  }, 180_000);
});
