/** Append-only Sprint run history on the shared SQLite seam. */
import {
  SqliteError,
  migrate,
  openDatabase,
  resolveDatabasePath,
  type Migration,
  type SqliteDatabase,
  type SqliteRow,
} from "@soverain/soverain-sqlite";
import { canonicalJson, sha256, SprintError, type Clock, type CompoundNoun, type IsoUtcTimestamp, type Sha256Hex } from "./types.js";
import { canonicalManifest, type RunManifest } from "./manifest.js";
import type { JudgmentReason, Verdict } from "./judge.js";

export const RUN_MIGRATIONS: readonly Migration[] = Object.freeze([
  Object.freeze({
    version: 1,
    statements: Object.freeze([
      "CREATE TABLE runs (run_id TEXT PRIMARY KEY, chain_noun TEXT NOT NULL, chain_digest TEXT NOT NULL, manifest TEXT NOT NULL, status TEXT NOT NULL, started_at TEXT NOT NULL, ended_at TEXT)",
      "CREATE TABLE run_steps (run_id TEXT NOT NULL REFERENCES runs(run_id), ordinal INTEGER NOT NULL, noun TEXT NOT NULL, spine_digest TEXT NOT NULL, status TEXT NOT NULL, gate INTEGER NOT NULL, exit_code INTEGER, signal TEXT, timed_out INTEGER NOT NULL, stdout_digest TEXT, stderr_digest TEXT, evidence TEXT NOT NULL, ignored_evidence INTEGER NOT NULL, judge_verdict TEXT, judge_reason TEXT, judgment TEXT, started_at TEXT NOT NULL, ended_at TEXT, PRIMARY KEY (run_id, ordinal))",
      "CREATE TABLE proposals (proposal_id TEXT PRIMARY KEY, run_id TEXT NOT NULL REFERENCES runs(run_id), ordinal INTEGER NOT NULL, kind TEXT NOT NULL, current_spine_digest TEXT NOT NULL, text TEXT NOT NULL, rationale TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL)",
    ]),
  }),
]);

export interface StoreOptions {
  readonly db?: string;
  readonly env: Readonly<Record<string, string | undefined>>;
}

export type RunStatus = "running" | "passed" | "failed" | "blocked";
export type StepStatus = "pending" | "passed" | "failed" | "blocked" | "skipped";

export interface RunRecord {
  readonly runId: string;
  readonly chainNoun: CompoundNoun;
  readonly chainDigest: Sha256Hex;
  readonly manifest: string;
  readonly status: RunStatus;
  readonly startedAt: IsoUtcTimestamp;
  readonly endedAt: IsoUtcTimestamp | null;
}

export interface StepRecord {
  readonly runId: string;
  readonly ordinal: number;
  readonly noun: CompoundNoun;
  readonly spineDigest: Sha256Hex;
  readonly status: StepStatus;
  readonly gate: boolean;
  readonly exitCode: number | null;
  readonly signal: string | null;
  readonly timedOut: boolean;
  readonly stdoutDigest: Sha256Hex | null;
  readonly stderrDigest: Sha256Hex | null;
  readonly evidence: readonly string[];
  readonly ignoredEvidence: number;
  readonly judgeVerdict: Verdict | null;
  readonly judgeReason: JudgmentReason | null;
  readonly judgment: string | null;
  readonly startedAt: IsoUtcTimestamp;
  readonly endedAt: IsoUtcTimestamp | null;
}

export interface ProposalInput {
  readonly runId: string;
  readonly ordinal: number;
  readonly currentSpineDigest: Sha256Hex;
  readonly text: string;
  readonly rationale: string;
}

export interface ProposalRecord extends ProposalInput {
  readonly proposalId: string;
  readonly kind: "spine-improvement";
  readonly status: "proposed";
  readonly createdAt: IsoUtcTimestamp;
}

function asString(row: SqliteRow, key: string): string {
  const value = row[key];
  if (typeof value !== "string") throw new SprintError("SP101", `invalid ${key} in run store`);
  return value;
}

function nullableString(row: SqliteRow, key: string): string | null {
  const value = row[key];
  return value === null ? null : asString(row, key);
}

function runRecord(row: SqliteRow): RunRecord {
  return Object.freeze({
    runId: asString(row, "run_id"),
    chainNoun: asString(row, "chain_noun") as CompoundNoun,
    chainDigest: asString(row, "chain_digest") as Sha256Hex,
    manifest: asString(row, "manifest"),
    status: asString(row, "status") as RunStatus,
    startedAt: asString(row, "started_at") as IsoUtcTimestamp,
    endedAt: nullableString(row, "ended_at") as IsoUtcTimestamp | null,
  });
}

function stepRecord(row: SqliteRow): StepRecord {
  return Object.freeze({
    runId: asString(row, "run_id"),
    ordinal: Number(row["ordinal"]),
    noun: asString(row, "noun") as CompoundNoun,
    spineDigest: asString(row, "spine_digest") as Sha256Hex,
    status: asString(row, "status") as StepStatus,
    gate: Number(row["gate"]) === 1,
    exitCode: row["exit_code"] === null ? null : Number(row["exit_code"]),
    signal: nullableString(row, "signal"),
    timedOut: Number(row["timed_out"]) === 1,
    stdoutDigest: nullableString(row, "stdout_digest") as Sha256Hex | null,
    stderrDigest: nullableString(row, "stderr_digest") as Sha256Hex | null,
    evidence: Object.freeze(JSON.parse(asString(row, "evidence")) as string[]),
    ignoredEvidence: Number(row["ignored_evidence"]),
    judgeVerdict: nullableString(row, "judge_verdict") as Verdict | null,
    judgeReason: nullableString(row, "judge_reason") as JudgmentReason | null,
    judgment: nullableString(row, "judgment"),
    startedAt: asString(row, "started_at") as IsoUtcTimestamp,
    endedAt: nullableString(row, "ended_at") as IsoUtcTimestamp | null,
  });
}

function proposalRecord(row: SqliteRow): ProposalRecord {
  return Object.freeze({
    proposalId: asString(row, "proposal_id"),
    runId: asString(row, "run_id"),
    ordinal: Number(row["ordinal"]),
    kind: "spine-improvement",
    currentSpineDigest: asString(row, "current_spine_digest") as Sha256Hex,
    text: asString(row, "text"),
    rationale: asString(row, "rationale"),
    status: "proposed",
    createdAt: asString(row, "created_at") as IsoUtcTimestamp,
  });
}

export class RunStore {
  readonly #db: SqliteDatabase;

  constructor(options: StoreOptions) {
    try {
      this.#db = openDatabase(options.db ?? resolveDatabasePath("sprint", "runs.db", options.env));
      migrate(this.#db, RUN_MIGRATIONS);
    } catch (error) {
      throw new SprintError("SP101", error instanceof Error ? error.message : "run-store open failed", { cause: error });
    }
  }

  openRun(manifest: RunManifest, clock: Clock): { readonly resumed: boolean; readonly record: RunRecord } {
    try {
      const bytes = canonicalManifest(manifest);
      const found = this.#db.prepare("SELECT * FROM runs WHERE run_id = ?").get(manifest.runId);
      if (found !== undefined) {
        const record = runRecord(found);
        if (record.manifest !== bytes) throw new SprintError("SP009", `stored manifest drift for ${manifest.runId}`);
        this.#db.prepare("UPDATE runs SET status = ?, ended_at = NULL WHERE run_id = ?").run("running", manifest.runId);
        return { resumed: true, record: Object.freeze({ ...record, status: "running", endedAt: null }) };
      }
      this.#db
        .prepare("INSERT INTO runs (run_id, chain_noun, chain_digest, manifest, status, started_at, ended_at) VALUES (?, ?, ?, ?, ?, ?, NULL)")
        .run(manifest.runId, manifest.chainNoun, manifest.chainDigest, bytes, "running", clock.now());
      return { resumed: false, record: this.readRun(manifest.runId)! };
    } catch (error) {
      if (error instanceof SprintError) throw error;
      throw new SprintError("SP101", error instanceof SqliteError ? error.message : "openRun failed", { cause: error });
    }
  }

  readRun(runId: string): RunRecord | null {
    try {
      const row = this.#db.prepare("SELECT * FROM runs WHERE run_id = ?").get(runId);
      return row === undefined ? null : runRecord(row);
    } catch (error) {
      throw new SprintError("SP101", "readRun failed", { cause: error });
    }
  }

  readSteps(runId: string): readonly StepRecord[] {
    try {
      return Object.freeze(this.#db.prepare("SELECT * FROM run_steps WHERE run_id = ? ORDER BY ordinal ASC").all(runId).map(stepRecord));
    } catch (error) {
      throw new SprintError("SP101", "readSteps failed", { cause: error });
    }
  }

  recordStep(record: StepRecord): void {
    try {
      const current = this.#db.prepare("SELECT status FROM run_steps WHERE run_id = ? AND ordinal = ?").get(record.runId, record.ordinal);
      if (current !== undefined && current["status"] !== "pending") {
        throw new SprintError("SP101", `terminal step ${record.runId}#${record.ordinal} is immutable`);
      }
      if (current !== undefined) this.#db.prepare("DELETE FROM run_steps WHERE run_id = ? AND ordinal = ? AND status = 'pending'").run(record.runId, record.ordinal);
      this.#db
        .prepare("INSERT INTO run_steps (run_id, ordinal, noun, spine_digest, status, gate, exit_code, signal, timed_out, stdout_digest, stderr_digest, evidence, ignored_evidence, judge_verdict, judge_reason, judgment, started_at, ended_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .run(
          record.runId,
          record.ordinal,
          record.noun,
          record.spineDigest,
          record.status,
          record.gate ? 1 : 0,
          record.exitCode,
          record.signal,
          record.timedOut ? 1 : 0,
          record.stdoutDigest,
          record.stderrDigest,
          canonicalJson([...record.evidence]),
          record.ignoredEvidence,
          record.judgeVerdict,
          record.judgeReason,
          record.judgment,
          record.startedAt,
          record.endedAt,
        );
    } catch (error) {
      if (error instanceof SprintError) throw error;
      throw new SprintError("SP101", "recordStep failed", { cause: error });
    }
  }

  closeRun(runId: string, status: RunStatus, clock: Clock): void {
    try {
      this.#db.prepare("UPDATE runs SET status = ?, ended_at = ? WHERE run_id = ?").run(status, clock.now(), runId);
    } catch (error) {
      throw new SprintError("SP101", "closeRun failed", { cause: error });
    }
  }

  recordProposal(input: ProposalInput, clock: Clock): string {
    const proposalId = sha256(canonicalJson({ ordinal: input.ordinal, runId: input.runId, text: input.text }));
    try {
      this.#db
        .prepare("INSERT OR IGNORE INTO proposals (proposal_id, run_id, ordinal, kind, current_spine_digest, text, rationale, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .run(proposalId, input.runId, input.ordinal, "spine-improvement", input.currentSpineDigest, input.text, input.rationale, "proposed", clock.now());
      return proposalId;
    } catch (error) {
      throw new SprintError("SP101", "recordProposal failed", { cause: error });
    }
  }

  listProposals(filter?: { readonly runId?: string }): readonly ProposalRecord[] {
    try {
      const rows = filter?.runId === undefined
        ? this.#db.prepare("SELECT * FROM proposals ORDER BY run_id ASC, ordinal ASC, proposal_id ASC").all()
        : this.#db.prepare("SELECT * FROM proposals WHERE run_id = ? ORDER BY run_id ASC, ordinal ASC, proposal_id ASC").all(filter.runId);
      return Object.freeze(rows.map(proposalRecord));
    } catch (error) {
      throw new SprintError("SP101", "listProposals failed", { cause: error });
    }
  }

  listRuns(limit: number): readonly RunRecord[] {
    if (!Number.isInteger(limit) || limit < 0) throw new SprintError("SP101", "run list limit must be a non-negative integer");
    try {
      return Object.freeze(this.#db.prepare("SELECT * FROM runs ORDER BY started_at DESC, run_id DESC LIMIT ?").all(limit).map(runRecord));
    } catch (error) {
      throw new SprintError("SP101", "listRuns failed", { cause: error });
    }
  }

  close(): void {
    this.#db.close();
  }
}
