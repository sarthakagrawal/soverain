import { afterEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { recoverSourcePublication, runSourcePublication, sha256 } from "../src/index.js";

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function git(root: string, ...args: string[]): string {
  const outcome = spawnSync("git", ["-C", root, ...args], { encoding: "utf8" });
  if (outcome.status !== 0) throw new Error(String(outcome.stderr));
  return String(outcome.stdout).trim();
}

function repository() {
  const root = mkdtempSync(join(tmpdir(), "renown-source-tx-"));
  roots.push(root);
  git(root, "init", "-q");
  git(root, "config", "user.name", "Human");
  git(root, "config", "user.email", "human@example.test");
  mkdirSync(join(root, ".renown"), { recursive: true });
  const lock = Buffer.from('{"schema":"lock"}\n');
  const source = Buffer.from("{<Human 🙂.>}\r\n");
  writeFileSync(join(root, ".renown", "lock.json"), lock);
  writeFileSync(join(root, "notes.rn"), source);
  writeFileSync(join(root, "unrelated.txt"), "base\n");
  git(root, "add", ".");
  git(root, "commit", "-qm", "baseline");
  return { root, lock, source, head: git(root, "rev-parse", "HEAD") };
}

function request(fixture: ReturnType<typeof repository>, fault?: (point: "journal" | "first-write" | "all-writes" | "commit") => void) {
  const inserted = Buffer.from("{<Machine. ^machine-provenance1>}\n");
  return {
    corpusRoot: fixture.root,
    baselineHead: fixture.head,
    lockPath: ".renown/lock.json",
    lockSha256: sha256(fixture.lock),
    writes: [
      { path: "notes.rn", bytes: Buffer.concat([fixture.source, inserted]) },
      { path: ".renown/provenance/1.json", bytes: Buffer.from('{"schemaVersion":"renown/machine-provenance@1","records":[]}\n') },
    ],
    message: "chore(renown): publish approved insertion\n\nRenown-Meta: {}\n",
    authorName: "Renown Machine",
    authorEmail: "renown-machine@localhost",
    timestamp: "2026-08-18T12:00:00.000Z",
    fault,
  } as const;
}

describe("shared repository transaction coordinator", () => {
  test("hook-free plumbing atomically commits source plus provenance and preserves unrelated staging", () => {
    const fixture = repository();
    writeFileSync(join(fixture.root, "unrelated.txt"), "staged\n");
    git(fixture.root, "add", "unrelated.txt");
    mkdirSync(join(fixture.root, ".git", "hooks"), { recursive: true });
    writeFileSync(join(fixture.root, ".git", "hooks", "pre-commit"), "#!/bin/sh\nexit 99\n", { mode: 0o755 });
    const lockBefore = readFileSync(join(fixture.root, ".renown", "lock.json"));
    const outcome = runSourcePublication(request(fixture));
    expect(outcome.ok).toBe(true);
    expect(readFileSync(join(fixture.root, ".renown", "lock.json"))).toEqual(lockBefore);
    expect(git(fixture.root, "diff", "--cached", "--name-only")).toBe("unrelated.txt");
    expect(git(fixture.root, "show", "--pretty=format:", "--name-only", "HEAD").split("\n").sort()).toEqual([
      ".renown/provenance/1.json", "notes.rn",
    ]);
    expect(git(fixture.root, "show", "-s", "--format=%an <%ae>", "HEAD")).toBe("Renown Machine <renown-machine@localhost>");
    expect(git(fixture.root, "config", "user.name")).toBe("Human");
  });

  test("every pre-commit crash point restores exact original bytes", () => {
    for (const point of ["journal", "first-write", "all-writes"] as const) {
      const fixture = repository();
      const outcome = runSourcePublication(request(fixture, (at) => { if (at === point) throw new Error(`crash:${point}`); }));
      expect(outcome).toMatchObject({ ok: false, code: "TX_ROLLBACK" });
      expect(readFileSync(join(fixture.root, "notes.rn"))).toEqual(fixture.source);
      expect(git(fixture.root, "rev-parse", "HEAD")).toBe(fixture.head);
      expect(recoverSourcePublication(fixture.root)).toEqual({ recovered: false, action: "none" });
    }
  });

  test("a crash after HEAD CAS is completed by hash-proven recovery", () => {
    const fixture = repository();
    const outcome = runSourcePublication(request(fixture, (at) => { if (at === "commit") throw new Error("crash:commit"); }));
    expect(outcome).toMatchObject({ ok: false, code: "TX_RECOVERY" });
    expect(git(fixture.root, "rev-parse", "HEAD")).not.toBe(fixture.head);
    expect(recoverSourcePublication(fixture.root)).toEqual({ recovered: true, action: "finished" });
    expect(git(fixture.root, "status", "--short")).toBe("");
  });

  test("stale HEAD, lock mutation, and dirty source all fail before overwrite", () => {
    const stale = repository();
    writeFileSync(join(stale.root, "new.txt"), "new\n");
    git(stale.root, "add", "new.txt");
    git(stale.root, "commit", "-qm", "advance");
    expect(runSourcePublication(request(stale))).toMatchObject({ ok: false, code: "TX_STALE" });

    const lock = repository();
    writeFileSync(join(lock.root, ".renown", "lock.json"), "changed\n");
    expect(runSourcePublication(request(lock))).toMatchObject({ ok: false, code: "TX_LOCK" });

    const dirty = repository();
    writeFileSync(join(dirty.root, "notes.rn"), "{<User edit.>}\n");
    expect(runSourcePublication(request(dirty))).toMatchObject({ ok: false, code: "TX_DIRTY" });
    expect(readFileSync(join(dirty.root, "notes.rn"), "utf8")).toBe("{<User edit.>}\n");
  });
});
