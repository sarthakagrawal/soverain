/**
 * Red-phase suite for packages/renown-identity/src/binding.ts — the
 * write-time binding resolver: introduction commit × card version history.
 * Contract: specs/contracts/r2-interfaces.rn §2.3 (the GitHistory seam and
 * systemGitHistory pinned null cases vs RI005; firstActive memoized;
 * binding(occ) resolution order — explicit pin outright, history via
 * isAncestor(firstActive(v), introduction), worktree for uncommitted,
 * predates-card, no-git, no-versions, invalid-pin; in-process memo cache).
 * Normative: implementation-plan §1.2.3. Suites build temp git repos
 * programmatically (never the host repo; test-preload strips GIT_*).
 *
 * Single subtask: 11 tests must pass.
 */
import { describe, test, expect } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseRegistryFile, mergeRegistryLayers } from "@soverain/renown-index";
import * as M from "../src/binding.ts";
import { readCard } from "../src/cards.ts";

const ENV = { PATH: process.env.PATH, HOME: process.env.HOME } as Record<string, string | undefined>;

function git(cwd: string, ...args: string[]): string {
  const out = spawnSync(
    "git",
    ["-c", "user.name=r2", "-c", "user.email=r2@example.invalid", "-c", "commit.gpgsign=false", ...args],
    { cwd, encoding: "utf8" },
  );
  if (out.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${out.stderr}`);
  return out.stdout;
}

function initRepo(): string {
  const root = mkdtempSync(join(tmpdir(), "ri-binding-"));
  git(root, "init", "-b", "main");
  mkdirSync(join(root, "entities"), { recursive: true });
  mkdirSync(join(root, "docs"), { recursive: true });
  return root;
}

function commit(root: string, message: string): string {
  git(root, "add", "-A");
  git(root, "commit", "-m", message);
  return git(root, "rev-parse", "HEAD").trim();
}

const CARD = "entities/e_gauge.rn";
const V1_CARD = "# e_gauge\n\n{<Gauge, the pressure instrument line. ^def-v1(active)>}\n";
const V2_CARD =
  "# e_gauge\n\n{<Gauge, the pressure instrument line for submarine hulls only. ^def-v2(active)>}\n\n{<Gauge, the pressure instrument line. ^def-v1(superseded_by(def-v2),edit(narrow),drift(scope-narrowed[0.8](judge(model-x_2026-08))))>}\n";

const occurrence = (document: string, startByte: number, endByte: number, startLine: number, pin: string | null = null) => ({
  handle: "e_gauge" as never,
  ragId: `${document}#b${startByte}-${endByte}`,
  document,
  span: { path: document, startByte, endByte, startLine, endLine: startLine },
  pin,
});

/** Repo with: A = card v1 · B = use1 committed · C = card v1→v2 · D = use2 committed. */
function historyRepo() {
  const root = initRepo();
  writeFileSync(join(root, CARD), V1_CARD);
  const a = commit(root, "card v1");
  writeFileSync(join(root, "docs", "use1.md"), "{<An early gauge use. ^e_gauge>}\n");
  const b = commit(root, "use1");
  writeFileSync(join(root, CARD), V2_CARD);
  const c = commit(root, "card v2 narrow");
  writeFileSync(join(root, "docs", "use2.md"), "{<A later gauge use. ^e_gauge>}\n");
  const d = commit(root, "use2");
  return { root, a, b, c, d };
}

function resolver(root: string, git0: M.GitHistory | M.Lineage | null, lockActive: string | null) {
  const layer = parseRegistryFile(
    JSON.stringify({
      schemaVersion: "renown/registry@2",
      dimensions: {},
      tags: {},
      entities: { e_gauge: { card: CARD } },
    }),
  );
  if (!layer.ok) throw new Error("registry");
  const merged = mergeRegistryLayers([layer.layer]);
  if (!merged.ok) throw new Error("environment");
  const source = readFileSync(join(root, CARD), "utf8");
  const outcome = readCard(source, CARD, "e_gauge" as never, merged.environment);
  if (!outcome.ok) throw new Error("card unreadable");
  const lock =
    lockActive === null
      ? null
      : ({
          schema: "renown-lock/1",
          registryDigest: merged.environment.digest,
          handles: {
            e_gauge: {
              card: CARD,
              cardSha256: "0".repeat(64),
              activeVersion: lockActive,
              versions: outcome.card.versions.length,
              classes: [],
              frozen: false,
            },
          },
        } as never);
  return "shelf" in (git0 ?? {})
    ? M.createBindingResolver({ corpusRoot: root, lineage: git0 as M.Lineage, card: outcome.card, lock })
    : M.createBindingResolver({ corpusRoot: root, git: git0 as M.GitHistory | null, card: outcome.card, lock });
}

describe("systemGitHistory (§2.3 — the seam over real git)", () => {
  test("repoRoot finds the enclosing worktree and is null outside any repo", () => {
    const repo = initRepo();
    const history = M.systemGitHistory(ENV);
    expect(history.repoRoot(join(repo, "docs"))).toBe(repo);
    expect(history.repoRoot(mkdtempSync(join(tmpdir(), "ri-norepo-")))).toBeNull();
  });

  test("blameLine reports the committed line's sha and ISO time; uncommitted lines are null", () => {
    const { root, b } = historyRepo();
    const history = M.systemGitHistory(ENV);
    const blamed = history.blameLine(root, "docs/use1.md", 1);
    expect(blamed).not.toBeNull();
    expect(blamed!.sha).toBe(b);
    expect(blamed!.committedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
    writeFileSync(join(root, "docs", "fresh.md"), "{<Uncommitted gauge use. ^e_gauge>}\n");
    expect(history.blameLine(root, "docs/fresh.md", 1)).toBeNull();
  });

  test("log lists commits oldest first and fileAtCommit reproduces historical bytes", () => {
    const { root, a, c } = historyRepo();
    const history = M.systemGitHistory(ENV);
    const log = history.log(root, CARD);
    expect(log.map((entry) => entry.sha)).toEqual([a, c]);
    expect(history.fileAtCommit(root, CARD, a)).toBe(V1_CARD);
    expect(history.fileAtCommit(root, CARD, c)).toBe(V2_CARD);
    expect(history.fileAtCommit(root, "docs/absent.md", a)).toBeNull();
  });

  test("isAncestor is ancestor-or-equal; unexpected git failures throw RI005", () => {
    const { root, a, d } = historyRepo();
    const history = M.systemGitHistory(ENV);
    expect(history.isAncestor(root, a, d)).toBe(true);
    expect(history.isAncestor(root, d, a)).toBe(false);
    expect(history.isAncestor(root, a, a)).toBe(true);
    const nonRepo = mkdtempSync(join(tmpdir(), "ri-norepo-"));
    let thrown: unknown = null;
    try {
      history.log(nonRepo, CARD);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).not.toBeNull();
    expect((thrown as { code?: string }).code).toBe("RI005");
  });
});

describe("binding resolution (§2.3 pins 1–3)", () => {
  test("Lineage produces the same attribution bindings as the compatibility Git seam", () => {
    const { root } = historyRepo();
    const legacy = resolver(root, M.systemGitHistory(ENV), "def-v2");
    const lineage = resolver(root, M.systemLineage(ENV), "def-v2");
    for (const value of [occurrence("docs/use1.md", 20, 27, 1), occurrence("docs/use2.md", 19, 26, 1)]) {
      expect(lineage.resolve(value as never)).toEqual(legacy.resolve(value as never));
    }
  });

  test("history basis: each use binds the version active at its introduction commit", () => {
    const { root } = historyRepo();
    const resolve = resolver(root, M.systemGitHistory(ENV), "def-v2");
    const early = resolve.resolve(occurrence("docs/use1.md", 20, 27, 1) as never);
    expect(early).toEqual({ bound: true, version: "def-v1", class: "def-v1", basis: "history" } as never);
    const late = resolve.resolve(occurrence("docs/use2.md", 19, 26, 1) as never);
    expect(late).toEqual({ bound: true, version: "def-v2", class: "def-v2", basis: "history" } as never);
  });

  test("an explicit pin wins outright over history; a nonexistent pin is invalid-pin", () => {
    const { root } = historyRepo();
    const resolve = resolver(root, M.systemGitHistory(ENV), "def-v2");
    const pinned = resolve.resolve(occurrence("docs/use2.md", 19, 26, 1, "def-v1") as never);
    expect(pinned).toEqual({ bound: true, version: "def-v1", class: "def-v1", basis: "pin" } as never);
    const invalid = resolve.resolve(occurrence("docs/use2.md", 19, 26, 1, "def-v9") as never);
    expect(invalid).toEqual({ bound: false, reason: "invalid-pin" } as never);
  });

  test("worktree basis: an uncommitted occurrence binds the lock-active version", () => {
    const { root } = historyRepo();
    writeFileSync(join(root, "docs", "fresh.md"), "{<Uncommitted gauge use. ^e_gauge>}\n");
    const resolve = resolver(root, M.systemGitHistory(ENV), "def-v2");
    const fresh = resolve.resolve(occurrence("docs/fresh.md", 24, 31, 1) as never);
    expect(fresh).toEqual({ bound: true, version: "def-v2", class: "def-v2", basis: "worktree" } as never);
  });

  test("predates-card: an occurrence introduced before any version was active is unbound", () => {
    const root = initRepo();
    writeFileSync(join(root, "docs", "ancient.md"), "{<A pre-card gauge mention. ^e_gauge>}\n");
    commit(root, "ancient use");
    writeFileSync(join(root, CARD), V1_CARD);
    commit(root, "card arrives later");
    const resolve = resolver(root, M.systemGitHistory(ENV), "def-v1");
    const outcome = resolve.resolve(occurrence("docs/ancient.md", 25, 32, 1) as never);
    expect(outcome).toEqual({ bound: false, reason: "predates-card" } as never);
  });

  test("no-git degradation: unpinned uses are unbound; pins still bind", () => {
    const { root } = historyRepo();
    const resolve = resolver(root, null, "def-v2");
    expect(resolve.resolve(occurrence("docs/use1.md", 20, 27, 1) as never)).toEqual({
      bound: false,
      reason: "no-git",
    } as never);
    expect(resolve.resolve(occurrence("docs/use1.md", 20, 27, 1, "def-v1") as never)).toEqual({
      bound: true,
      version: "def-v1",
      class: "def-v1",
      basis: "pin",
    } as never);
  });

  test("no-versions: a resolver without a readable card or versions is honest", () => {
    const { root } = historyRepo();
    const resolve = M.createBindingResolver({ corpusRoot: root, git: M.systemGitHistory(ENV), card: null, lock: null });
    expect(resolve.resolve(occurrence("docs/use1.md", 20, 27, 1) as never)).toEqual({
      bound: false,
      reason: "no-versions",
    } as never);
  });

  test("the resolver memoizes: repeated resolution never repeats blame or history walks (§2.3 pin 4)", () => {
    const { root, a, b, c } = historyRepo();
    const real = M.systemGitHistory(ENV);
    let blameCalls = 0;
    let logCalls = 0;
    let fileCalls = 0;
    const counting: M.GitHistory = {
      repoRoot: (p) => real.repoRoot(p),
      blameLine: (r, p, l) => {
        blameCalls += 1;
        return real.blameLine(r, p, l);
      },
      log: (r, p) => {
        logCalls += 1;
        return real.log(r, p);
      },
      fileAtCommit: (r, p, sha) => {
        fileCalls += 1;
        return real.fileAtCommit(r, p, sha);
      },
      isAncestor: (r, x, y) => real.isAncestor(r, x, y),
    };
    const resolve = resolver(root, counting, "def-v2");
    const first = resolve.resolve(occurrence("docs/use1.md", 20, 27, 1) as never);
    const blameAfterFirst = blameCalls;
    const logAfterFirst = logCalls;
    const fileAfterFirst = fileCalls;
    const second = resolve.resolve(occurrence("docs/use1.md", 20, 27, 1) as never);
    expect(second).toEqual(first);
    expect(blameCalls).toBe(blameAfterFirst);
    // firstActive is computed once per card per process: a different occurrence
    // re-uses the memoized card history.
    resolve.resolve(occurrence("docs/use2.md", 19, 26, 1) as never);
    expect(logCalls).toBe(logAfterFirst);
    expect(fileCalls).toBe(fileAfterFirst);
    expect([a, b, c].length).toBe(3);
  });
});
