/**
 * One logical desk commit across N repositories.
 *
 * Contract: specs/contracts/m4-interfaces.rn §5 — preflight *all* repos before
 * touching any of them (§5 pin 1); a `writId` that is a pure function of the
 * definition and the per-repo baselines, never of where the repos happen to sit
 * on disk (pin 2); apply in sorted-root order behind a TOCTOU fence that
 * re-snapshots and compares against the baseline (pin 3, WR006); exactly
 * `writ/desks.json` + `writ/desks.ts` staged per repo, byte-identical
 * everywhere (pins 3–4); first failure stops the sequence with earlier repos
 * left committed, later repos `skipped`, and WR008 carrying the report.
 * Normative: authority-model-1.0.md §7 (snapshot consistency — membership is
 * read from HEAD, so the fence compares two HEAD-derived digests).
 *
 * Three things this module deliberately does *not* do. It never rolls back: a
 * partial apply is reported, not undone, because rewriting a repo's history to
 * hide a failure is worse than naming it — the report plus the `writId` make
 * manual repair mechanical (§5 pin 3). It never touches a path the plan did not
 * name: `git add` receives exactly the two writ files, so a user's untracked
 * work in the same tree is left exactly where it was. And it never grants —
 * a plan is a name, a store and some digests (§0).
 *
 * Every git effect flows through the injected runner (§0 purity): this module
 * never touches `node:child_process`.
 */
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  DESKS_MODULE_PATH,
  DESK_STORE_PATH,
  generateDesksModule,
  readDeskStore,
  upsertDesk,
  writeDeskStore,
  type DeskStore,
  type DeskStoreEntry,
} from "./codegen.js";
import {
  desk,
  deskDefinitionDigest,
  snapshotDesk,
  type DeskDefinition,
  type DeskSnapshot,
} from "./desk.js";
import {
  captured,
  invoke,
  issue,
  openLibrary,
  WritError,
  type GitRunner,
  type Library,
  type WrIssue,
} from "./git.js";
import { renderMessage } from "./track.js";

// ─── §5 surface ──────────────────────────────────────────────────────────────

export interface RepoTarget {
  readonly root: string;
}

/** The desk as it stood in one repo at plan time — the fence's left-hand side. */
export interface PlannedRepo {
  readonly root: string;
  readonly baseline: DeskSnapshot;
}

export interface CrossRepoPlan {
  readonly writId: string;
  /** The post-upsert store to land, identical in every repo (§5 pin 4). */
  readonly store: DeskStore;
  /** Sorted by root — also the apply order (§5 pin 3). */
  readonly repos: readonly PlannedRepo[];
}

export type PlanOutcome =
  | { readonly ok: true; readonly plan: CrossRepoPlan }
  | { readonly ok: false; readonly errors: readonly WrIssue[] };

export interface RepoResult {
  readonly root: string;
  readonly status: "committed" | "skipped" | "failed";
  readonly commitId: string | null;
  readonly detail: string;
}

export interface ApplyReport {
  readonly writId: string;
  readonly results: readonly RepoResult[];
  readonly complete: boolean;
}

export type ApplyOutcome =
  | { readonly ok: true; readonly report: ApplyReport }
  | { readonly ok: false; readonly errors: readonly WrIssue[]; readonly report: ApplyReport | null };

// ─── shared helpers ──────────────────────────────────────────────────────────

/**
 * Canonical JSON, the same reading `desk.ts` §3.3 uses: keys sorted
 * recursively, `JSON.stringify` escaping, no insignificant whitespace, a
 * single line. Digest inputs are built here rather than imported so the pinned
 * `writId` bytes are readable in one place.
 */
function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry)}`);
    return `{${entries.join(",")}}`;
  }
  return JSON.stringify(value);
}

const sha256Hex = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex");

/** Default string order — the same comparison `Array.prototype.sort` applies. */
const byString = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** §1 pin 1: writ's own identity on every commit it makes, never the ambient one. */
const IDENTITY: readonly string[] = [
  "-c",
  "user.name=writ",
  "-c",
  "user.email=writ@soverain.local",
  "-c",
  "commit.gpgsign=false",
];

// ─── §5.1 preflight-all ──────────────────────────────────────────────────────

/**
 * The base store the definition is upserted into: every target repo's existing
 * desks, unioned.
 *
 * A cross-repo commit lands one store in N repos, so a repo that already knows
 * desks the others do not must not have them silently deleted by the landing.
 * Where two repos disagree about what a desk *is*, there is no honest single
 * store to land, and preflight fails closed (WR007) rather than picking a
 * winner — the same instinct as pin 1's dirty-worktree refusal.
 */
function unionStores(
  libraries: readonly Library[],
  errors: WrIssue[],
): DeskStore | null {
  const merged = new Map<string, { readonly entry: DeskStoreEntry; readonly root: string }>();
  let readable = true;

  libraries.forEach((library, index) => {
    const outcome = readDeskStore(library);
    if (!outcome.ok) {
      readable = false;
      for (const rejected of outcome.errors) {
        errors.push(
          issue(rejected.code, ["repos", index, ...rejected.path], `${library.root}: ${rejected.message}`),
        );
      }
      return;
    }
    for (const entry of outcome.store.desks) {
      const held = merged.get(entry.name);
      if (held === undefined) {
        merged.set(entry.name, { entry, root: library.root });
        continue;
      }
      if (canonicalJson(held.entry) !== canonicalJson(entry)) {
        readable = false;
        errors.push(
          issue(
            "WR007",
            ["repos", index, "desks", entry.name],
            `desk ${JSON.stringify(entry.name)} differs between ${held.root} and ${library.root}; ` +
              "reconcile the stores before a cross-repo commit",
          ),
        );
      }
    }
  });

  if (!readable) return null;
  return Object.freeze({
    schemaVersion: "writ/desks@1" as const,
    desks: Object.freeze([...merged.values()].map(({ entry }) => entry).sort((a, b) => byString(a.name, b.name))),
  });
}

/**
 * §5 pin 2, pinned: sha256 (lowercase hex) of the canonical JSON of
 * `{ definitionDigest, baselines: [{ index, snapshotDigest }…] }`.
 *
 * The index is the repo's position in the sorted apply order, so the identity
 * of a cross-repo commit is fixed by *what* is being landed and *what each repo
 * looked like* — never by where those repos are checked out. Two developers
 * planning the same landing over the same content therefore compute the same
 * `writId`, which is what lets the N commits be recognised afterwards as one.
 */
function computeWritId(definitionDigest: string, baselines: readonly DeskSnapshot[]): string {
  return sha256Hex(
    canonicalJson({
      definitionDigest,
      baselines: baselines.map((snapshot, index) => ({ index, snapshotDigest: snapshot.digest })),
    }),
  );
}

/**
 * Opens every repo, requires every worktree clean, snapshots the desk in each,
 * and computes the store and `writId` to land. Nothing is written and no repo
 * is touched — a plan is a read (§5 pin 1).
 *
 * Failures are gathered a stage at a time rather than one repo at a time: a
 * caller staring at three dirty repos should be told about all three, not made
 * to fix them one run at a time. Stages stop at the first that fails, because a
 * root that is not a repository has no worktree to call clean.
 */
export function planDeskCommit(
  repos: readonly RepoTarget[],
  definition: DeskDefinition,
  runner: GitRunner,
): PlanOutcome {
  if (!Array.isArray(repos)) {
    throw new WritError("WR001", "planDeskCommit takes an array of repo targets");
  }
  const targets = [...repos].sort((a, b) => byString(a.root, b.root));

  // Stage 1 — every root is a writ library (WR001).
  const opened: Library[] = [];
  const openErrors: WrIssue[] = [];
  targets.forEach((target, index) => {
    const outcome = openLibrary(target.root, runner);
    if (!outcome.ok) {
      for (const rejected of outcome.errors) openErrors.push(issue(rejected.code, ["repos", index], rejected.message));
      return;
    }
    opened.push(outcome.library);
  });
  if (openErrors.length > 0) return { ok: false, errors: Object.freeze(openErrors) };

  // Stage 2 — every worktree is clean (WR005, naming each dirty root).
  const dirtyErrors: WrIssue[] = [];
  opened.forEach((library, index) => {
    const status = invoke(runner, library.root, ["status", "--porcelain"]);
    if (status.exitCode !== 0) {
      dirtyErrors.push(
        issue("WR002", ["repos", index], `git status failed at ${library.root}: ${captured(status)}`),
      );
      return;
    }
    if (status.stdout.trim() !== "") {
      dirtyErrors.push(
        issue(
          "WR005",
          ["repos", index],
          `dirty worktree at ${library.root}; commit or stash before a cross-repo desk commit`,
        ),
      );
    }
  });
  if (dirtyErrors.length > 0) return { ok: false, errors: Object.freeze(dirtyErrors) };

  // Stage 3 — the desk as it stands in each repo, and the store to land.
  const snapshotErrors: WrIssue[] = [];
  const planned: PlannedRepo[] = [];
  opened.forEach((library, index) => {
    const outcome = snapshotDesk(library, definition);
    if (!outcome.ok) {
      for (const rejected of outcome.errors) {
        snapshotErrors.push(issue(rejected.code, ["repos", index], `${library.root}: ${rejected.message}`));
      }
      return;
    }
    planned.push(Object.freeze({ root: library.root, baseline: outcome.snapshot }));
  });

  const base = unionStores(opened, snapshotErrors);
  if (snapshotErrors.length > 0 || base === null) return { ok: false, errors: Object.freeze(snapshotErrors) };

  const baselines = planned.map((repo) => repo.baseline);
  return {
    ok: true,
    plan: Object.freeze({
      writId: computeWritId(deskDefinitionDigest(definition), baselines),
      store: upsertDesk(base, definition),
      repos: Object.freeze(planned),
    }),
  };
}

// ─── §5.3–§5.4 apply ─────────────────────────────────────────────────────────

function result(
  root: string,
  status: RepoResult["status"],
  commitId: string | null,
  detail: string,
): RepoResult {
  return Object.freeze({ root, status, commitId, detail });
}

/**
 * The definition to re-snapshot against, recovered from the plan's store.
 *
 * The plan carries the store rather than the `DeskDefinition` because the store
 * is what lands; §4 pin 1 makes it the source of truth, so reading the
 * definition back out of it is the honest direction. A recovered definition
 * whose digest does not match the baseline means the plan is internally
 * inconsistent — hand-assembled, or stale against a changed store — and that is
 * refused before any repo is written to.
 */
function definitionFor(plan: CrossRepoPlan, baseline: DeskSnapshot): DeskDefinition | string {
  const entry = plan.store.desks.find((candidate) => candidate.name === baseline.desk);
  if (entry === undefined) {
    return `plan store carries no desk named ${JSON.stringify(baseline.desk)}`;
  }
  let definition: DeskDefinition;
  try {
    definition = desk({ name: entry.name, rule: entry.rule, guidance: entry.guidance });
  } catch (thrown) {
    return thrown instanceof Error ? thrown.message : String(thrown);
  }
  const digest = deskDefinitionDigest(definition);
  if (digest !== baseline.definitionDigest) {
    return `plan store desk ${JSON.stringify(baseline.desk)} (${digest}) is not the planned definition (${baseline.definitionDigest})`;
  }
  return definition;
}

/**
 * Lands the plan's store and regenerated module in one repo, staging exactly
 * the two writ paths.
 *
 * The fence comes first: HEAD is re-read and re-evaluated, and a digest that no
 * longer matches the baseline means the desk moved between plan and apply. That
 * is WR006 and the repo is left completely untouched — the write below never
 * runs, so a stale repo does not even acquire a modified `writ/desks.json`.
 */
function applyToRepo(plan: CrossRepoPlan, repo: PlannedRepo, subject: string, runner: GitRunner): RepoResult {
  const { root, baseline } = repo;

  const opened = openLibrary(root, runner);
  if (!opened.ok) return result(root, "failed", null, opened.errors.map((rejected) => rejected.message).join("; "));
  const library = opened.library;

  const recovered = definitionFor(plan, baseline);
  if (typeof recovered === "string") return result(root, "failed", null, `WR007: ${recovered}`);

  // §5 pin 3 — the TOCTOU fence (authority-model-1.0 §7).
  const fresh = snapshotDesk(library, recovered);
  if (!fresh.ok) {
    return result(root, "failed", null, fresh.errors.map((rejected) => `${rejected.code}: ${rejected.message}`).join("; "));
  }
  if (fresh.snapshot.digest !== baseline.digest) {
    return result(
      root,
      "failed",
      null,
      `WR006: stale snapshot at ${root} — the desk ${JSON.stringify(baseline.desk)} moved between plan ` +
        `(${baseline.digest}) and apply (${fresh.snapshot.digest})`,
    );
  }

  // §5 pin 4 — the same store, so the same bytes, in every repo.
  try {
    writeDeskStore(library, plan.store);
    writeFileSync(join(root, DESKS_MODULE_PATH), generateDesksModule(plan.store), "utf8");
  } catch (thrown) {
    return result(root, "failed", null, `WR002: ${thrown instanceof Error ? thrown.message : String(thrown)}`);
  }

  // §5 pin 3 — exactly these two paths reach the index; `--` keeps a path that
  // looks like an option a path, and no `-a` ever reaches `commit`.
  const added = invoke(runner, root, ["add", "--", DESK_STORE_PATH, DESKS_MODULE_PATH]);
  if (added.exitCode !== 0) {
    return result(root, "failed", null, `WR002: git add failed at ${root}: ${captured(added)}`);
  }

  const message = renderMessage({
    verb: "desk-commit",
    subject,
    meta: {
      writId: plan.writId,
      desk: baseline.desk,
      definitionDigest: baseline.definitionDigest,
      snapshotDigest: fresh.snapshot.digest,
    },
  });
  const committed = invoke(runner, root, [...IDENTITY, "commit", "-m", message]);
  if (committed.exitCode !== 0) {
    return result(root, "failed", null, `WR002: git commit failed at ${root}: ${captured(committed)}`);
  }

  const head = invoke(runner, root, ["rev-parse", "--verify", "HEAD"]);
  if (head.exitCode !== 0) {
    return result(root, "failed", null, `WR002: git rev-parse failed at ${root}: ${captured(head)}`);
  }
  return result(root, "committed", head.stdout.trim(), `landed ${DESK_STORE_PATH} and ${DESKS_MODULE_PATH}`);
}

/**
 * Applies the plan in sorted-root order, stopping at the first failure.
 *
 * There is no rollback and no compensating commit: repos already landed keep
 * their commit, the rest are `skipped`, and the outcome is `ok:false` with
 * WR008 carrying the whole report (§5 pin 3). Every landed commit names the
 * same `writId`, so the operator repairing the tail can find the head of the
 * landing in each repo with one `git log --grep`.
 */
export function applyDeskCommit(plan: CrossRepoPlan, subject: string, runner: GitRunner): ApplyOutcome {
  const results: RepoResult[] = [];
  const errors: WrIssue[] = [];
  let stopped = false;

  plan.repos.forEach((repo, index) => {
    if (stopped) {
      results.push(result(repo.root, "skipped", null, "skipped: an earlier repo in the landing failed"));
      return;
    }
    const outcome = applyToRepo(plan, repo, subject, runner);
    results.push(outcome);
    if (outcome.status !== "committed") {
      stopped = true;
      const code = /^(WR\d{3}):/.exec(outcome.detail)?.[1] as WrIssue["code"] | undefined;
      errors.push(issue(code ?? "WR002", ["repos", index], outcome.detail));
    }
  });

  const complete = !stopped && results.every((entry) => entry.status === "committed");
  const report: ApplyReport = Object.freeze({
    writId: plan.writId,
    results: Object.freeze(results),
    complete,
  });

  if (complete) return { ok: true, report };

  const committed = results.filter((entry) => entry.status === "committed").length;
  const skipped = results.filter((entry) => entry.status === "skipped").length;
  errors.push(
    issue(
      "WR008",
      ["repos"],
      `cross-repo apply incomplete for writId ${plan.writId}: ${committed} committed, ` +
        `${results.length - committed - skipped} failed, ${skipped} skipped — no rollback was performed`,
    ),
  );
  return { ok: false, errors: Object.freeze(errors), report };
}
