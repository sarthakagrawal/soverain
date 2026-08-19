import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

import { discoverCorpus } from "../src/corpus.ts";
import { doctor, requirePrivacy } from "../src/privacy.ts";
import { PrivateVaultBroker } from "../src/private-vault.ts";
import { fakeCertifiedReport, repositoryRoot } from "./helpers.ts";

const temporary: string[] = [];
afterEach(() => { for (const path of temporary.splice(0)) rmSync(path, { recursive: true, force: true }); });

function git(cwd: string, ...args: string[]): void {
  const result = Bun.spawnSync(["git", ...args], { cwd, stdout: "pipe", stderr: "pipe" });
  if (result.exitCode !== 0) throw new Error(result.stderr.toString());
}

describe("tiered all-dev discovery", () => {
  test("is deterministic and quarantines generated, secret, binary, and oversized content", () => {
    const root = mkdtempSync(resolve(tmpdir(), "shell-vibes-corpus-")); temporary.push(root);
    const repo = resolve(root, "sample"); mkdirSync(repo);
    git(repo, "init"); git(repo, "config", "user.email", "test@example.invalid"); git(repo, "config", "user.name", "Test");
    mkdirSync(resolve(repo, "node_modules"));
    writeFileSync(resolve(repo, "README.md"), "design evidence\n");
    writeFileSync(resolve(repo, ".env.local"), "TOKEN=not-a-real-secret-value-12345\n");
    writeFileSync(resolve(repo, "possible.txt"), "api_key=aaaaaaaaaaaaaaaaaaaaaaaaaaaa\n");
    writeFileSync(resolve(repo, "huge.md"), "x".repeat(128));
    writeFileSync(resolve(repo, "blob.bin"), Buffer.from([0, 1, 2]));
    writeFileSync(resolve(repo, "node_modules/generated.js"), "generated\n");
    git(repo, "add", "-f", "."); git(repo, "commit", "-m", "fixture");
    const first = discoverCorpus(root, { now: "2026-08-19T00:00:00.000Z", maxFileBytes: 64, maxRecordedFilesPerRepository: 32 });
    const second = discoverCorpus(root, { now: "2026-08-19T00:00:00.000Z", maxFileBytes: 64, maxRecordedFilesPerRepository: 32 });
    expect(first.digest).toBe(second.digest);
    const files = first.repositories[0]?.files ?? [];
    expect(files.find((file) => file.path === "README.md")?.tier).toBe("eligible");
    expect(files.find((file) => file.path === ".env.local")?.tier).toBe("metadata-only");
    expect(files.find((file) => file.path === "possible.txt")?.tier).toBe("metadata-only");
    expect(files.find((file) => file.path === "huge.md")?.reason).toBe("oversized");
    expect(files.find((file) => file.path === "blob.bin")?.tier).toBe("excluded");
    expect(files.find((file) => file.path === "node_modules/generated.js")?.reason).toBe("generated-or-vendored");
  });

  test("continues past a parent Git boundary and records nested repositories", () => {
    const root = mkdtempSync(resolve(tmpdir(), "shell-vibes-nested-corpus-")); temporary.push(root);
    git(root, "init"); git(root, "config", "user.email", "test@example.invalid"); git(root, "config", "user.name", "Test");
    writeFileSync(resolve(root, "README.md"), "parent\n"); git(root, "add", "README.md"); git(root, "commit", "-m", "fixture");
    const child = resolve(root, "child"); mkdirSync(child);
    git(child, "init"); git(child, "config", "user.email", "test@example.invalid"); git(child, "config", "user.name", "Test");
    writeFileSync(resolve(child, "README.md"), "child\n"); git(child, "add", "README.md"); git(child, "commit", "-m", "fixture");
    const manifest = discoverCorpus(root, { now: "2026-08-19T00:00:00.000Z" });
    expect(manifest.repositories.map((repo) => repo.relativeRoot)).toEqual([".", "child"]);
    expect(manifest.repositories.every((repo) => repo.vcs === "git" && repo.gitBoundary === "directory" && repo.head !== null && repo.dirty === false)).toBeTrue();
  });
});

describe("private evidence", () => {
  test("the real macOS doctor refuses private mode", () => {
    const report = doctor(repositoryRoot, "2026-08-19T00:00:00.000Z");
    expect(report.privateModeAvailable).toBeFalse();
    expect(() => requirePrivacy(report, "private")).toThrow("certified Linux cell");
  });

  test("vaults deny cross-agent reads, honor exact bounded grants, and delete cryptographic access", () => {
    const root = mkdtempSync(resolve(tmpdir(), "shell-vibes-vault-")); temporary.push(root);
    git(root, "init");
    const broker = new PrivateVaultBroker(root, "test-run", fakeCertifiedReport());
    broker.put("venture", "memo", Buffer.from("private interpretation"));
    expect(broker.read("venture", "venture", "memo").toString()).toBe("private interpretation");
    expect(() => broker.read("missionary", "venture", "memo")).toThrow("exact export grant");
    const grant = broker.issueGrant("venture", "missionary", "memo", 1, "2999-01-01T00:00:00.000Z");
    expect(broker.read("missionary", "venture", "memo", grant).toString()).toBe("private interpretation");
    expect(() => broker.read("missionary", "venture", "memo", grant)).toThrow("budget exhausted");
    const tombstone = broker.delete("venture", "memo", "user-requested removal");
    expect(tombstone.destruction).toContain("per-record DEK destroyed with envelope");
    expect(() => broker.read("venture", "venture", "memo")).toThrow();
  });
});
