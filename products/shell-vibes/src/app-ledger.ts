import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative } from "node:path";

import {
  APP_STATE_SCHEMA,
  type AppRequest,
  type AppReview,
  type AppRunStatus,
  type AppState,
  type Approval,
  type BuildCandidate,
  type CapabilityManifest,
  type ChangeSet,
  type CheckSet,
  type CloseoutReceipt,
  type ContextPack,
  type MemoirRecord,
  type ProposeQuestion,
  type RenownCompanion,
  type RunBundle,
  type WorkspaceSnapshot,
} from "./app-types.ts";
import type { AppPaths } from "./app-home.ts";
import { atomicWrite, canonicalJson, readJson, sha256 } from "./canonical.ts";
import type { ProposalSet, SchellingReport } from "./types.ts";

const TRANSITIONS: Readonly<Record<AppRunStatus, readonly AppRunStatus[]>> = Object.freeze({
  draft: ["compiling-context", "refused"],
  "compiling-context": ["questioning", "proposing", "refused"],
  questioning: ["proposing", "refused"],
  proposing: ["building", "refused"],
  building: ["awaiting-review", "refused"],
  "awaiting-review": ["building", "reviewed", "schelling", "refused"],
  reviewed: ["schelling", "building", "refused"],
  schelling: ["awaiting-review", "ready-to-closeout", "refused"],
  "ready-to-closeout": ["building", "applying", "refused"],
  applying: ["closed-out", "recovery-required"],
  "closed-out": ["applying", "recovery-required"],
  refused: [],
  "recovery-required": ["closed-out"],
});

function git(root: string, ...args: string[]): string {
  const result = Bun.spawnSync(["git", ...args], { cwd: root, stdout: "pipe", stderr: "pipe" });
  if (result.exitCode !== 0) throw new Error(`git ${args.join(" ")} failed: ${result.stderr.toString().trim()}`);
  return result.stdout.toString().trim();
}

function optionalJson<T>(path: string): T | null {
  return existsSync(path) ? readJson<T>(path) : null;
}

function artifactSchema(value: unknown): string {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return "shell-vibes/unknown@1";
  const schema = (value as Record<string, unknown>).schema;
  return typeof schema === "string" ? schema : "shell-vibes/unknown@1";
}

function artifactDigest(value: unknown): string {
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    const digest = (value as Record<string, unknown>).digest;
    if (typeof digest === "string" && /^[0-9a-f]{64}$/.test(digest)) return digest;
  }
  return sha256(canonicalJson(value));
}

export class AppLedger {
  constructor(readonly paths: AppPaths) {}

  initialize(): void {
    if (!existsSync(join(this.paths.ledger, ".git"))) {
      git(this.paths.ledger, "init", "--quiet");
      git(this.paths.ledger, "config", "user.name", "Shell Vibes Writ");
      git(this.paths.ledger, "config", "user.email", "shell-vibes@local.invalid");
      git(this.paths.ledger, "config", "commit.gpgsign", "false");
      git(this.paths.ledger, "config", "core.fsmonitor", "false");
      const readme = [
        "# Shell Vibes local Writ ledger",
        "",
        "This repository records semantic run artifacts and immutable lineage.",
        "Keys, CSRF tokens, private corpus material, raw prompts, model logs, and candidate bytes are stored in the sibling runtime directory and are never committed.",
        "",
      ].join("\n");
      writeFileSync(join(this.paths.ledger, "README.md"), readme, { mode: 0o600 });
      git(this.paths.ledger, "add", "README.md");
      git(this.paths.ledger, "commit", "--quiet", "-m", "chore(writ): initialize Shell Vibes ledger");
    }
    mkdirSync(join(this.paths.ledger, "runs"), { recursive: true, mode: 0o700 });
  }

  runLedgerRoot(runId: string): string {
    if (!/^sv-[a-z0-9-]+$/.test(runId)) throw new Error(`invalid run id: ${runId}`);
    return join(this.paths.ledger, "runs", runId);
  }

  runRuntimeRoot(runId: string): string {
    if (!/^sv-[a-z0-9-]+$/.test(runId)) throw new Error(`invalid run id: ${runId}`);
    return join(this.paths.runs, runId);
  }

  createRun(request: AppRequest): AppState {
    const ledgerRoot = this.runLedgerRoot(request.runId);
    const runtimeRoot = this.runRuntimeRoot(request.runId);
    if (existsSync(ledgerRoot) || existsSync(runtimeRoot)) throw new Error(`run already exists: ${request.runId}`);
    mkdirSync(ledgerRoot, { recursive: true, mode: 0o700 });
    mkdirSync(runtimeRoot, { recursive: true, mode: 0o700 });
    const now = request.createdAt;
    const state: AppState = Object.freeze({
      schema: APP_STATE_SCHEMA,
      runId: request.runId,
      status: "draft",
      revision: 0,
      createdAt: now,
      updatedAt: now,
      workspace: request.workspace,
      requestDigest: request.digest,
      workspaceSnapshotDigest: null,
      contextPackDigest: null,
      proposalSetDigest: null,
      selectedProposalId: null,
      candidateDigest: null,
      reviewRevision: 0,
      privacyStatus: "privacy-not-certified",
      error: null,
    });
    this.writeLedgerJson(request.runId, "request.json", request, true);
    this.writeLedgerJson(request.runId, "state.json", state, true);
    this.writeLedgerJson(request.runId, "events/000000-draft.json", { schema: "shell-vibes/state-event@1", from: null, to: "draft", at: now, revision: 0 }, true);
    this.commitRun(request.runId, "open local application run", "shell-vibes/run-open@1");
    return state;
  }

  getState(runId: string): AppState {
    return readJson<AppState>(join(this.runLedgerRoot(runId), "state.json"));
  }

  transition(runId: string, next: AppRunStatus, patch: Partial<Omit<AppState, "schema" | "runId" | "status" | "revision" | "createdAt">> = {}, expectedRevision?: number, commit = true): AppState {
    const current = this.getState(runId);
    if (expectedRevision !== undefined && current.revision !== expectedRevision) throw new Error(`state conflict: expected revision ${expectedRevision}, found ${current.revision}`);
    if (next !== current.status && !TRANSITIONS[current.status].includes(next)) throw new Error(`invalid state transition ${current.status} -> ${next}`);
    const now = new Date().toISOString();
    const updated: AppState = Object.freeze({
      ...current,
      ...patch,
      schema: APP_STATE_SCHEMA,
      runId,
      status: next,
      revision: current.revision + 1,
      createdAt: current.createdAt,
      updatedAt: now,
    });
    this.writeLedgerJson(runId, "state.json", updated, false);
    this.writeLedgerJson(runId, `events/${String(updated.revision).padStart(6, "0")}-${next}.json`, {
      schema: "shell-vibes/state-event@1",
      from: current.status,
      to: next,
      at: now,
      revision: updated.revision,
      patch,
    }, false);
    if (commit) this.commitRun(runId, `transition ${current.status} to ${next}`, "shell-vibes/state-transition@1");
    return updated;
  }

  storeArtifact(runId: string, name: string, value: unknown, commit = false): string {
    const path = this.writeLedgerJson(runId, name, value, false);
    const digest = artifactDigest(value);
    const predecessor = this.latestCompanionDigest(runId, name);
    const companionDraft = {
      schema: "shell-vibes/renown-companion@1" as const,
      rag: `artifact_${name.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 100)}`,
      artifactSchema: artifactSchema(value),
      artifactDigest: digest,
      runId,
      predecessor,
      recordedAt: new Date().toISOString(),
    };
    const companion: RenownCompanion = Object.freeze({ ...companionDraft, digest: sha256(canonicalJson(companionDraft)) });
    this.writeLedgerJson(runId, `renown/${name.replace(/\//g, "__")}.${digest.slice(0, 12)}.rn.json`, companion, false);
    if (commit) this.commitRun(runId, `record ${name}`, artifactSchema(value));
    return relative(this.paths.ledger, path).split("\\").join("/");
  }

  storeRuntimeJson(runId: string, name: string, value: unknown): string {
    const path = join(this.runRuntimeRoot(runId), name);
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    atomicWrite(path, canonicalJson(value));
    chmodSync(path, 0o600);
    return path;
  }

  readRuntimeJson<T>(runId: string, name: string): T | null {
    return optionalJson<T>(join(this.runRuntimeRoot(runId), name));
  }

  importRuntimeArtifact(runId: string, runtimeName: string, ledgerName: string): string {
    const source = join(this.runRuntimeRoot(runId), runtimeName);
    if (!existsSync(source)) throw new Error(`runtime artifact is missing: ${runtimeName}`);
    return this.storeArtifact(runId, ledgerName, JSON.parse(readFileSync(source, "utf8")));
  }

  getBundle(runId: string): RunBundle {
    const root = this.runLedgerRoot(runId);
    const memoirDirectory = join(root, "memoirs");
    const memoirs = existsSync(memoirDirectory)
      ? readdirSync(memoirDirectory).filter((name) => name.endsWith(".json")).sort().map((name) => readJson<MemoirRecord>(join(memoirDirectory, name)))
      : [];
    return Object.freeze({
      state: this.getState(runId),
      request: readJson<AppRequest>(join(root, "request.json")),
      snapshot: optionalJson<WorkspaceSnapshot>(join(root, "workspace-snapshot.json")),
      context: optionalJson<ContextPack>(join(root, "context-pack.json")),
      proposalSet: optionalJson<ProposalSet>(join(root, "proposal-set.json")),
      question: optionalJson<ProposeQuestion>(join(root, "question.json")),
      candidate: optionalJson<BuildCandidate>(join(root, "build-candidate.json")),
      changeSet: optionalJson<ChangeSet>(join(root, "change-set.json")),
      capabilities: optionalJson<CapabilityManifest>(join(root, "capability-manifest.json")),
      checks: optionalJson<CheckSet>(join(root, "check-set.json")),
      review: this.readRuntimeJson<AppReview>(runId, "review-current.json") ?? optionalJson<AppReview>(join(root, "review.json")),
      schelling: this.readRuntimeJson<SchellingReport>(runId, "schelling-current.json") ?? optionalJson<SchellingReport>(join(root, "schelling-report.json")),
      approval: optionalJson<Approval>(join(root, "approval.json")),
      receipt: optionalJson<CloseoutReceipt>(join(root, "closeout-receipt.json")),
      memoirs: Object.freeze(memoirs),
    });
  }

  listRuns(): readonly AppState[] {
    const root = join(this.paths.ledger, "runs");
    if (!existsSync(root)) return Object.freeze([]);
    const states = readdirSync(root, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && existsSync(join(root, entry.name, "state.json")))
      .map((entry) => readJson<AppState>(join(root, entry.name, "state.json")))
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
    return Object.freeze(states);
  }

  ledgerHead(): string {
    return git(this.paths.ledger, "rev-parse", "HEAD");
  }

  flushRun(runId: string, subject: string, schema: string): void {
    this.commitRun(runId, subject, schema);
  }

  private writeLedgerJson(runId: string, name: string, value: unknown, createOnly: boolean): string {
    const path = join(this.runLedgerRoot(runId), name);
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    if (createOnly && existsSync(path)) throw new Error(`immutable ledger artifact already exists: ${name}`);
    atomicWrite(path, canonicalJson(value));
    chmodSync(path, 0o600);
    return path;
  }

  private latestCompanionDigest(runId: string, name: string): string | null {
    const directory = join(this.runLedgerRoot(runId), "renown");
    if (!existsSync(directory)) return null;
    const prefix = `${name.replace(/\//g, "__")}.`;
    const files = readdirSync(directory).filter((entry) => entry.startsWith(prefix) && entry.endsWith(".rn.json")).sort();
    const latest = files.at(-1);
    return latest === undefined ? null : readJson<RenownCompanion>(join(directory, latest)).digest;
  }

  private commitRun(runId: string, subject: string, schema: string): void {
    const path = relative(this.paths.ledger, this.runLedgerRoot(runId)).split("\\").join("/");
    git(this.paths.ledger, "add", "--", path);
    const changed = Bun.spawnSync(["git", "diff", "--cached", "--quiet", "--", path], { cwd: this.paths.ledger, stdout: "pipe", stderr: "pipe" });
    if (changed.exitCode === 0) return;
    if (changed.exitCode !== 1) throw new Error(`could not inspect staged Writ paths: ${changed.stderr.toString().trim()}`);
    const meta = JSON.stringify({ schema, adapter: "shell-vibes/local-writ-ledger@1", path, authority: "none" });
    git(this.paths.ledger, "commit", "-m", `chore(writ): ${subject}`, "-m", `Writ-Meta: ${meta}`, "--", path);
  }
}
