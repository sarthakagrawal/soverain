/**
 * Red-phase suite for packages/writ-core/src/desk.ts
 * Contract: specs/contracts/m4-interfaces.rn §3 (desks are kernel Books;
 * pattern sugar; resource-only rules WR004; membership = HEAD, not the
 * working tree; the pinned fileAtom embedding; the §3.3 snapshot digest —
 * canonical JSON, digest field excluded; unborn desks are legal; desks never
 * grant). Normative: kernel-1.0.md §5.2 (Desk requires a Book),
 * authority-model-1.0.md §7 (snapshot consistency).
 *
 * Single subtask: 13 tests must pass.
 */
import { describe, test, expect } from "bun:test";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { encodeFormExprCanonical } from "@soverain/soverain-kernel";
import { initLibrary, systemGitRunner, type Library } from "../src/git.ts";
import * as M from "../src/desk.ts";

const sha256 = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex");
const rawGit = (cwd: string, ...args: string[]) => spawnSync("git", args, { cwd, encoding: "utf8" });

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`);
    return `{${entries.join(",")}}`;
  }
  return JSON.stringify(value);
}

function library(): Library {
  const root = mkdtempSync(join(tmpdir(), "writ-desk-"));
  const outcome = initLibrary(root, systemGitRunner);
  if (!outcome.ok) throw new Error("init failed");
  return outcome.library;
}

function commitFiles(root: string, files: Readonly<Record<string, string>>, message = "seed"): void {
  for (const [path, contents] of Object.entries(files)) {
    mkdirSync(join(root, path, ".."), { recursive: true });
    writeFileSync(join(root, path), contents);
  }
  rawGit(root, "add", "-A");
  rawGit(root, "-c", "user.name=t", "-c", "user.email=t@t.invalid", "-c", "commit.gpgsign=false", "commit", "-m", message);
}

const readmes = () => M.desk({ name: "readmes", pattern: "**/README.md", guidance: "Files of desk readmes." });

const okSnapshot = (lib: Library, definition: M.DeskDefinition): M.DeskSnapshot => {
  const outcome = M.snapshotDesk(lib, definition);
  if (!outcome.ok) throw new Error(`snapshot failed: ${JSON.stringify(outcome.errors)}`);
  return outcome.snapshot;
};

const codeOf = (fn: () => unknown): string | null => {
  try {
    fn();
    return null;
  } catch (error) {
    return (error as { code?: string }).code ?? null;
  }
};

describe("desk() construction (§3.1)", () => {
  test("single-pattern sugar compiles to glob('resource', p) inside a Book atom", () => {
    const definition = readmes();
    expect(definition.name).toBe("readmes");
    const book = definition.book as { op: string; value: { noun: string; rule: unknown; guidance: string } };
    expect(book.op).toBe("atom");
    expect(book.value.noun).toBe("readmes");
    expect(book.value.guidance).toBe("Files of desk readmes.");
    expect(book.value.rule).toEqual({ op: "glob", field: "resource", pattern: "**/README.md" } as never);
  });

  test("a pattern list compiles to any(glob…) preserving order", () => {
    const definition = M.desk({ name: "prose", pattern: ["docs/**", "**/*.md"], guidance: "Prose files." });
    const book = definition.book as { value: { rule: { op: string; rules: readonly { op: string; pattern: string }[] } } };
    expect(book.value.rule.op).toBe("any");
    expect(book.value.rule.rules.map((r) => r.pattern)).toEqual(["docs/**", "**/*.md"]);
  });

  test("exactly one of pattern|rule: both and neither are WR004", () => {
    expect(
      codeOf(() =>
        M.desk({ name: "x", pattern: "**", rule: { op: "always" } as never, guidance: "g." }),
      ),
    ).toBe("WR004");
    expect(codeOf(() => M.desk({ name: "x", guidance: "g." }))).toBe("WR004");
  });

  test("bad nouns, empty guidance, and rules off the resource field are WR004", () => {
    expect(codeOf(() => M.desk({ name: "Bad Name", pattern: "**", guidance: "g." }))).toBe("WR004");
    expect(codeOf(() => M.desk({ name: "fine", pattern: "**", guidance: "" }))).toBe("WR004");
    expect(
      codeOf(() =>
        M.desk({ name: "fine", rule: { op: "eq", field: "operation", value: "fs.read" } as never, guidance: "g." }),
      ),
    ).toBe("WR004");
  });

  test("deskDefinitionDigest is sha256 of the kernel canonical Book encoding", () => {
    const definition = readmes();
    expect(M.deskDefinitionDigest(definition)).toBe(sha256(encodeFormExprCanonical(definition.book as never)));
    expect(M.deskDefinitionDigest(definition)).toBe(M.deskDefinitionDigest(readmes()));
  });
});

describe("fileAtom — the pinned embedding (§3.2)", () => {
  test("embeds a blob exactly as pinned", () => {
    const atom = M.fileAtom("docs/README.md", "c".repeat(40)) as unknown as Record<string, unknown>;
    expect(atom.id).toBe("file:docs/README.md");
    expect(atom.process).toBe("writ");
    expect(atom.resource).toBe("docs/README.md");
    expect(atom.operation).toBe("exists");
    expect(atom.method).toBe("git");
    expect(atom.before).toBeNull();
    expect(atom.after).toBe("c".repeat(40));
    expect((atom.labels as { size: number }).size).toBe(0);
    expect((atom.evidence as { size: number }).size).toBe(0);
  });
});

describe("snapshotDesk — membership is HEAD, not the working tree (§3.2)", () => {
  test("members are the HEAD blobs the book admits, sorted by path, with their blob shas", () => {
    const lib = library();
    commitFiles(lib.root, {
      "README.md": "# root\n",
      "docs/README.md": "# docs\n",
      "src/app.ts": "export const app = 1;\n",
    });
    const snapshot = okSnapshot(lib, readmes());
    expect(snapshot.schemaVersion).toBe("writ/snapshot@1");
    expect(snapshot.desk).toBe("readmes");
    expect(snapshot.members.map((m) => m.path)).toEqual(["README.md", "docs/README.md"]);
    const expectedSha = rawGit(lib.root, "rev-parse", "HEAD:README.md").stdout.trim();
    expect(snapshot.members[0]!.blobSha).toBe(expectedSha);
    expect(snapshot.treeRef).toBe(rawGit(lib.root, "rev-parse", "HEAD^{tree}").stdout.trim());
  });

  test("working-tree edits and untracked files never enter the snapshot", () => {
    const lib = library();
    commitFiles(lib.root, { "README.md": "# committed\n" });
    const before = okSnapshot(lib, readmes());
    writeFileSync(join(lib.root, "README.md"), "# edited but uncommitted\n");
    mkdirSync(join(lib.root, "new"), { recursive: true });
    writeFileSync(join(lib.root, "new", "README.md"), "# untracked\n");
    const after = okSnapshot(lib, readmes());
    expect(after.digest).toBe(before.digest);
    expect(after.members.map((m) => m.path)).toEqual(["README.md"]);
  });

  test("an unborn HEAD is a legal empty desk", () => {
    const lib = library();
    const snapshot = okSnapshot(lib, readmes());
    expect(snapshot.treeRef).toBe("unborn");
    expect(snapshot.members).toEqual([] as never);
    expect(snapshot.digest).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("the snapshot digest (§3.3 — the M4 acceptance criterion)", () => {
  test("digest is sha256 of the canonical JSON with the digest field excluded", () => {
    const lib = library();
    commitFiles(lib.root, { "README.md": "# one\n" });
    const snapshot = okSnapshot(lib, readmes());
    const recomputed = sha256(
      canonicalJson({
        schemaVersion: snapshot.schemaVersion,
        desk: snapshot.desk,
        definitionDigest: snapshot.definitionDigest,
        treeRef: snapshot.treeRef,
        members: snapshot.members.map((m) => ({ path: m.path, blobSha: m.blobSha })),
      }),
    );
    expect(snapshot.digest).toBe(recomputed);
  });

  test("same tree + same definition ⇒ same digest across repos, clocks, and commit histories", () => {
    const a = library();
    const b = library();
    commitFiles(a.root, { "README.md": "# same\n", "docs/README.md": "# docs\n" });
    commitFiles(b.root, { "README.md": "# different first\n" }, "first");
    commitFiles(b.root, { "README.md": "# same\n", "docs/README.md": "# docs\n" }, "second");
    const snapA = okSnapshot(a, readmes());
    const snapB = okSnapshot(b, readmes());
    expect(snapA.treeRef).toBe(snapB.treeRef);
    expect(snapA.digest).toBe(snapB.digest);
  });

  test("changing one governed byte changes the digest", () => {
    const lib = library();
    commitFiles(lib.root, { "README.md": "# v1\n" });
    const before = okSnapshot(lib, readmes());
    commitFiles(lib.root, { "README.md": "# v2\n" }, "bump");
    const after = okSnapshot(lib, readmes());
    expect(after.digest).not.toBe(before.digest);
  });

  test("snapshotDesk is read-only: the worktree status is unchanged by snapshotting", () => {
    const lib = library();
    commitFiles(lib.root, { "README.md": "# clean\n" });
    const statusBefore = rawGit(lib.root, "status", "--porcelain").stdout;
    okSnapshot(lib, readmes());
    const statusAfter = rawGit(lib.root, "status", "--porcelain").stdout;
    expect(statusAfter).toBe(statusBefore);
  });
});
