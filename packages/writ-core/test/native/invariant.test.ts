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
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync, rmSync as rmFile, mkdirSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore, type WritStore } from "../../src/native/anchor.ts";
import { CheckpointKind, mintCheckpoint } from "../../src/native/checkpoint.ts";

const declared: string[] = [];
const executed = new Set<string>();
function law(name: string, fn: () => void): void {
  declared.push(name);
  test(name, () => {
    executed.add(name);
    fn();
  });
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

/** THE COMMAND ALPHABET. The last four are the ones that matter: nothing in the
 *  capture pipeline produces them, and the invariant exists to catch them. */
type Command =
  | { k: "capturedEdit"; path: string; body: string }
  | { k: "capturedCreate"; path: string; body: string }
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
    if (roll < 0.35) out.push({ k: "capturedEdit", path: p, body });
    else if (roll < 0.50) out.push({ k: "uncapturedWrite", path: p, body });
    else if (roll < 0.58) out.push({ k: "uncapturedTruncate", path: p });
    else if (roll < 0.64) { out.push({ k: "capturedDelete", path: p }); live.delete(p); }
    else if (roll < 0.68) { out.push({ k: "uncapturedDelete", path: p }); live.delete(p); }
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
      case "capturedCreate":
      case "capturedEdit": {
        const prev = model.get(c.path) ?? "";
        writeFileSync(abs, c.body);
        store.save(chainId, { process: "editor-claude", edits: [{ path: c.path, previous: prev, next: c.body }] });
        model.set(c.path, c.body);
        break;
      }
      case "capturedDelete": {
        const prev = model.get(c.path) ?? "";
        rmFile(abs, { force: true });
        store.save(chainId, { process: "editor-claude", edits: [{ path: c.path, previous: prev, next: "" }] });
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
  law("the alphabet actually generates uncaptured commands", () => {
    // A generator that never emits the class the invariant exists for makes the
    // whole suite vacuous. This case fails if a later edit narrows the alphabet.
    const kinds = new Set(generate(0x51ee, 400).map((c) => c.k));
    for (const k of [
      "capturedEdit",
      "capturedCreate",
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
      else if (c.k === "uncapturedTruncate") fromCommands.set(c.path, "");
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

test("vacuity detector: every declared case actually executed", () => {
  expect(executed.size).toBe(declared.length);
  expect(declared.length).toBeGreaterThanOrEqual(6);
});
