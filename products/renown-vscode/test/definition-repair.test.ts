import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { ensureCanonicalDefinitionCards } from "../src/definition-repair.js";
import { writeDefinition } from "../src/registry-write.js";

const FIXTURE = new URL("../../../conformance/fixtures/renown-r3/corpus/", import.meta.url).pathname;

function git(root: string, ...args: string[]): string {
  const outcome = spawnSync("git", ["-C", root, ...args], { encoding: "utf8" });
  if (outcome.status !== 0) throw new Error(String(outcome.stderr));
  return String(outcome.stdout).trim();
}

function repository(identity = true): string {
  const root = mkdtempSync(join(tmpdir(), "renown-definition-repair-"));
  cpSync(FIXTURE, root, { recursive: true });
  const registryPath = join(root, "renown-registry.json");
  const registry = JSON.parse(readFileSync(registryPath, "utf8")) as Record<string, any>;
  registry.entities.custom = { card: "definitions/custom-card.rn" };
  writeFileSync(registryPath, `${JSON.stringify(registry, null, 2)}\n`);
  git(root, "init", "-q");
  git(root, "config", "user.name", "Human Author");
  git(root, "config", "user.email", "human@example.test");
  writeFileSync(join(root, "unrelated.txt"), "base\n");
  git(root, "add", ".");
  git(root, "commit", "-qm", "baseline");
  if (!identity) {
    git(root, "config", "user.name", "");
    git(root, "config", "user.email", "");
  }
  return root;
}

test("mixed tag-only, new, proposition, and custom-path obligations land in one idempotent commit", () => {
  const root = repository();
  const beforeBytes = readFileSync(join(root, "renown-registry.json"), "utf8");
  const before = JSON.parse(beforeBytes) as Record<string, any>;
  const tagBlock = /  "tags": \{[\s\S]*?\n  \},\n  "entities"/.exec(beforeBytes)?.[0];
  writeFileSync(join(root, "unrelated.txt"), "staged user work\n");
  git(root, "add", "unrelated.txt");
  const baseline = git(root, "rev-parse", "HEAD");
  const outcome = ensureCanonicalDefinitionCards(root, [
    { handle: "scope-narrowed" }, { handle: "new-topic" }, { handle: "prop_claim" }, { handle: "custom" },
  ]);
  expect(outcome.ok).toBe(true);
  if (!outcome.ok) return;
  expect(outcome.changed).toBe(true);
  expect(git(root, "rev-list", "--count", `${baseline}..HEAD`)).toBe("1");
  expect(git(root, "diff", "--cached", "--name-only")).toBe("unrelated.txt");
  const afterBytes = readFileSync(join(root, "renown-registry.json"), "utf8");
  const after = JSON.parse(afterBytes) as Record<string, any>;
  expect(JSON.stringify(after.tags)).toBe(JSON.stringify(before.tags));
  expect(tagBlock === undefined ? false : afterBytes.includes(tagBlock)).toBe(true);
  expect(after.entities["scope-narrowed"].card).toBe("entities/scope-narrowed.rn");
  expect(after.propositions.prop_claim.card).toBe("entities/prop_claim.rn");
  for (const path of ["entities/scope-narrowed.rn", "entities/new-topic.rn", "entities/prop_claim.rn", "definitions/custom-card.rn"]) {
    expect(readFileSync(join(root, path), "utf8").endsWith("\nundefined\n")).toBe(true);
  }
  const head = git(root, "rev-parse", "HEAD");
  const again = ensureCanonicalDefinitionCards(root, [
    { handle: "scope-narrowed" }, { handle: "new-topic" }, { handle: "prop_claim" }, { handle: "custom" },
  ]);
  expect(again.ok && !again.changed).toBe(true);
  expect(git(root, "rev-parse", "HEAD")).toBe(head);
});

test("a conflicting file blocks the whole batch without adopting or changing registry/lock", () => {
  const root = repository();
  mkdirSync(join(root, "entities"), { recursive: true });
  writeFileSync(join(root, "entities", "collision.rn"), "user-owned\n");
  const registry = readFileSync(join(root, "renown-registry.json"), "utf8");
  const lockPath = join(root, ".renown", "lock.json");
  const lock = existsSync(lockPath) ? readFileSync(lockPath, "utf8") : null;
  const outcome = ensureCanonicalDefinitionCards(root, [{ handle: "safe-one" }, { handle: "collision" }]);
  expect(outcome.ok).toBe(false);
  if (!outcome.ok) expect(outcome.handles).toEqual(["collision"]);
  expect(readFileSync(join(root, "renown-registry.json"), "utf8")).toBe(registry);
  expect(existsSync(join(root, "entities", "safe-one.rn"))).toBe(false);
  expect(existsSync(lockPath) ? readFileSync(lockPath, "utf8") : null).toBe(lock);
  expect(readFileSync(join(root, "entities", "collision.rn"), "utf8")).toBe("user-owned\n");
});

test("missing identity and a failing hook leave every requested card and registry byte unchanged", () => {
  const noIdentity = repository(false);
  const beforeIdentity = readFileSync(join(noIdentity, "renown-registry.json"), "utf8");
  const identityOutcome = ensureCanonicalDefinitionCards(noIdentity, [{ handle: "one" }, { handle: "two" }]);
  expect(identityOutcome.ok).toBe(false);
  expect(readFileSync(join(noIdentity, "renown-registry.json"), "utf8")).toBe(beforeIdentity);
  expect(existsSync(join(noIdentity, "entities", "one.rn"))).toBe(false);

  const hooked = repository();
  const beforeHook = readFileSync(join(hooked, "renown-registry.json"), "utf8");
  const hook = join(hooked, ".git", "hooks", "pre-commit");
  writeFileSync(hook, "#!/bin/sh\nexit 1\n");
  chmodSync(hook, 0o755);
  const hookOutcome = ensureCanonicalDefinitionCards(hooked, [{ handle: "one" }, { handle: "two" }]);
  expect(hookOutcome.ok).toBe(false);
  expect(readFileSync(join(hooked, "renown-registry.json"), "utf8")).toBe(beforeHook);
  expect(existsSync(join(hooked, "entities", "one.rn"))).toBe(false);
  expect(existsSync(join(hooked, "entities", "two.rn"))).toBe(false);
});

test("an inline missing meaning creates ordinary, typed, proposition, and custom-path def-v1 cards in one commit each", () => {
  const root = repository();
  for (const [handle, path] of [
    ["ordinary", "entities/ordinary.rn"],
    ["scope-narrowed", "entities/scope-narrowed.rn"],
    ["prop_inline", "entities/prop_inline.rn"],
    ["custom", "definitions/custom-card.rn"],
  ] as const) {
    const baseline = git(root, "rev-parse", "HEAD");
    const outcome = writeDefinition(root, handle, `Meaning for ${handle}.`);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) continue;
    expect(outcome.version).toBe(1);
    expect(git(root, "rev-list", "--count", `${baseline}..HEAD`)).toBe("1");
    expect(readFileSync(join(root, path), "utf8")).toContain(`{<Meaning for ${handle}. ^def-v1(active)>}`);
  }
  const registry = JSON.parse(readFileSync(join(root, "renown-registry.json"), "utf8")) as Record<string, any>;
  expect(registry.entities["scope-narrowed"].card).toBe("entities/scope-narrowed.rn");
  expect(registry.propositions.prop_inline.card).toBe("entities/prop_inline.rn");
  expect(registry.entities.custom.card).toBe("definitions/custom-card.rn");
});
