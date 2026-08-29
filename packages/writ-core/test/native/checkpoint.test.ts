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
 *
 * {<CORRECTED (build contract §2.5, §3, §B.10/P2-a2): the withdrawn two-field
 * `{path, previous, next}` Edit is replaced everywhere by the pinned three-way
 * union — every `capturedWrite` below now goes through `kind:"captured"` with a
 * REAL operation list, the tool-mediated entry point decision 2 requires so an
 * implementation cannot satisfy this suite with a Myers diff inside `save`.
 * `instant` is a required, caller-supplied field on every save and every
 * checkpoint request — nothing here reads a clock except the two cases that
 * deliberately stub `Date.now` to prove it is never consulted. Two new sections
 * are ADDED: k4b (the checkpoint-time anchor that gives the correction delta,
 * its process-writing, and the message-writing somewhere to be reachable FROM),
 * and the message-writing's own role as the sole source of a checkpoint
 * commit's author/committer/timestamp (BC5's determinism clause — without it
 * the recovery law of §3 is false). ^contract ^corrected ^p2-a2 ^bc5>}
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
import { openStore, type CapturedOp, type Edit, type WritStore } from "../../src/native/anchor.ts";
import { decodeCommit, decodeTree } from "../../src/native/objects.ts";
import { decodeProcessWriting } from "../../src/native/identity.ts";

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
  // The `@` prefix is the RAW-EPOCH form. Without it git 2.50 refuses with
  // `fatal: invalid date format: 1 +0000` — it parses a bare leading integer as
  // a human date, not as seconds-since-epoch. This is fixture plumbing for the
  // oracle git process and touches nothing writ mints: writ's own commit
  // metadata is pinned inside the store and never passes through these
  // variables. Fixed here rather than in the store, because a store bent to
  // satisfy a fixture's date syntax would be the tail wagging the dog.
  GIT_AUTHOR_DATE: "@1 +0000",
  GIT_COMMITTER_DATE: "@1 +0000",
};

let repo: string;

beforeAll(() => {
  repo = mkdtempSync(join(tmpdir(), "writ-checkpoint-"));
  execFileSync("git", ["init", "--object-format=sha256", "-q", repo]);
});
afterAll(() => rmSync(repo, { recursive: true, force: true }));

// ─── byte / instant / tag helpers ────────────────────────────────────────────

const b = (s: string): Uint8Array => new TextEncoder().encode(s);
const AUTHOR = "W <w@x.invalid>";

/** A monotonic counter standing in for SaveInput.instant / the checkpoint
 *  request's instant — both are CALLER-supplied per §2.5; nothing under
 *  native/ reads a clock (the two determinism cases below stub Date.now
 *  specifically to prove that claim rather than merely assuming it). */
let clock = 1_700_000_000;
function nextInstant(): number {
  return clock++;
}

function tagOf(s: string): Uint8Array {
  const body = new TextEncoder().encode(s);
  const out = new Uint8Array(body.length + 1);
  out.set(body, 0);
  out[body.length] = 0x00;
  return out;
}
const PROC_TAG = tagOf("writ-proc");
const MSG_TAG = tagOf("writ-msg");
function hasTag(payload: Uint8Array, tag: Uint8Array): boolean {
  if (payload.length < tag.length) return false;
  for (let i = 0; i < tag.length; i++) if (payload[i] !== tag[i]) return false;
  return true;
}

/** Builds a plausible captured op list turning `previous` into `next` bytes, by
 *  a common-prefix/common-suffix reduction to a single remove+insert pair. This
 *  is the SUITE'S OWN fixture construction, simulating what a real editing tool
 *  would report having done — decision 2 forbids a DERIVED diff only on writ's
 *  own identity path (inside `save`), never in a test's stand-in for a tool. */
function capturedOps(previous: Uint8Array, next: Uint8Array): CapturedOp[] {
  let prefix = 0;
  while (prefix < previous.length && prefix < next.length && previous[prefix] === next[prefix]) prefix++;
  const maxSuffix = Math.min(previous.length - prefix, next.length - prefix);
  let suffix = 0;
  while (suffix < maxSuffix && previous[previous.length - 1 - suffix] === next[next.length - 1 - suffix]) suffix++;
  const removed = previous.slice(prefix, previous.length - suffix);
  const inserted = next.slice(prefix, next.length - suffix);
  const ops: CapturedOp[] = [];
  if (removed.length > 0) ops.push({ kind: "remove", offset: prefix, bytes: removed });
  if (inserted.length > 0) ops.push({ kind: "insert", offset: prefix, bytes: inserted });
  return ops;
}

/** A fresh session: its own workspace under the fixture repo, its own chain. */
function session(name: string): { dir: string; store: WritStore; chainId: string } {
  const dir = join(repo, name);
  mkdirSync(dir, { recursive: true });
  const store = openStore(join(repo, ".git"));
  return { dir, store, chainId: store.beginChain(dir) };
}

/** A CAPTURED edit (§2.5): the tool tells writ exactly what it did, as a real
 *  operation list — never previous/next bytes for writ to diff internally. */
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
  const edit: Edit = { path: rel, kind: "captured", ops: capturedOps(b(prev), b(next)) };
  s.store.save(s.chainId, { process: process_, instant: nextInstant(), edits: [edit] });
}

/** An UNCAPTURED edit: bytes change on disk and nothing tells writ — there is
 *  no Edit object for this at all, which is the point (§13's residual class). */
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
      instant: nextInstant(),
      author: AUTHOR,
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
      instant: nextInstant(),
      author: AUTHOR,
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
      instant: nextInstant(),
      author: AUTHOR,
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
      instant: nextInstant(),
      author: AUTHOR,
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
      instant: nextInstant(),
      author: AUTHOR,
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
      instant: nextInstant(),
      author: AUTHOR,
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
          instant: nextInstant(),
          author: AUTHOR,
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
      instant: nextInstant(),
      author: AUTHOR,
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
      instant: nextInstant(),
      author: AUTHOR,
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
      instant: nextInstant(),
      author: AUTHOR,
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
      instant: nextInstant(),
      author: AUTHOR,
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
      instant: nextInstant(),
      author: AUTHOR,
    });
    execFileSync("git", ["-C", repo, "update-ref", "refs/heads/exported", cp.commit], {
      env: GIT_ENV,
    });
    const clone = mkdtempSync(join(tmpdir(), "writ-clone-"));
    try {
      execFileSync("git", ["clone", "-q", repo, clone], { env: GIT_ENV });
      // `origin/exported`, not `exported`: a clone puts the source's branches
      // under refs/remotes/origin/*, and only the checked-out branch becomes a
      // local refs/heads/*. A bare `exported` therefore resolves to nothing.
      // Verified against ORDINARY git — a normal repo, a normal commit, a
      // normal branch, a normal clone — where `git log exported` fails
      // identically, which is what establishes this as fixture plumbing rather
      // than anything writ mints. The law is unchanged: an external clone must
      // see the checkpoint and must not see refs/writ/*.
      const log = execFileSync("git", ["-C", clone, "log", "--oneline", "origin/exported"], {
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

// ─── k4b: checkpoint-time objects are anchored (§3, §B.3, §B.10, P2-a2) ─────

describe("k4b: the checkpoint-time anchor covers the correction delta and the message-writing", () => {
  law("after a checkpoint with a divergence, the message-writing and the correction delta are reachable from refs/writ/chains/<checkpoint-oid>", () => {
    // §B.10's own hole, closed: "§B.3 gave the message-writing and the
    // correction delta anchors that NO STEP established, since every anchor
    // commit was minted by a save and neither of those objects is minted by
    // one." k4b mints a FINAL anchor commit at checkpoint time naming both,
    // and refs/writ/chains/<checkpoint-oid> is sealed AT that final anchor —
    // so both must be findable by walking from the sealed ref, never from a
    // save's own anchor.
    const s = session("k4b-1");
    capturedWrite(s, "m.txt", "captured\n", "editor-claude");
    uncapturedWrite(s, "m.txt", "residual\n");
    const cp = mintCheckpoint(s.store, s.chainId, {
      kind: CheckpointKind.CompletionReturn,
      message: "authored return\n",
      instant: nextInstant(),
      author: AUTHOR,
    });
    expect(cp.divergence).toBeDefined();
    const correctionOid = cp.divergence!.correction!.microCommit;
    expect(correctionOid).toBeTruthy();

    const sealedRef = `refs/writ/chains/${cp.commit}`;
    const sealedAnchor = s.store.refs.read(sealedRef);
    expect(sealedAnchor).not.toBeNull();
    const commit = decodeCommit(s.store.objects.read(sealedAnchor!).payload);
    const tree = decodeTree(s.store.objects.read(commit.tree).payload);
    const treeOids = new Set(tree.map((e) => e.oid));

    // The correction delta itself is named directly, by its own oid.
    expect(treeOids.has(correctionOid)).toBe(true);

    // Its process-writing, and the checkpoint's message-writing, are found by
    // TAG rather than by a fixed entry position — this test must not assume a
    // fixed anchor-tree layout, only that both classes are present.
    let sawProcessWritingForCorrection = false;
    let sawMessageWriting = false;
    for (const entry of tree) {
      const obj = s.store.objects.read(entry.oid);
      if (obj.type !== "blob") continue;
      if (hasTag(obj.payload, PROC_TAG)) {
        const pw = decodeProcessWriting(obj.payload);
        if (pw.microCommit === correctionOid) sawProcessWritingForCorrection = true;
      }
      if (hasTag(obj.payload, MSG_TAG)) sawMessageWriting = true;
    }
    expect(sawProcessWritingForCorrection).toBe(true);
    expect(sawMessageWriting).toBe(true);
  });

  law("the message-writing and the correction delta survive a real `git gc --prune=now`", () => {
    const s = session("k4b-2");
    capturedWrite(s, "n.txt", "captured\n", "editor-claude");
    uncapturedWrite(s, "n.txt", "residual\n");
    const cp = mintCheckpoint(s.store, s.chainId, {
      kind: CheckpointKind.CompletionReturn,
      message: "authored return\n",
      instant: nextInstant(),
      author: AUTHOR,
    });
    const correctionOid = cp.divergence!.correction!.microCommit;
    const sealedRef = `refs/writ/chains/${cp.commit}`;

    execFileSync("git", ["-C", repo, "gc", "--prune=now", "-q"]);

    const freshStore = openStore(join(repo, ".git"));
    const survivingAnchor = freshStore.refs.read(sealedRef);
    expect(survivingAnchor).not.toBeNull();
    expect(freshStore.objects.read(correctionOid).type).toBe("blob");
    const commit = decodeCommit(freshStore.objects.read(survivingAnchor!).payload);
    const tree = decodeTree(freshStore.objects.read(commit.tree).payload);
    const stillHasMessageWriting = tree.some((e) => {
      const obj = freshStore.objects.read(e.oid);
      return obj.type === "blob" && hasTag(obj.payload, MSG_TAG);
    });
    expect(stillHasMessageWriting).toBe(true);
  });
});

// ─── the message-writing is the sole source of commit metadata (§3, BC5) ───

describe("the message-writing carries the checkpoint's author, instant and message (§2.4, §B.5, §3, BC5)", () => {
  law("the checkpoint commit's author and committer come from the message-writing's fields, never a wall clock", () => {
    const s = session("msg-1");
    capturedWrite(s, "o.txt", "x\n", "editor-claude");
    const instant = 1_701_234_567;
    const cp = mintCheckpoint(s.store, s.chainId, {
      kind: CheckpointKind.CompletionReturn,
      message: "authored return\n",
      instant,
      author: AUTHOR,
    });
    const decoded = decodeCommit(s.store.objects.read(cp.commit).payload);
    expect(decoded.author).toContain(AUTHOR);
    expect(decoded.author).toContain(String(instant));
    expect(decoded.committer).toContain(AUTHOR);
    expect(decoded.committer).toContain(String(instant));
  });

  law("two mints of one checkpoint under different wall clocks produce ONE commit id", () => {
    // Without this, §3's recovery law is false: a crashed-and-retried k5
    // would mint a different checkpoint commit every time it re-ran.
    const originalNow = Date.now;
    try {
      const s = session("msg-2");
      capturedWrite(s, "p.txt", "same content\n", "editor-claude");
      const request = {
        kind: CheckpointKind.CompletionReturn,
        message: "det\n",
        instant: 1_700_000_000,
        author: AUTHOR,
      };

      Date.now = () => 1_000_000_000_000;
      const cpA = mintCheckpoint(s.store, s.chainId, request);

      // A second chain over the SAME, unchanged working tree, requesting the
      // exact same checkpoint, minted under a wildly different wall clock.
      const chainB = s.store.beginChain(s.dir);
      Date.now = () => 1_900_000_000_000;
      const cpB = mintCheckpoint(s.store, chainB, request);

      expect(cpA.commit).toBe(cpB.commit);
    } finally {
      Date.now = originalNow;
    }
  });
});

test("vacuity detector: every declared case actually executed", () => {
  expect(executed.size).toBe(declared.length);
  expect(declared.length).toBeGreaterThanOrEqual(18);
});
