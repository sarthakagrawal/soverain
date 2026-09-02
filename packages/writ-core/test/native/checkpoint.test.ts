/**
 * {<Checkpoints, and the one thing decision 13 exists to make checkable: the
 * checkpoint's tree is minted from the WORKING TREE, a witness causally
 * independent of the capture pipeline. Build the checkpoint by composing the
 * chain instead and the invariant becomes true by construction, the gate checks
 * the compositor against itself, and the authority layer publishes the capture
 * stream's belief rather than the files' reality. Every case below is written to
 * die if that inversion is made. ^invariant ^why ^d13>}
 *
 * {<The divergence cases are the point, not the edge: a process that emits no
 * operation stream, and a process nobody wrapped, are an EXPECTED class, so a
 * residual at checkpoint time is a normal event with a stated disposition —
 * an attributed correction delta, or a refusal that names the residual paths.
 * A suite whose edits are all tool-shaped cannot exercise the failure class the
 * invariant exists for. ^contract ^uncaptured>}
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync, readFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  CheckpointKind,
  mintCheckpoint,
  type CheckpointResult,
} from "../../src/native/checkpoint.ts";
import { openStore, type WritStore } from "../../src/native/anchor.ts";
import { decodeCommit } from "../../src/native/objects.ts";

const declared: string[] = [];
const executed = new Set<string>();
function law(name: string, fn: () => void): void {
  declared.push(name);
  test(name, () => {
    executed.add(name);
    fn();
  });
}

const GIT_ENV = {
  ...process.env,
  GIT_AUTHOR_NAME: "W",
  GIT_AUTHOR_EMAIL: "w@x",
  GIT_COMMITTER_NAME: "W",
  GIT_COMMITTER_EMAIL: "w@x",
  GIT_AUTHOR_DATE: "1 +0000",
  GIT_COMMITTER_DATE: "1 +0000",
};

let repo: string;

beforeAll(() => {
  repo = mkdtempSync(join(tmpdir(), "writ-checkpoint-"));
  execFileSync("git", ["init", "--object-format=sha256", "-q", repo]);
});
afterAll(() => rmSync(repo, { recursive: true, force: true }));

/** A fresh session: its own workspace under the fixture repo, its own chain. */
function session(name: string): { dir: string; store: WritStore; chainId: string } {
  const dir = join(repo, name);
  mkdirSync(dir, { recursive: true });
  const store = openStore(join(repo, ".git"));
  return { dir, store, chainId: store.beginChain(dir) };
}

/** A CAPTURED edit: the tool tells writ exactly what it did. */
function capturedWrite(
  s: ReturnType<typeof session>,
  rel: string,
  next: string,
  process_: string,
): void {
  const abs = join(s.dir, rel);
  let prev = "";
  try {
    prev = readFileSync(abs, "utf8");
  } catch {
    /* creation */
  }
  writeFileSync(abs, next);
  s.store.save(s.chainId, {
    process: process_,
    edits: [{ path: rel, previous: prev, next }],
  });
}

/** An UNCAPTURED edit: bytes change on disk and nothing tells writ. */
function uncapturedWrite(s: ReturnType<typeof session>, rel: string, next: string): void {
  writeFileSync(join(s.dir, rel), next);
}

// ─── the working-tree witness ───────────────────────────────────────────────

describe("the checkpoint tree is minted from the working tree", () => {
  law("a checkpoint reproduces the bytes on disk, not the bytes replay predicts", () => {
    const s = session("wt-1");
    capturedWrite(s, "a.txt", "one\n", "editor-claude");
    capturedWrite(s, "a.txt", "two\n", "editor-claude");
    const cp = mintCheckpoint(s.store, s.chainId, {
      kind: CheckpointKind.CompletionReturn,
      message: "return\n",
    });
    const shown = execFileSync("git", ["-C", repo, "show", `${cp.commit}:a.txt`], {
      encoding: "utf8",
      env: GIT_ENV,
    });
    expect(shown).toBe("two\n");
  });

  law("an UNCAPTURED sed-shaped edit appears in the checkpoint tree", () => {
    // The killing case for decision 13. A checkpoint built by composing the
    // chain cannot see this edit; a checkpoint minted from the working tree
    // must. Delete the working-tree mint and this test dies.
    const s = session("wt-2");
    capturedWrite(s, "b.txt", "captured\n", "editor-claude");
    uncapturedWrite(s, "b.txt", "rewritten-by-sed\n");
    const cp = mintCheckpoint(s.store, s.chainId, {
      kind: CheckpointKind.CompletionReturn,
      message: "return\n",
    });
    const shown = execFileSync("git", ["-C", repo, "show", `${cp.commit}:b.txt`], {
      encoding: "utf8",
      env: GIT_ENV,
    });
    expect(shown).toBe("rewritten-by-sed\n");
  });

  law("a file created only by an uncaptured process still reaches the checkpoint", () => {
    const s = session("wt-3");
    capturedWrite(s, "kept.txt", "kept\n", "editor-claude");
    uncapturedWrite(s, "generated.js", "// emitted by a compiler nobody wrapped\n");
    const cp = mintCheckpoint(s.store, s.chainId, {
      kind: CheckpointKind.CompletionReturn,
      message: "return\n",
    });
    const listed = execFileSync("git", ["-C", repo, "ls-tree", "-r", "--name-only", cp.commit], {
      encoding: "utf8",
      env: GIT_ENV,
    });
    expect(listed.split("\n")).toContain("generated.js");
  });
});

// ─── divergence: the disposition, not a silent repair ───────────────────────

describe("divergence at checkpoint time", () => {
  law("a residual is reported, never silently absorbed", () => {
    const s = session("div-1");
    capturedWrite(s, "c.txt", "captured\n", "editor-claude");
    uncapturedWrite(s, "c.txt", "residual\n");
    const cp: CheckpointResult = mintCheckpoint(s.store, s.chainId, {
      kind: CheckpointKind.CompletionReturn,
      message: "return\n",
    });
    expect(cp.divergence).toBeDefined();
    expect(cp.divergence!.paths).toContain("c.txt");
  });

  law("the residual is minted as a correction delta attributed to an unwrapped process", () => {
    const s = session("div-2");
    capturedWrite(s, "d.txt", "captured\n", "editor-claude");
    uncapturedWrite(s, "d.txt", "residual\n");
    const cp = mintCheckpoint(s.store, s.chainId, {
      kind: CheckpointKind.CompletionReturn,
      message: "return\n",
    });
    expect(cp.divergence!.correction).toBeDefined();
    // R1: "a working-tree change no wrapped process accounts for is an
    // UNWRAPPED PROCESS, a governance event, not a silent correction."
    expect(cp.divergence!.correction!.process).toBe("unwrapped-process");
  });

  law("after the correction, replay reproduces the checkpoint exactly", () => {
    const s = session("div-3");
    capturedWrite(s, "e.txt", "captured\n", "editor-claude");
    uncapturedWrite(s, "e.txt", "residual\n");
    const cp = mintCheckpoint(s.store, s.chainId, {
      kind: CheckpointKind.CompletionReturn,
      message: "return\n",
    });
    expect(s.store.replayMatchesCheckpoint(s.chainId, cp.commit)).toBe(true);
  });

  law("NEGATIVE: an unmintable residual REFUSES the checkpoint and names the paths", () => {
    // A path the store cannot read is the case where correction is impossible.
    // ADR-0045 decision 13(b): refuse and surface, never publish a tree that
    // silently omits it.
    const s = session("div-4");
    capturedWrite(s, "f.txt", "captured\n", "editor-claude");
    const unreadable = join(s.dir, "locked.bin");
    writeFileSync(unreadable, "x");
    execFileSync("chmod", ["000", unreadable]);
    try {
      let threw: unknown = null;
      try {
        mintCheckpoint(s.store, s.chainId, {
          kind: CheckpointKind.CompletionReturn,
          message: "return\n",
        });
      } catch (e) {
        threw = e;
      }
      expect(threw).not.toBeNull();
      expect(String(threw)).toContain("locked.bin");
    } finally {
      execFileSync("chmod", ["644", unreadable]);
    }
  });

  law("NEGATIVE: nothing is discarded — the pre-divergence chain is still readable", () => {
    const s = session("div-5");
    capturedWrite(s, "g.txt", "one\n", "editor-claude");
    const before = s.store.chainLength(s.chainId);
    uncapturedWrite(s, "g.txt", "two\n");
    mintCheckpoint(s.store, s.chainId, {
      kind: CheckpointKind.CompletionReturn,
      message: "return\n",
    });
    expect(s.store.chainLength(s.chainId)).toBeGreaterThan(before);
  });
});

// ─── the two kinds, and only two ────────────────────────────────────────────

describe("checkpoint kinds (decision 5)", () => {
  law("there are exactly two kinds and no third", () => {
    expect(Object.keys(CheckpointKind).sort()).toEqual(["CompletionReturn", "LookOrBranch"]);
  });

  law("NEGATIVE: a look-or-branch checkpoint is never attestation-bearing", () => {
    const s = session("kind-1");
    capturedWrite(s, "h.txt", "x\n", "editor-claude");
    const cp = mintCheckpoint(s.store, s.chainId, {
      kind: CheckpointKind.LookOrBranch,
      message: "look\n",
    });
    expect(cp.attestable).toBe(false);
    expect(cp.proposedAdvance).toBe(false);
  });

  law("a completion-return checkpoint IS a proposed advance", () => {
    const s = session("kind-2");
    capturedWrite(s, "i.txt", "x\n", "editor-claude");
    const cp = mintCheckpoint(s.store, s.chainId, {
      kind: CheckpointKind.CompletionReturn,
      message: "return\n",
    });
    expect(cp.attestable).toBe(true);
    expect(cp.proposedAdvance).toBe(true);
  });

  law("with no spawner call, no checkpoint is minted and the chain runs on", () => {
    // The integration precondition (V7): writ does not observe spawn. Saves
    // alone never mint a commit; only an explicit checkpoint does.
    const s = session("kind-3");
    const before = s.store.checkpointCount();
    for (let i = 0; i < 20; i++) capturedWrite(s, "j.txt", `v${i}\n`, "editor-claude");
    expect(s.store.checkpointCount()).toBe(before);
    expect(s.store.chainLength(s.chainId)).toBe(20);
  });
});

// ─── the checkpoint commit stays pure git ───────────────────────────────────

describe("the checkpoint commit is ordinary git", () => {
  law("it has no chain parent and no writ metadata in its hashed content", () => {
    // R5: a chain parent would surface anchor commits in every external
    // `git log` and break the zero-awareness interop goal.
    const s = session("pure-1");
    capturedWrite(s, "k.txt", "x\n", "editor-claude");
    const cp = mintCheckpoint(s.store, s.chainId, {
      kind: CheckpointKind.CompletionReturn,
      message: "return\n",
    });
    const raw = s.store.objects.read(cp.commit);
    const decoded = decodeCommit(raw.payload);
    const anchors = new Set(s.store.anchorCommits(s.chainId));
    for (const p of decoded.parents) expect(anchors.has(p)).toBe(false);
    expect(new TextDecoder().decode(raw.payload)).not.toContain("writ-");
  });

  law("an external clone sees the checkpoint and not the chain", () => {
    const s = session("pure-2");
    capturedWrite(s, "l.txt", "x\n", "editor-claude");
    const cp = mintCheckpoint(s.store, s.chainId, {
      kind: CheckpointKind.CompletionReturn,
      message: "return\n",
    });
    execFileSync("git", ["-C", repo, "update-ref", "refs/heads/exported", cp.commit], {
      env: GIT_ENV,
    });
    const clone = mkdtempSync(join(tmpdir(), "writ-clone-"));
    try {
      execFileSync("git", ["clone", "-q", repo, clone], { env: GIT_ENV });
      const log = execFileSync("git", ["-C", clone, "log", "--oneline", "exported"], {
        encoding: "utf8",
        env: GIT_ENV,
      });
      expect(log.trim().split("\n").length).toBe(1);
      const refs = execFileSync("git", ["-C", clone, "for-each-ref", "--format=%(refname)"], {
        encoding: "utf8",
        env: GIT_ENV,
      });
      expect(refs).not.toContain("refs/writ/");
    } finally {
      rmSync(clone, { recursive: true, force: true });
    }
  });
});

test("vacuity detector: every declared case actually executed", () => {
  expect(executed.size).toBe(declared.length);
  expect(declared.length).toBeGreaterThanOrEqual(13);
});
