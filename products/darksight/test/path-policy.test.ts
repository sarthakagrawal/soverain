import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import {
  creatablePathWithin,
  existingFileWithin,
  existingPathWithin,
  openCorpusRoot,
  resolveCorpusInput,
} from "../src/service/path-policy.js";
import { DarksightRequestError } from "../src/service/protocol.js";

function corpus(prefix = "darksight-path-"): string {
  const root = mkdtempSync(join(tmpdir(), prefix));
  mkdirSync(join(root, "notes"));
  writeFileSync(join(root, "notes", "one.rn"), "{<one ^idea>}\n");
  return root;
}

function requestError(operation: () => unknown): DarksightRequestError {
  try {
    operation();
  } catch (error) {
    expect(error).toBeInstanceOf(DarksightRequestError);
    return error as DarksightRequestError;
  }
  throw new Error("Expected a DarksightRequestError");
}

describe("Darksight corpus path policy", () => {
  test("allows regular existing and creatable paths inside the corpus", () => {
    const root = openCorpusRoot(corpus());
    expect(existingPathWithin(root, "notes/one.rn")).toBe(join(root, "notes", "one.rn"));
    expect(existingFileWithin(root, "notes/one.rn")).toBe(join(root, "notes", "one.rn"));
    expect(creatablePathWithin(root, "notes/two.rnd")).toBe(join(root, "notes", "two.rnd"));

    mkdirSync(join(root, "..notes"));
    writeFileSync(join(root, "..notes", "valid.rn"), "{<valid ^idea>}\n");
    expect(existingFileWithin(root, "..notes/valid.rn")).toBe(join(root, "..notes", "valid.rn"));
  });

  test("expands only current-user home paths and preserves spaces", () => {
    const fakeHome = mkdtempSync(join(tmpdir(), "darksight-home-"));
    const named = join(fakeHome, "svrn-sarthak");
    const spaced = join(fakeHome, "research corpus");
    const repeatedSeparator = join(fakeHome, "nested");
    mkdirSync(named);
    mkdirSync(spaced);
    mkdirSync(repeatedSeparator);

    expect(resolveCorpusInput("~", fakeHome)).toBe(resolve(fakeHome));
    expect(openCorpusRoot("~/svrn-sarthak", { homeDirectory: fakeHome })).toBe(realpathSync(named));
    expect(openCorpusRoot("~/svrn-sarthak", { homeDirectory: fakeHome, allowedRoots: [named] })).toBe(realpathSync(named));
    expect(openCorpusRoot("~/research corpus", { homeDirectory: fakeHome })).toBe(realpathSync(spaced));
    expect(openCorpusRoot("~//nested", { homeDirectory: fakeHome })).toBe(realpathSync(repeatedSeparator));
  });

  test("rejects ambiguous or shell-dependent corpus spellings", () => {
    for (const input of ["relative/corpus", "~another/corpus", "$HOME/corpus", "${HOME}/corpus", "   ", "bad\0path"]) {
      expect(requestError(() => resolveCorpusInput(input)).code).toBe(-32602);
    }
  });

  test("reports missing, non-directory, and symbolic corpus roots with stable codes", () => {
    const root = corpus();
    const file = join(root, "notes", "one.rn");
    const alias = join(tmpdir(), `darksight-root-link-${crypto.randomUUID()}`);
    symlinkSync(root, alias);

    expect(requestError(() => openCorpusRoot(join(root, "missing"))).code).toBe(-32001);
    expect(requestError(() => openCorpusRoot(file)).code).toBe(-32001);
    expect(requestError(() => openCorpusRoot(alias)).code).toBe(-32003);
  });

  test("enforces canonical allowed roots for untrusted hosts", () => {
    const workspace = corpus("darksight-workspace-");
    const secondWorkspace = corpus("darksight-workspace-two-");
    const outside = corpus("darksight-outside-");
    const nested = join(workspace, "notes");

    expect(openCorpusRoot(nested, { allowedRoots: [workspace] })).toBe(realpathSync(nested));
    expect(openCorpusRoot(outside, { allowedRoots: [workspace, secondWorkspace, outside] })).toBe(realpathSync(outside));
    expect(requestError(() => openCorpusRoot(outside, { allowedRoots: [workspace, secondWorkspace] })).code).toBe(-32002);
    expect(requestError(() => openCorpusRoot(workspace, { allowedRoots: [] })).code).toBe(-32002);

    const workspaceAlias = join(tmpdir(), `darksight-workspace-link-${crypto.randomUUID()}`);
    symlinkSync(workspace, workspaceAlias);
    expect(openCorpusRoot(nested, { allowedRoots: [workspaceAlias] })).toBe(realpathSync(nested));

    symlinkSync(outside, join(workspace, "bridge"));
    expect(requestError(() => openCorpusRoot(join(workspace, "bridge", "notes"), { allowedRoots: [workspace] })).code).toBe(-32002);
  });

  test("keeps member paths corpus-relative and rejects traversal, symbolic components, and wrong kinds", () => {
    const root = openCorpusRoot(corpus());
    mkdirSync(join(root, "~"));
    writeFileSync(join(root, "~", "literal.rn"), "{<literal ^idea>}\n");
    expect(existingFileWithin(root, "~/literal.rn")).toBe(join(root, "~", "literal.rn"));

    expect(requestError(() => existingPathWithin(root, "../outside")).code).toBe(-32002);
    expect(requestError(() => existingFileWithin(root, "notes")).code).toBe(-32004);
    expect(requestError(() => existingFileWithin(root, "notes/missing.rn")).code).toBe(-32004);

    symlinkSync(tmpdir(), join(root, "notes", "elsewhere"));
    expect(requestError(() => creatablePathWithin(root, "notes/elsewhere/escape.rnd")).code).toBe(-32003);

    writeFileSync(join(root, "blocker"), "not a directory");
    expect(requestError(() => creatablePathWithin(root, "blocker/child.rnd")).code).toBe(-32004);
  });
});
