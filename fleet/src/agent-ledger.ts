/**
 * The agent-effectiveness ledger.
 *
 * {<One SQLite database, because SQLite is the most queryable thing this
 * program ships, answering the governing plan's Track L question: are scoped
 * agents landing work? Rows are written by the spawn driver; the raw database
 * lives under the gitignored `fleet/.local/`, and only redacted reports are
 * committed. ^decision ^ledger>}
 *
 * {<Two laws. The ledger sits OUTSIDE every agent scope — agents never read
 * their own scores, the same hygiene that protects the goodwill ledger. And
 * this is the concrete v1 of the writ redesign's run-writings
 * (writ-git-native-redesign.rn §9): the row shape below is deliberately
 * migratable into that model — a run is a run-writing, its files are the
 * deltas that run produced, and its outcome is the attestation over them — so
 * that when writ lands these records move rather than a second competing
 * system being built beside it. ^constraint ^ledger-laws ^migration>}
 *
 * {<PRODUCT and OWNER TIER are required columns, not optional richness: the
 * governing plan names five views (by agent, scope, product, owner tier,
 * venue) and pre-registers an owner-tier experiment. A schema missing either
 * forecloses two views and the experiment, so both are NOT NULL and refused
 * empty at insert. ^invariant ^required-dimensions>}
 */
import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

export type PreflightVerdictLabel = string;

export interface AgentRecord {
  readonly agentId: string;
  readonly model: string;
  readonly effort: string;
  readonly promptDigest: string;
  readonly promptPath: string;
}

export interface ScopeRecord {
  readonly scopeId: string;
  readonly manifestDigest: string;
  readonly policyDigest: string;
}

export interface RunStart {
  readonly runId: string;
  readonly agentId: string;
  readonly scopeId: string;
  readonly venue: string;
  readonly product: string;
  readonly ownerTier: string;
  readonly branch: string;
  readonly startedAt: string;
  readonly preflightVerdict: PreflightVerdictLabel;
}

export interface RunFinish {
  readonly runId: string;
  readonly endedAt: string;
  readonly exitCode: number | null;
  readonly memoryPeakKb: number | null;
  readonly queueWaitMs: number | null;
}

export interface OutcomeRecord {
  readonly runId: string;
  readonly gateVerdict: string;
  readonly attempts: number;
  readonly merged: boolean;
  readonly mergeCommit: string | null;
}

export interface RunRow extends RunStart {
  readonly endedAt: string | null;
  readonly exitCode: number | null;
  readonly memoryPeakKb: number | null;
  readonly queueWaitMs: number | null;
}

export interface SuccessRow {
  readonly judged: number;
  readonly merged: number;
  /**
   * {<`null` when nothing has been judged — NOT zero. A product whose runs are
   * all still in flight has no merge-success rate, and reporting one as 0
   * would read as total failure while reporting it as 1 would read as
   * flawless; both are claims the data does not support. ^invariant
   * ^no-opinion>}
   */
  readonly rate: number | null;
}

const SCHEMA: readonly string[] = Object.freeze([
  `CREATE TABLE agents (
     agent_id TEXT PRIMARY KEY, model TEXT NOT NULL, effort TEXT NOT NULL,
     prompt_digest TEXT NOT NULL, prompt_path TEXT NOT NULL, created_at TEXT NOT NULL)`,
  `CREATE TABLE scopes (
     scope_id TEXT PRIMARY KEY, manifest_digest TEXT NOT NULL, policy_digest TEXT NOT NULL)`,
  `CREATE TABLE runs (
     run_id TEXT PRIMARY KEY,
     agent_id TEXT NOT NULL REFERENCES agents(agent_id),
     scope_id TEXT NOT NULL REFERENCES scopes(scope_id),
     venue TEXT NOT NULL,
     product TEXT NOT NULL CHECK (length(product) > 0),
     owner_tier TEXT NOT NULL CHECK (length(owner_tier) > 0),
     branch TEXT NOT NULL,
     started_at TEXT NOT NULL, ended_at TEXT,
     exit_code INTEGER, preflight_verdict TEXT NOT NULL,
     memory_peak_kb INTEGER, queue_wait_ms INTEGER)`,
  `CREATE TABLE run_files (
     run_id TEXT NOT NULL REFERENCES runs(run_id), path TEXT NOT NULL,
     PRIMARY KEY (run_id, path))`,
  `CREATE TABLE outcomes (
     run_id TEXT PRIMARY KEY REFERENCES runs(run_id),
     gate_verdict TEXT NOT NULL, attempts INTEGER NOT NULL,
     merged INTEGER NOT NULL CHECK (merged IN (0, 1)), merge_commit TEXT)`,
]);

const CURRENT_VERSION = 1;

export class AgentLedger {
  readonly #db: Database;

  constructor(path: string) {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    this.#db = new Database(path, { create: true, readwrite: true });
    this.#db.exec("PRAGMA foreign_keys = ON");
    this.#db.exec("PRAGMA busy_timeout = 5000");
    const version = Number(
      (this.#db.prepare("PRAGMA user_version").get() as Record<string, unknown> | null)?.["user_version"] ?? 0,
    );
    if (version === 0) {
      this.#db.transaction(() => {
        for (const statement of SCHEMA) this.#db.exec(statement);
        this.#db.exec(`PRAGMA user_version = ${String(CURRENT_VERSION)}`);
      })();
    } else if (version !== CURRENT_VERSION) {
      throw new Error(`Unsupported agent ledger version ${String(version)}`);
    }
  }

  recordAgent(agent: AgentRecord): void {
    this.#db
      .prepare(
        `INSERT INTO agents (agent_id, model, effort, prompt_digest, prompt_path, created_at)
         VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(agent_id) DO NOTHING`,
      )
      .run(agent.agentId, agent.model, agent.effort, agent.promptDigest, agent.promptPath, new Date(0).toISOString());
  }

  recordScope(scope: ScopeRecord): void {
    this.#db
      .prepare(
        `INSERT INTO scopes (scope_id, manifest_digest, policy_digest) VALUES (?, ?, ?)
         ON CONFLICT(scope_id) DO NOTHING`,
      )
      .run(scope.scopeId, scope.manifestDigest, scope.policyDigest);
  }

  startRun(run: RunStart): string {
    this.#db
      .prepare(
        `INSERT INTO runs (run_id, agent_id, scope_id, venue, product, owner_tier, branch, started_at, preflight_verdict)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(run.runId, run.agentId, run.scopeId, run.venue, run.product, run.ownerTier, run.branch, run.startedAt, run.preflightVerdict);
    return run.runId;
  }

  finishRun(finish: RunFinish): void {
    this.#db
      .prepare(`UPDATE runs SET ended_at = ?, exit_code = ?, memory_peak_kb = ?, queue_wait_ms = ? WHERE run_id = ?`)
      .run(finish.endedAt, finish.exitCode, finish.memoryPeakKb, finish.queueWaitMs, finish.runId);
  }

  recordFiles(runId: string, paths: readonly string[]): void {
    const statement = this.#db.prepare(`INSERT INTO run_files (run_id, path) VALUES (?, ?) ON CONFLICT DO NOTHING`);
    this.#db.transaction(() => {
      for (const path of paths) statement.run(runId, path);
    })();
  }

  recordOutcome(outcome: OutcomeRecord): void {
    this.#db
      .prepare(
        `INSERT INTO outcomes (run_id, gate_verdict, attempts, merged, merge_commit) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(run_id) DO UPDATE SET gate_verdict = excluded.gate_verdict,
           attempts = excluded.attempts, merged = excluded.merged, merge_commit = excluded.merge_commit`,
      )
      .run(outcome.runId, outcome.gateVerdict, outcome.attempts, outcome.merged ? 1 : 0, outcome.mergeCommit);
  }

  getRun(runId: string): RunRow | null {
    const row = this.#db.prepare(`SELECT * FROM runs WHERE run_id = ?`).get(runId) as Record<string, unknown> | null;
    if (!row) return null;
    return {
      runId: String(row["run_id"]), agentId: String(row["agent_id"]), scopeId: String(row["scope_id"]),
      venue: String(row["venue"]), product: String(row["product"]), ownerTier: String(row["owner_tier"]),
      branch: String(row["branch"]), startedAt: String(row["started_at"]),
      preflightVerdict: String(row["preflight_verdict"]),
      endedAt: row["ended_at"] === null ? null : String(row["ended_at"]),
      exitCode: row["exit_code"] === null ? null : Number(row["exit_code"]),
      memoryPeakKb: row["memory_peak_kb"] === null ? null : Number(row["memory_peak_kb"]),
      queueWaitMs: row["queue_wait_ms"] === null ? null : Number(row["queue_wait_ms"]),
    };
  }

  filesFor(runId: string): readonly string[] {
    return (this.#db.prepare(`SELECT path FROM run_files WHERE run_id = ? ORDER BY path`).all(runId) as Record<string, unknown>[])
      .map((row) => String(row["path"]));
  }

  /**
   * {<Merge success counts only JUDGED runs — those with an outcome row. A run
   * still in flight, or one nobody gated, is neither a success nor a failure,
   * and defaulting it either way would let an unreviewed fleet report a rate.
   * ^invariant ^anti-vacuity>}
   */
  #successBy(column: "product" | "owner_tier" | "agent_id" | "scope_id" | "venue"): readonly (SuccessRow & Record<string, string>)[] {
    const rows = this.#db
      .prepare(
        `SELECT r.${column} AS key,
                COUNT(o.run_id) AS judged,
                COALESCE(SUM(o.merged), 0) AS merged
         FROM runs r LEFT JOIN outcomes o ON o.run_id = r.run_id
         GROUP BY r.${column} ORDER BY r.${column}`,
      )
      .all() as Record<string, unknown>[];
    return rows.map((row) => {
      const judged = Number(row["judged"]);
      const merged = Number(row["merged"]);
      return { key: String(row["key"]), judged, merged, rate: judged === 0 ? null : merged / judged } as unknown as SuccessRow & Record<string, string>;
    });
  }

  mergeSuccessByProduct(): readonly (SuccessRow & { readonly product: string })[] {
    return this.#successBy("product").map((row) => ({ product: row["key"]!, judged: row.judged, merged: row.merged, rate: row.rate }));
  }

  mergeSuccessByOwnerTier(): readonly (SuccessRow & { readonly ownerTier: string })[] {
    return this.#successBy("owner_tier").map((row) => ({ ownerTier: row["key"]!, judged: row.judged, merged: row.merged, rate: row.rate }));
  }

  mergeSuccessByAgent(): readonly (SuccessRow & { readonly agentId: string })[] {
    return this.#successBy("agent_id").map((row) => ({ agentId: row["key"]!, judged: row.judged, merged: row.merged, rate: row.rate }));
  }

  mergeSuccessByScope(): readonly (SuccessRow & { readonly scopeId: string })[] {
    return this.#successBy("scope_id").map((row) => ({ scopeId: row["key"]!, judged: row.judged, merged: row.merged, rate: row.rate }));
  }

  mergeSuccessByVenue(): readonly (SuccessRow & { readonly venue: string })[] {
    return this.#successBy("venue").map((row) => ({ venue: row["key"]!, judged: row.judged, merged: row.merged, rate: row.rate }));
  }

  /**
   * {<The peak number of runs whose windows overlapped — the evidence the
   * acceptance line needs that a fleet ran CONCURRENTLY rather than as a queue
   * of one, and the denominator the queue-wait resize signal is read against.
   * ^decision ^concurrency>}
   */
  maxConcurrent(): number {
    const rows = this.#db.prepare(`SELECT started_at, ended_at FROM runs`).all() as Record<string, unknown>[];
    const edges: { at: string; delta: number }[] = [];
    for (const row of rows) {
      edges.push({ at: String(row["started_at"]), delta: 1 });
      if (row["ended_at"] !== null) edges.push({ at: String(row["ended_at"]), delta: -1 });
    }
    edges.sort((a, b) => (a.at === b.at ? a.delta - b.delta : a.at < b.at ? -1 : 1));
    let live = 0;
    let peak = 0;
    for (const edge of edges) {
      live += edge.delta;
      if (live > peak) peak = live;
    }
    return peak;
  }
}
