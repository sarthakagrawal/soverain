import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { spawnSync } from "node:child_process";

import { openLibrary, systemGitRunner, type Library } from "@soverain/writ-core";
import * as M from "../src/index.js";

const roots: string[] = [];

function git(root: string, ...args: string[]): string {
  const result = spawnSync("git", args, { cwd: root, encoding: "utf8" });
  if (result.status !== 0) throw new Error(result.stderr);
  return result.stdout.trim();
}

function library(files: Readonly<Record<string, string>>): Library {
  const root = mkdtempSync(join(tmpdir(), "writ-renown-"));
  roots.push(root);
  git(root, "init", "-b", "main");
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  git(root, "add", "-A");
  git(root, "-c", "user.name=test", "-c", "user.email=test@example.invalid", "-c", "commit.gpgsign=false", "commit", "-m", "seed");
  const opened = openLibrary(root, systemGitRunner);
  if (!opened.ok) throw new Error(JSON.stringify(opened.errors));
  return opened.library;
}

function commit(root: string, path: string, content: string): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), content);
  git(root, "add", "--", path);
  git(root, "-c", "user.name=test", "-c", "user.email=test@example.invalid", "-c", "commit.gpgsign=false", "commit", "-m", "update");
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("writ/renown-read@1", () => {
  test("exact paths and a fixed rag query return committed disjoint sequence bytes with a receipt", () => {
    const lib = library({
      "notes.rn": "{<Human one ^allowed>}\n{<Other two ^other>}\n",
      "secret.rn": "{<Never selected ^allowed>}\n",
    });
    const outcome = M.selectRenownRead(lib, { paths: ["notes.rn"], query: { op: "rag", name: "allowed" } });
    if (!outcome.ok) throw new Error(JSON.stringify(outcome.errors));
    expect(outcome.fragments.map((entry) => entry.content)).toEqual(["{<Human one ^allowed>}"]);
    expect(outcome.fragments[0]!.path).toBe("notes.rn");
    expect(outcome.fragments[0]!.content).not.toContain("Never selected");
    expect(outcome.receipt.schemaVersion).toBe("writ/renown-read@1");
    expect(outcome.receipt.head).toBe(git(lib.root, "rev-parse", "HEAD"));
    expect(outcome.receipt.digest).toMatch(/^[0-9a-f]{64}$/);
    expect(outcome.receipt.fragments[0]!.contentSha256).toBe(outcome.fragments[0]!.contentSha256);
  });

  test("working-tree edits are invisible and a new commit updates the live query", () => {
    const lib = library({ "notes.rn": "{<First ^allowed>}\n" });
    const selection = { paths: ["notes.rn"], query: { op: "rag", name: "allowed" } as const };
    const before = M.selectRenownRead(lib, selection);
    if (!before.ok) throw new Error(JSON.stringify(before.errors));
    writeFileSync(join(lib.root, "notes.rn"), "{<Uncommitted ^allowed>}\n");
    const dirty = M.selectRenownRead(lib, selection);
    if (!dirty.ok) throw new Error(JSON.stringify(dirty.errors));
    expect(dirty.receipt.digest).toBe(before.receipt.digest);
    expect(dirty.fragments[0]!.content).toBe("{<First ^allowed>}");

    commit(lib.root, "notes.rn", "{<First ^allowed>}\n{<Second ^allowed>}\n");
    const after = M.selectRenownRead(lib, selection);
    if (!after.ok) throw new Error(JSON.stringify(after.errors));
    expect(after.fragments.map((entry) => entry.content)).toEqual(["{<First ^allowed>}", "{<Second ^allowed>}"]);
    expect(after.receipt.digest).not.toBe(before.receipt.digest);
  });

  test("overlapping nested matches and non-exact paths fail closed", () => {
    const lib = library({ "notes.rn": "{<outer ^topic {<inner ^topic>}>}\n" });
    expect(M.selectRenownRead(lib, { paths: ["notes.rn"], query: { op: "rag", name: "topic" } })).toMatchObject({
      ok: false,
      errors: [{ code: "WRR005" }],
    });
    for (const path of ["../notes.rn", "/notes.rn", "*.rn", "notes.md"]) {
      expect(M.selectRenownRead(lib, { paths: [path], query: null })).toMatchObject({ ok: false, errors: [{ code: "WRR001" }] });
    }
  });

  test("hostile runtime values fail closed without throws or ignored query fields", () => {
    const lib = library({ "notes.rn": "{<Human ^allowed>}\n" });
    for (const selection of [
      null,
      { paths: [7], query: null },
      { paths: ["notes.rn"], query: { op: "rag", name: "allowed", ignored: true } },
      { paths: ["notes.rn"], query: { op: "all", terms: [] } },
    ]) {
      expect(() => M.selectRenownRead(lib, selection as never)).not.toThrow();
      expect(M.selectRenownRead(lib, selection as never)).toMatchObject({ ok: false });
    }
  });

  test("human vocabulary excludes every directly machine-provenanced sequence", () => {
    const lib = library({
      "notes.rn": "{<Human allowed ^topic>}\n{<Machine forbidden ^machine-provenance1>}\n",
    });
    const outcome = M.selectRenownRead(lib, { paths: ["notes.rn"], query: null });
    const vocabulary = M.humanVocabulary(outcome);
    expect(vocabulary).toContain("human");
    expect(vocabulary).toContain("allowed");
    expect(vocabulary).not.toContain("machine");
    expect(vocabulary).not.toContain("forbidden");
    expect(vocabulary).not.toContain("provenance");
  });

  test("the public adapter surface selects and receipts but never grants", () => {
    const names = Object.keys(M).sort();
    expect(names).toEqual(["humanVocabulary", "selectRenownRead"]);
    expect(names.join(" ")).not.toMatch(/allow|grant|permit|ground|authority/i);
  });
});
