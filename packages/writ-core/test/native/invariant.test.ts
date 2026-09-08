/**
 * {<Decision 13's standing merge gate: a model-based state-machine test whose
 * command alphabet INCLUDES EVENTS THE CAPTURE PIPELINE DOES NOT PRODUCE. A
 * suite that generates only tool-shaped commands captures every edit by
 * construction and cannot exercise the one failure class the invariant exists
 * for — that is the same circularity V13 found one level down, applied
 * prospectively rather than remembered. ^invariant ^why ^d13 ^alphabet>}
 *
 * {<The model is deliberately dumb: a plain map from path to bytes, advanced by
 * the same commands the store sees, and NEVER consulting writ to decide what it
 * should hold. A model that asked the store what the answer was would be the
 * compositor checking itself. ^contract ^independent-model>}
 *
 * {<DELETE IS NOT TRUNCATION (e7/e10, §2.5): `Edit` is a three-way union —
 * `kind:"captured"` (a real operation list), `kind:"boundary"` (previous/next
 * bytes), `kind:"delete"` (previous bytes only, no next). A captured delete
 * uses `kind:"delete"`; a captured truncation is a `kind:"boundary"` edit to
 * empty bytes. An earlier draft of this suite's model runner encoded BOTH as
 * "an edit whose next is empty", with no delete kind at all — the same
 * conflation §2.5 names as a defect one level down, in microcommit.test.ts.
 * The two must mint different micro-commit objects even from byte-identical
 * predecessor content. ^contract ^delete-vs-truncation ^e7-e10>}
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync, rmSync as rmFile, mkdirSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore, type WritStore } from "../../src/native/anchor.ts";
import { CheckpointKind, mintCheckpoint } from "../../src/native/checkpoint.ts";
import { encodeCommit, encodeTree, type Oid, type TreeEntry } from "../../src/native/objects.ts";

const declared: string[] = [];
const executed = new Set<string>();
function law(name: string, fn: () => void): void {
  declared.push(name);
  test(name, () => {
    executed.add(name);
    fn();
  });
}

const b = (s: string): Uint8Array => new TextEncoder().encode(s);
const eqBytes = (x: Uint8Array, y: Uint8Array): boolean =>
  x.length === y.length && x.every((v, i) => v === y[i]);
/** SaveInput.instant is a required, caller-supplied field (§2.5) — never a
 * clock read inside the store. A monotonic counter is enough: nothing in this
 * suite asserts on the instant's actual value. */
let clock = 1_700_000_000;
function nextInstant(): number {
  return clock++;
}

let repo: string;
beforeAll(() => {
  repo = mkdtempSync(join(tmpdir(), "writ-invariant-"));
  execFileSync("git", ["init", "--object-format=sha256", "-q", repo]);
});
afterAll(() => rmSync(repo, { recursive: true, force: true }));

function rng(seed: number): () => number {
  let x = seed >>> 0;
  return () => {
    x ^= x << 13; x >>>= 0; x ^= x >> 17; x ^= x << 5; x >>>= 0;
    return x / 0x1_0000_0000;
  };
}

/** THE COMMAND ALPHABET. The last five are the ones that matter: nothing in
 *  the capture pipeline produces them, and the invariant exists to catch them.
 *  `capturedTruncate` sits with the CAPTURED half — a process-reported edit to
 *  empty bytes, distinct in kind from `capturedDelete` even though both start
 *  from the same predecessor content (e7 vs e10). */
type Command =
  | { k: "capturedEdit"; path: string; body: string }
  | { k: "capturedCreate"; path: string; body: string }
  | { k: "capturedTruncate"; path: string }
  | { k: "capturedDelete"; path: string }
  | { k: "uncapturedWrite"; path: string; body: string }      // a `sed` pass
  | { k: "uncapturedCreate"; path: string; body: string }     // a compiler's output
  | { k: "uncapturedDelete"; path: string }                   // a clean step
  | { k: "uncapturedTruncate"; path: string }                 // a crashed writer
  | { k: "checkpoint" };

function generate(seed: number, n: number): Command[] {
  const r = rng(seed);
  const paths = ["a.txt", "b/c.txt", "d.bin"];
  const out: Command[] = [];
  const live = new Set<string>();
  for (let i = 0; i < n; i++) {
    const p = paths[Math.floor(r() * paths.length)]!;
    const roll = r();
    const body = `v${i}-${Math.floor(r() * 1000)}\n`;
    if (!live.has(p)) {
      // Creation, captured or not — both classes must be generated.
      if (roll < 0.6) { out.push({ k: "capturedCreate", path: p, body }); }
      else { out.push({ k: "uncapturedCreate", path: p, body }); }
      live.add(p);
      continue;
    }
    if (roll < 0.30) out.push({ k: "capturedEdit", path: p, body });
    else if (roll < 0.38) out.push({ k: "capturedTruncate", path: p });
    else if (roll < 0.52) out.push({ k: "uncapturedWrite", path: p, body });
    else if (roll < 0.60) out.push({ k: "uncapturedTruncate", path: p });
    else if (roll < 0.66) { out.push({ k: "capturedDelete", path: p }); live.delete(p); }
    else if (roll < 0.70) { out.push({ k: "uncapturedDelete", path: p }); live.delete(p); }
    else out.push({ k: "checkpoint" });
  }
  out.push({ k: "checkpoint" });
  return out;
}

/** Run one generated sequence against a fresh workspace. Returns the model's
 *  final view and the checkpoints minted along the way. */
function run(seed: number, n: number): {
  store: WritStore;
  chainId: string;
  model: Map<string, string>;
  checkpoints: string[];
  dir: string;
} {
  const dir = join(repo, `run-${seed}`);
  mkdirSync(dir, { recursive: true });
  const store = openStore(join(repo, ".git"));
  const chainId = store.beginChain(dir);
  const model = new Map<string, string>();
  const checkpoints: string[] = [];

  for (const c of generate(seed, n)) {
    const abs = c.k === "checkpoint" ? "" : join(dir, c.path);
    if (abs) mkdirSync(join(abs, ".."), { recursive: true });
    switch (c.k) {
      case "capturedCreate": {
        // A boundary edit: nothing to remove, the whole new content inserted —
        // R6's degenerate case, the pinned fallback rather than the captured
        // op-stream entry point.
        writeFileSync(abs, c.body);
        store.save(chainId, {
          process: "editor-claude",
          instant: nextInstant(),
          edits: [{ path: c.path, kind: "boundary", previous: new Uint8Array(0), next: b(c.body) }],
        });
        model.set(c.path, c.body);
        break;
      }
      case "capturedEdit": {
        // Exercised through the CAPTURED entry point with a real operation
        // list, so `kind:"captured"` is not merely declared somewhere but
        // actually reached: a whole-content replace expressed as the process's
        // own remove-then-insert op pair.
        const prev = model.get(c.path) ?? "";
        writeFileSync(abs, c.body);
        store.save(chainId, {
          process: "editor-claude",
          instant: nextInstant(),
          edits: [
            {
              path: c.path,
              kind: "captured",
              ops: [
                { kind: "remove", offset: 0, bytes: b(prev) },
                { kind: "insert", offset: 0, bytes: b(c.body) },
              ],
            },
          ],
        });
        model.set(c.path, c.body);
        break;
      }
      case "capturedTruncate": {
        // A CAPTURED truncation: a boundary edit to empty bytes. This is e10
        // when the process itself performed and reported the edit — distinct
        // from capturedDelete's kind:"delete" below even though both start
        // from the same predecessor content. Conflating the two is the named
        // defect this file exists to catch.
        const prev = model.get(c.path) ?? "";
        writeFileSync(abs, "");
        store.save(chainId, {
          process: "editor-claude",
          instant: nextInstant(),
          edits: [{ path: c.path, kind: "boundary", previous: b(prev), next: new Uint8Array(0) }],
        });
        model.set(c.path, "");
        break;
      }
      case "capturedDelete": {
        const prev = model.get(c.path) ?? "";
        rmFile(abs, { force: true });
        store.save(chainId, {
          process: "editor-claude",
          instant: nextInstant(),
          edits: [{ path: c.path, kind: "delete", previous: b(prev) }],
        });
        model.delete(c.path);
        break;
      }
      case "uncapturedCreate":
      case "uncapturedWrite":
        writeFileSync(abs, c.body);
        model.set(c.path, c.body);
        break;
      case "uncapturedTruncate":
        writeFileSync(abs, "");
        model.set(c.path, "");
        break;
      case "uncapturedDelete":
        rmFile(abs, { force: true });
        model.delete(c.path);
        break;
      case "checkpoint": {
        const cp = mintCheckpoint(store, chainId, { kind: CheckpointKind.CompletionReturn, message: "cp\n" });
        checkpoints.push(cp.commit);
        break;
      }
    }
  }
  return { store, chainId, model, checkpoints, dir };
}

// ─── the invariant ──────────────────────────────────────────────────────────

describe("the round-trip invariant", () => {
  law("the alphabet actually generates uncaptured commands, and a captured truncation distinct from delete", () => {
    // A generator that never emits the classes the invariant exists for makes
    // the whole suite vacuous. This case fails if a later edit narrows the
    // alphabet.
    const kinds = new Set(generate(0x51ee, 400).map((c) => c.k));
    for (const k of [
      "capturedEdit",
      "capturedCreate",
      "capturedTruncate",
      "capturedDelete",
      "uncapturedWrite",
      "uncapturedCreate",
      "uncapturedDelete",
      "uncapturedTruncate",
      "checkpoint",
    ]) {
      expect(kinds.has(k as Command["k"])).toBe(true);
    }
  });

  law("every checkpoint tree equals the model, over 12 generated sequences", () => {
    for (let seed = 1; seed <= 12; seed++) {
      const r = run(0x1000 + seed, 60);
      const last = r.checkpoints[r.checkpoints.length - 1]!;
      const listed = execFileSync("git", ["-C", repo, "ls-tree", "-r", "--name-only", last], {
        encoding: "utf8",
      })
        .split("\n")
        .filter(Boolean)
        .sort();
      expect(listed).toEqual([...r.model.keys()].sort());
      for (const [path, body] of r.model) {
        const got = execFileSync("git", ["-C", repo, "show", `${last}:${path}`], { encoding: "utf8" });
        expect(got).toBe(body);
      }
    }
  });

  law("replay between adjacent checkpoints reproduces the later one", () => {
    for (let seed = 1; seed <= 8; seed++) {
      const r = run(0x2000 + seed, 60);
      for (const cp of r.checkpoints) {
        expect(r.store.replayMatchesCheckpoint(r.chainId, cp)).toBe(true);
      }
    }
  });

  law("NEGATIVE: replay rejects a checkpoint tree that carries a path the chain never touched (reverse-miss, decision 13)", () => {
    // {<Non-vacuity note for this probe (dispatched by an isolated Fable-5.1
    //  merge gate that found the reverse-direction guard in
    //  `replayMatchesCheckpoint` — the loop over `collectTreePaths(...)`
    //  immediately following the "ONE DIRECTION WAS NOT ENOUGH" comment in
    //  anchor.ts — could be DELETED with the entire suite (as it then stood)
    //  still green. This law constructs the checkpoint commit DIRECTLY against
    //  the object store, the same `mintTree`-style bypass merge.test.ts uses,
    //  rather than through `mintCheckpoint`: the minimal reproduction named in
    //  that guard's own comment (capturedCreate("d.bin","hello"), then
    //  capturedDelete("d.bin"), then an uncaptured write of empty bytes to the
    //  same path, then a checkpoint) now gets CAUGHT AT MINT TIME by
    //  checkpoint.ts's k3 `chainLivePaths` fix, which raises a divergence and
    //  mints a correction instead of ever producing the ambiguous tree — so
    //  routing this probe through `mintCheckpoint` would no longer exhibit the
    //  residual `replayMatchesCheckpoint` must guard against. Building the
    //  commit directly keeps the two fixes independently testable: this proves
    //  the WITNESS refuses to certify a tree carrying an untouched path, on a
    //  tree that a corrected minter would never itself produce. ^probe
    //  ^non-vacuous ^decision-13 ^reverse-miss ^direct-construction>}
    const dir = join(repo, "reverse-miss");
    mkdirSync(dir, { recursive: true });
    const store = openStore(join(repo, ".git"));
    const chainId = store.beginChain(dir);
    const abs = join(dir, "d.bin");

    // capturedCreate("d.bin", "hello") — chain's replay will produce "hello".
    writeFileSync(abs, "hello");
    store.save(chainId, {
      process: "editor-claude",
      instant: nextInstant(),
      edits: [{ path: "d.bin", kind: "boundary", previous: new Uint8Array(0), next: b("hello") }],
    });
    // capturedDelete("d.bin") — the chain now tombstones the path: replay's
    // `perPath` map will hold NO key for "d.bin" at all (§B: the tombstone
    // branch deletes it, it is not merely absent).
    rmFile(abs, { force: true });
    store.save(chainId, {
      process: "editor-claude",
      instant: nextInstant(),
      edits: [{ path: "d.bin", kind: "delete", previous: b("hello") }],
    });

    // A checkpoint minted the ordinary way would (post-k3) either omit
    // "d.bin" or correct it — never leave it silently present. Construct the
    // ambiguous tree by hand instead, exactly as decision 13's own witness
    // must be able to detect: a checkpoint tree with a live blob at "d.bin"
    // even though the chain considers that path dead.
    const blobOid: Oid = store.objects.writeLoose("blob", new Uint8Array(0));
    const treeEntries: TreeEntry[] = [{ mode: 0o100644, name: b("d.bin"), oid: blobOid }];
    const treeOid: Oid = store.objects.writeLoose("tree", encodeTree(treeEntries));
    const commitOid: Oid = store.objects.writeLoose(
      "commit",
      encodeCommit({
        tree: treeOid,
        parents: [],
        author: "W <w@x.invalid> 1 +0000",
        committer: "W <w@x.invalid> 1 +0000",
        message: "reverse-miss probe\n",
      }),
    );

    // The forward direction (every path replay produced is in the checkpoint
    // tree) is vacuously satisfied here — replay produced NO live paths for
    // this chain. Only the reverse-direction guard can catch this tree.
    expect(store.replayMatchesCheckpoint(chainId, commitOid)).toBe(false);
  });

  law("every divergence the run produced was REPORTED, not absorbed", () => {
    // The uncaptured commands guarantee divergences occur. If the store reports
    // none across a run that contains them, it is silently correcting, which is
    // the failure R7 names.
    let anyDivergence = false;
    for (let seed = 1; seed <= 8; seed++) {
      const r = run(0x3000 + seed, 60);
      const events = r.store.divergenceEvents(r.chainId);
      if (events.length > 0) anyDivergence = true;
      for (const e of events) {
        expect(e.paths.length).toBeGreaterThan(0);
        expect(e.correction?.process).toBe("unwrapped-process");
      }
    }
    expect(anyDivergence).toBe(true);
  });

  law("NEGATIVE: the model never asks the store what the answer is", () => {
    // Structural guard against the circularity: the model is a plain Map built
    // only from the generated commands. If a future edit made `run` consult the
    // store to populate the model, this identity would stop holding.
    const r = run(0x4444, 40);
    const fromCommands = new Map<string, string>();
    for (const c of generate(0x4444, 40)) {
      if (c.k === "capturedCreate" || c.k === "capturedEdit" || c.k === "uncapturedCreate" || c.k === "uncapturedWrite")
        fromCommands.set(c.path, c.body);
      else if (c.k === "capturedTruncate" || c.k === "uncapturedTruncate") fromCommands.set(c.path, "");
      else if (c.k === "capturedDelete" || c.k === "uncapturedDelete") fromCommands.delete(c.path);
    }
    expect([...r.model.entries()].sort()).toEqual([...fromCommands.entries()].sort());
  });

  law("the workspace on disk equals the last checkpoint tree", () => {
    const r = run(0x5555, 80);
    const last = r.checkpoints[r.checkpoints.length - 1]!;
    const listed = execFileSync("git", ["-C", repo, "ls-tree", "-r", "--name-only", last], {
      encoding: "utf8",
    })
      .split("\n")
      .filter(Boolean)
      .sort();
    const onDisk: string[] = [];
    const walk = (rel: string): void => {
      for (const e of readdirSync(join(r.dir, rel), { withFileTypes: true })) {
        const next = rel ? `${rel}/${e.name}` : e.name;
        if (e.isDirectory()) walk(next);
        else onDisk.push(next);
      }
    };
    walk("");
    expect(listed).toEqual(onDisk.sort());
  });
});

// ─── e7 vs e10: delete is not truncation ─────────────────────────────────────

describe("delete is not truncation (e7 vs e10, §2.5)", () => {
  law("a captured delete and a captured truncation of identical content mint DIFFERENT micro-commit objects", () => {
    const dir = join(repo, "delete-vs-truncate");
    mkdirSync(dir, { recursive: true });
    const store = openStore(join(repo, ".git"));
    const original = "same starting content";

    const chainDelete = store.beginChain(dir);
    const deleteOid = store.save(chainDelete, {
      process: "editor-claude",
      instant: nextInstant(),
      edits: [{ path: "x.txt", kind: "delete", previous: b(original) }],
    });

    const chainTruncate = store.beginChain(dir);
    const truncateOid = store.save(chainTruncate, {
      process: "editor-claude",
      instant: nextInstant(),
      edits: [{ path: "x.txt", kind: "boundary", previous: b(original), next: new Uint8Array(0) }],
    });

    expect(deleteOid).not.toBe(truncateOid);
    expect(eqBytes(store.objects.read(deleteOid).payload, store.objects.read(truncateOid).payload)).toBe(false);
  });
});

test("vacuity detector: every declared case actually executed", () => {
  expect(executed.size).toBe(declared.length);
  expect(declared.length).toBeGreaterThanOrEqual(7);
});
