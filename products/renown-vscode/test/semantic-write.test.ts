import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { recoverSemanticTransaction, runSemanticWrite } from "../src/semantic-write.js";

function git(root: string, ...args: string[]): string {
  const outcome = spawnSync("git", ["-C", root, ...args], { encoding: "utf8" });
  if (outcome.status !== 0) throw new Error(String(outcome.stderr));
  return String(outcome.stdout).trim();
}

test("semantic writes commit registry/card/lock atomically without consuming unrelated staging", () => {
  const root = mkdtempSync(join(tmpdir(), "renown-semantic-v4-"));
  git(root, "init", "-q");
  git(root, "config", "user.name", "Human Author");
  git(root, "config", "user.email", "human@example.test");
  const original = { schemaVersion: "renown/registry@2", dimensions: {}, tags: {} };
  writeFileSync(join(root, "renown-registry.json"), `${JSON.stringify(original, null, 2)}\n`);
  writeFileSync(join(root, "unrelated.txt"), "base\n");
  git(root, "add", "renown-registry.json", "unrelated.txt");
  git(root, "commit", "-qm", "baseline");
  writeFileSync(join(root, "unrelated.txt"), "staged user work\n");
  git(root, "add", "unrelated.txt");

  const next = { ...original, entities: { topic: { card: "entities/topic.rn" } } };
  const outcome = runSemanticWrite(root, {
    operation: "test-register",
    subject: "chore(renown): register topic",
    writes: [
      { path: "entities/topic.rn", contents: "# topic\n\nCurrent definition:\n\nundefined\n", role: "card" },
      { path: "renown-registry.json", contents: `${JSON.stringify(next, null, 2)}\n`, role: "registry" },
    ],
  });
  expect(outcome.ok).toBe(true);
  expect(git(root, "diff", "--cached", "--name-only")).toBe("unrelated.txt");
  const committed = git(root, "show", "--pretty=format:", "--name-only", "HEAD").split("\n").filter(Boolean).sort();
  expect(committed).toEqual([".renown/lock.json", "entities/topic.rn", "renown-registry.json"]);
  expect(git(root, "show", "-s", "--format=%an <%ae>", "HEAD")).toBe("Renown Bot <renown-bot@localhost>");
  expect(git(root, "show", "-s", "--format=%cn <%ce>", "HEAD")).toBe("Human Author <human@example.test>");
  expect(JSON.parse(readFileSync(join(root, ".renown", "lock.json"), "utf8")).schema).toBe("renown-lock/1");
});

test("a malformed recovery journal blocks safely instead of throwing or publishing", () => {
  const root = mkdtempSync(join(tmpdir(), "renown-semantic-journal-v4-"));
  git(root, "init", "-q");
  git(root, "config", "user.name", "Human Author");
  git(root, "config", "user.email", "human@example.test");
  writeFileSync(join(root, "renown-registry.json"), '{"schemaVersion":"renown/registry@2","dimensions":{},"tags":{}}\n');
  git(root, "add", "renown-registry.json");
  git(root, "commit", "-qm", "baseline");
  const privateRoot = join(root, ".git", "renown");
  mkdirSync(privateRoot, { recursive: true });
  writeFileSync(join(privateRoot, "semantic-journal.json"), '{"schema":"renown-semantic-journal/1","corpusRoot":"/outside"}\n');

  expect(recoverSemanticTransaction(root)).toEqual({ recovered: false, action: "blocked" });
  const outcome = runSemanticWrite(root, {
    operation: "must-not-run",
    subject: "chore(renown): blocked",
    writes: [{ path: "renown-registry.json", contents: '{"schemaVersion":"renown/registry@2","dimensions":{},"tags":{}}\n', role: "registry" }],
  });
  expect(outcome.ok).toBe(false);
  if (!outcome.ok) expect(outcome.reason).toBe("busy");
  expect(existsSync(join(privateRoot, "semantic-journal.json"))).toBe(true);
});

test("a failing commit hook restores every semantic target", () => {
  const root = mkdtempSync(join(tmpdir(), "renown-semantic-hook-v4-"));
  git(root, "init", "-q");
  git(root, "config", "user.name", "Human Author");
  git(root, "config", "user.email", "human@example.test");
  const original = '{"schemaVersion":"renown/registry@2","dimensions":{},"tags":{}}\n';
  writeFileSync(join(root, "renown-registry.json"), original);
  git(root, "add", "renown-registry.json");
  git(root, "commit", "-qm", "baseline");
  const hook = join(root, ".git", "hooks", "pre-commit");
  writeFileSync(hook, "#!/bin/sh\nexit 1\n");
  chmodSync(hook, 0o755);

  const next = '{"schemaVersion":"renown/registry@2","dimensions":{},"tags":{},"entities":{"topic":{"card":"entities/topic.rn"}}}\n';
  const outcome = runSemanticWrite(root, {
    operation: "hook-failure",
    subject: "chore(renown): register topic",
    writes: [
      { path: "entities/topic.rn", contents: "# topic\n\nCurrent definition:\n\nundefined\n", role: "card" },
      { path: "renown-registry.json", contents: next, role: "registry" },
    ],
  });
  expect(outcome.ok).toBe(false);
  expect(readFileSync(join(root, "renown-registry.json"), "utf8")).toBe(original);
  expect(existsSync(join(root, "entities", "topic.rn"))).toBe(false);
  expect(existsSync(join(root, ".renown", "lock.json"))).toBe(false);
  expect(git(root, "status", "--porcelain")).toBe("");
});

test("an existing untracked lock is a dirty target and is never overwritten", () => {
  const root = mkdtempSync(join(tmpdir(), "renown-semantic-untracked-lock-v4-"));
  git(root, "init", "-q");
  git(root, "config", "user.name", "Human Author");
  git(root, "config", "user.email", "human@example.test");
  const registry = '{"schemaVersion":"renown/registry@2","dimensions":{},"tags":{}}\n';
  writeFileSync(join(root, "renown-registry.json"), registry);
  git(root, "add", "renown-registry.json");
  git(root, "commit", "-qm", "baseline");
  mkdirSync(join(root, ".renown"), { recursive: true });
  writeFileSync(join(root, ".renown", "lock.json"), "user-owned-untracked\n");
  const outcome = runSemanticWrite(root, {
    operation: "must-not-overwrite",
    subject: "chore(renown): no overwrite",
    writes: [{ path: "renown-registry.json", contents: registry, role: "registry" }],
  });
  expect(outcome.ok).toBe(false);
  if (!outcome.ok) expect(outcome.reason).toBe("dirty-target");
  expect(readFileSync(join(root, ".renown", "lock.json"), "utf8")).toBe("user-owned-untracked\n");
});
