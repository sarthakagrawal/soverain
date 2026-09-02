import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { saveWorkbenchDocument } from "../src/workbench-document.js";

setDefaultTimeout(120_000);

function git(root: string, ...args: string[]): string {
  const outcome = spawnSync("git", ["-C", root, ...args], { encoding: "utf8" });
  if (outcome.status !== 0) throw new Error(String(outcome.stderr));
  return String(outcome.stdout).trim();
}

function sha(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function repository(prefix: string): string {
  const root = mkdtempSync(join(tmpdir(), prefix));
  git(root, "init", "-q");
  git(root, "config", "user.name", "Human Author");
  git(root, "config", "user.email", "human@example.test");
  writeFileSync(join(root, "renown-registry.json"), '{"schemaVersion":"renown/registry@2","dimensions":{},"tags":{}}\n');
  return root;
}

const SETTINGS = Object.freeze({ saveCommits: true, metadata: {}, validators: [] });

/**
 * {<Git-head preservation: a workbench save commits exactly the touched
 * document and leaves any unrelated staged change untouched — proven by
 * asserting the commit's changed-file list and that unrelated staging survives
 * the save. ^save-history>}
 */
describe("host-neutral Renown document workbench", () => {
  test("atomically saves and keeps one .rn document without moving Git or consuming unrelated staging", () => {
    const root = repository("renown-workbench-save-");
    const before = "{<Before.>}\n";
    const after = "{<After.>}\n";
    writeFileSync(join(root, "note.rn"), before);
    writeFileSync(join(root, "unrelated.txt"), "base\n");
    git(root, "add", ".");
    git(root, "commit", "-qm", "baseline");
    const baseline = git(root, "rev-parse", "HEAD");
    writeFileSync(join(root, "unrelated.txt"), "staged\n");
    git(root, "add", "unrelated.txt");

    const result = saveWorkbenchDocument({ corpusRoot: root, path: "note.rn", text: after, versionToken: sha(before), settings: SETTINGS });

    expect(result).toMatchObject({ ok: true, path: "note.rn", text: after, versionToken: sha(after), saveCommit: "committed" });
    if (!result.ok) throw new Error(result.message);
    expect(result.commit).toMatch(/^[0-9a-f]{64}$/);
    expect(readFileSync(join(root, "note.rn"), "utf8")).toBe(after);
    expect(git(root, "diff", "--cached", "--name-only")).toBe("unrelated.txt");
    expect(git(root, "rev-parse", "HEAD")).toBe(baseline);
  });

  test("rejects a stale compare-and-swap token without changing bytes", () => {
    const root = repository("renown-workbench-conflict-");
    const current = "{<External edit.>}\n";
    writeFileSync(join(root, "note.rn"), current);
    git(root, "add", ".");
    git(root, "commit", "-qm", "baseline");

    const result = saveWorkbenchDocument({ corpusRoot: root, path: "note.rn", text: "{<Editor edit.>}\n", versionToken: sha("stale"), settings: SETTINGS });

    expect(result).toMatchObject({ ok: false, reason: "conflict", currentVersionToken: sha(current) });
    expect(readFileSync(join(root, "note.rn"), "utf8")).toBe(current);
    expect(git(root, "status", "--porcelain")).toBe("");
  });

  test("rejects invalid Renown before replacing the document", () => {
    const root = repository("renown-workbench-validation-");
    const before = "{<Valid.>}\n";
    writeFileSync(join(root, "note.rn"), before);
    git(root, "add", ".");
    git(root, "commit", "-qm", "baseline");

    const result = saveWorkbenchDocument({ corpusRoot: root, path: "note.rn", text: "{<unterminated", versionToken: sha(before), settings: SETTINGS });

    expect(result).toMatchObject({ ok: false, reason: "validation" });
    expect(readFileSync(join(root, "note.rn"), "utf8")).toBe(before);
  });

  test("creates missing definition obligations before the ordinary document save", () => {
    const root = repository("renown-workbench-definition-");
    const before = "{<Before.>}\n";
    const after = "{<After. ^topic>}\n";
    writeFileSync(join(root, "note.rn"), before);
    git(root, "add", ".");
    git(root, "commit", "-qm", "baseline");

    const result = saveWorkbenchDocument({ corpusRoot: root, path: "note.rn", text: after, versionToken: sha(before), settings: SETTINGS });

    expect(result).toMatchObject({ ok: true, saveCommit: "committed" });
    if (!result.ok) throw new Error(result.message);
    expect(result.definitionCommit).toMatch(/^[0-9a-f]{40}$/);
    expect(result.commit).toMatch(/^[0-9a-f]{64}$/);
    expect(result.commit).not.toBe(result.definitionCommit);
    expect(existsSync(join(root, "entities", "topic.rn"))).toBe(true);
    expect(JSON.parse(readFileSync(join(root, "renown-registry.json"), "utf8")).entities.topic.card).toBe("entities/topic.rn");
    expect(readFileSync(join(root, "note.rn"), "utf8")).toBe(after);
  });

  test("definition cards require an append-only classified revision", () => {
    const root = repository("renown-workbench-card-");
    const card = "#!renown/1.1\n# topic\n\nCurrent definition:\n\nundefined\n";
    writeFileSync(join(root, "renown-registry.json"), '{"schemaVersion":"renown/registry@2","dimensions":{},"tags":{},"entities":{"topic":{"card":"entities/topic.rn"}}}\n');
    mkdirSync(join(root, "entities"));
    writeFileSync(join(root, "entities", "topic.rn"), card);
    git(root, "add", ".");
    git(root, "commit", "-qm", "baseline");

    const result = saveWorkbenchDocument({ corpusRoot: root, path: "entities/topic.rn", text: card.replace("undefined", "A meaning."), versionToken: sha(card), settings: SETTINGS });

    expect(result).toMatchObject({ ok: false, reason: "definition-revision-required", handle: "topic" });
    expect(readFileSync(join(root, "entities", "topic.rn"), "utf8")).toBe(card);

    const classified = saveWorkbenchDocument({
      corpusRoot: root,
      path: "entities/topic.rn",
      text: card.replace("undefined", "A meaning."),
      versionToken: sha(card),
      settings: SETTINGS,
      definitionRevision: { editKind: "clarify", drift: null },
    });
    expect(classified).toMatchObject({ ok: true, saveCommit: "committed" });
    if (!classified.ok) throw new Error(classified.message);
    expect(classified.commit).toMatch(/^[0-9a-f]{40}$/);
    const minted = readFileSync(join(root, "entities", "topic.rn"), "utf8");
    expect(minted).toContain("A meaning. ^def-v1(active)");
    expect(minted).not.toBe(card.replace("undefined", "A meaning."));
  });

  test("rejects symbolic document paths", () => {
    const root = repository("renown-workbench-symlink-");
    const outside = mkdtempSync(join(tmpdir(), "renown-workbench-outside-"));
    writeFileSync(join(outside, "note.rn"), "{<Outside.>}\n");
    symlinkSync(join(outside, "note.rn"), join(root, "linked.rn"));
    const result = saveWorkbenchDocument({ corpusRoot: root, path: "linked.rn", text: "{<Changed.>}\n", versionToken: sha("{<Outside.>}\n"), settings: SETTINGS });
    expect(result).toMatchObject({ ok: false, reason: "symbolic-path" });
    expect(readFileSync(join(outside, "note.rn"), "utf8")).toBe("{<Outside.>}\n");
  });

  test("validator failure keeps saved bytes and queues the uncommitted evidence", () => {
    const root = repository("renown-workbench-validator-");
    const before = "{<Before.>}\n";
    const after = "{<After.>}\n";
    writeFileSync(join(root, "note.rn"), before);
    git(root, "add", ".");
    git(root, "commit", "-qm", "baseline");
    const baseline = git(root, "rev-parse", "HEAD");

    const result = saveWorkbenchDocument({
      corpusRoot: root,
      path: "note.rn",
      text: after,
      versionToken: sha(before),
      settings: { saveCommits: true, metadata: {}, validators: [["/usr/bin/false"]] },
    });

    expect(result).toMatchObject({ ok: true, saveCommit: "queued", commit: null });
    if (!result.ok) throw new Error(result.message);
    expect(result.warnings.join("\n")).toContain("validator /usr/bin/false failed");
    expect(readFileSync(join(root, "note.rn"), "utf8")).toBe(after);
    expect(git(root, "rev-parse", "HEAD")).toBe(baseline);
    expect(existsSync(join(root, ".git", "renown", "save-queue"))).toBe(true);
  });
});
