import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, join, resolve } from "node:path";
import { randomBytes } from "node:crypto";

import type {
  AppPropositionReview,
  AppRequest,
  AppReview,
  Approval,
  BuildCandidate,
  CapabilityManifest,
  ChangeSet,
  CheckResult,
  CheckSet,
  CloseoutReceipt,
  CommandGrant,
  MemoirRecord,
  ProposeQuestion,
  RunBundle,
  RuntimeFileChange,
  WorkspaceSnapshot,
} from "./app-types.ts";
import type { AppPaths } from "./app-home.ts";
import { canonicalJson, readJson, sha256 } from "./canonical.ts";
import { compileContext } from "./context-compiler.ts";
import { engineApply, enginePreview, engineUndo, type EngineReceipt } from "./engine-bridge.ts";
import { AppLedger } from "./app-ledger.ts";
import { decisionDistance, rankedQuestions, textualJaccardDistance } from "./decision-distance.ts";
import { ModelProvider } from "./model-provider.ts";
import { computeSchelling } from "./schelling.ts";
import { recordSprintCandidate } from "./sprint-ledger.ts";
import type { ProposalSet, PropositionReview, ReviewDocument, ReviewVerdict, SchellingReport } from "./types.ts";
import { captureWorkspaceSnapshot, collectCandidateChanges, materializeCandidate, publicChanges, resolveGitWorkspace } from "./workspace-snapshot.ts";

const REFUSED_EFFECTS = ["network", "deploy", "push", "message", "database", "package-install"] as const;

export interface StartRunInput {
  readonly request: string;
  readonly workspace: string;
  readonly model?: string;
}

export interface ReviewInput {
  readonly selectedProposalId: string | null;
  readonly propositions: readonly {
    readonly propositionId: string;
    readonly verdict: ReviewVerdict;
    readonly correction?: string;
    readonly note?: string;
  }[];
  readonly generalNote?: string;
  readonly sealed?: boolean;
}

function withDigest<T extends object>(value: T): Readonly<T & { digest: string }> {
  return Object.freeze({ ...value, digest: sha256(canonicalJson(value)) });
}

function git(cwd: string, ...args: string[]): string {
  const result = Bun.spawnSync(["git", ...args], { cwd, stdout: "pipe", stderr: "pipe" });
  if (result.exitCode !== 0) throw new Error(`git ${args.join(" ")} failed: ${result.stderr.toString().trim()}`);
  return result.stdout.toString().trim();
}

function runId(now = new Date()): string {
  return `sv-${now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "z").toLowerCase()}-${randomBytes(3).toString("hex")}`;
}

function safeText(value: unknown, label: string, max: number): string {
  if (typeof value !== "string") throw new Error(`${label} must be text`);
  if (Buffer.byteLength(value) > max) throw new Error(`${label} is too large`);
  return value;
}

function reviewDigest(review: Omit<AppReview, "digest">): string {
  return sha256(canonicalJson(review));
}

function compatibleReview(review: AppReview): ReviewDocument {
  return Object.freeze({
    schema: "shell-vibes/review@1",
    runId: review.runId,
    revision: review.revision,
    predecessorDigest: review.predecessorDigest,
    requestDigest: review.requestDigest,
    proposalSetDigest: review.proposalSetDigest,
    contextManifestDigest: review.contextPackDigest,
    baseTree: review.workspaceSnapshotDigest,
    selectedProposalId: review.selectedProposalId,
    propositions: review.propositions,
    generalNote: review.generalNote,
    sealed: review.sealed,
    actor: review.actor,
    updatedAt: review.updatedAt,
  });
}

function baselineMap(ledger: AppLedger, runIdValue: string): Map<string, string> {
  const value = ledger.readRuntimeJson<Record<string, string>>(runIdValue, "baseline-contents.json");
  if (value === null) throw new Error("pinned baseline contents are unavailable");
  return new Map(Object.entries(value));
}

function contextReceipt(bundle: RunBundle): string {
  if (bundle.context === null) throw new Error("context pack is unavailable");
  return bundle.context.retrieval.map((hop) => `${hop.via}: ${hop.from === null ? hop.term : `${hop.from} --${hop.relation}--> ${hop.term}`} = ${hop.definition} [${hop.source}]`).join("\n");
}

function workspaceSummary(snapshot: WorkspaceSnapshot): string {
  const content = snapshot.files.filter((file) => file.classification === "content");
  return [
    `Git HEAD: ${snapshot.head}`,
    `Git tree: ${snapshot.tree}`,
    `Dirty at capture: ${snapshot.dirty}`,
    `Reviewable UTF-8 files: ${content.length}`,
    ...content.slice(0, 300).map((file) => `- ${file.path} (${file.bytes} bytes, sha256 ${file.digest})`),
    ...(content.length > 300 ? [`- … ${content.length - 300} more files retained in the snapshot manifest`] : []),
  ].join("\n");
}

function readInstructionView(ledger: AppLedger, id: string): string {
  const path = join(ledger.runRuntimeRoot(id), "compiled-AGENTS.md");
  if (!existsSync(path)) throw new Error("compiled instruction view is unavailable");
  return readFileSync(path, "utf8");
}

function candidateRuntimeRoot(ledger: AppLedger, id: string, proposalId: string): string {
  const safe = proposalId.replace(/[^a-zA-Z0-9_-]/g, "-").slice(0, 80);
  return join(ledger.runRuntimeRoot(id), "candidates", `${String(Date.now())}-${safe}`);
}

function parseConfiguredChecks(contents: ReadonlyMap<string, string>): readonly CommandGrant[] {
  const source = contents.get(".shell-vibes.json");
  if (source === undefined) return Object.freeze([]);
  const value = JSON.parse(source) as { checks?: unknown };
  if (!Array.isArray(value.checks)) throw new Error(".shell-vibes.json checks must be an array");
  const grants: CommandGrant[] = [];
  for (const [index, raw] of value.checks.entries()) {
    if (!Array.isArray(raw) || raw.length === 0 || raw.some((entry) => typeof entry !== "string")) throw new Error(`.shell-vibes.json checks[${index}] must be a non-empty string array`);
    const name = raw[0] as string;
    const args = raw.slice(1) as string[];
    const prohibited = new Set(["install", "add", "publish", "push", "deploy", "login", "curl", "wget", "ssh", "scp"]);
    if (args.some((arg) => prohibited.has(arg.toLowerCase()) || /[\n\r\t]/.test(arg))) throw new Error(`configured check ${index} requests a refused effect`);
    const executable = Bun.which(name);
    if (executable === null) throw new Error(`configured check executable is unavailable: ${name}`);
    grants.push(Object.freeze({ executable, args: Object.freeze(args), cwd: ".", timeoutSeconds: 300, network: false }));
  }
  return Object.freeze(grants);
}

function defaultCheckGrant(): CommandGrant {
  const executable = Bun.which("git");
  if (executable === null) throw new Error("git is unavailable for candidate validation");
  return Object.freeze({ executable, args: Object.freeze(["diff", "--check", "HEAD"]), cwd: ".", timeoutSeconds: 60, network: false });
}

function runChecks(candidateRoot: string, grants: readonly CommandGrant[], runtimeRoot: string): readonly CheckResult[] {
  const directory = join(runtimeRoot, "checks");
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  return Object.freeze(grants.map((grant, index): CheckResult => {
    const started = performance.now();
    const result = Bun.spawnSync([grant.executable, ...grant.args], { cwd: join(candidateRoot, grant.cwd), stdout: "pipe", stderr: "pipe", env: { ...process.env, NO_COLOR: "1" } });
    const output = `${result.stdout.toString()}${result.stderr.toString()}`;
    writeFileSync(join(directory, `${String(index).padStart(2, "0")}.log`), output, { mode: 0o600 });
    return Object.freeze({
      command: [grant.executable, ...grant.args].join(" "),
      status: result.exitCode === 0 ? "passed" : "failed",
      exitCode: result.exitCode,
      outputDigest: sha256(output),
      summary: `${result.exitCode === 0 ? "Passed" : "Failed"} in ${Math.round(performance.now() - started)} ms; full output remains in the private runtime.`,
    });
  }));
}

function publicEngineReceipt(receipt: EngineReceipt): Record<string, unknown> {
  return {
    schema: receipt.schema,
    status: receipt.status,
    candidateDigest: receipt.candidateDigest,
    changes: receipt.changes.map((change) => ({ path: change.path, kind: change.kind, beforeDigest: change.beforeDigest, afterDigest: change.afterDigest, beforeMode: change.beforeMode, afterMode: change.afterMode })),
  };
}

function commitExactPaths(workspace: string, paths: readonly string[], subject: string, schema: string): string {
  const unique = [...new Set(paths)].sort();
  const untracked = new Set(git(workspace, "ls-files", "--others", "--exclude-standard", "--", ...unique).split("\n").filter(Boolean));
  if (untracked.size > 0) git(workspace, "add", "-N", "--", ...untracked);
  const meta = JSON.stringify({ schema, adapter: "shell-vibes/exact-path-writ-envelope@1", externalEffects: [] });
  git(workspace, "commit", "--only", "-m", subject, "-m", `Writ-Meta: ${meta}`, "--", ...unique);
  return git(workspace, "rev-parse", "HEAD");
}

export class ShellVibesApplication {
  readonly ledger: AppLedger;
  readonly provider: ModelProvider;
  readonly model: string;

  constructor(paths: AppPaths, options: { fixture?: boolean; model?: string } = {}) {
    this.ledger = new AppLedger(paths);
    this.ledger.initialize();
    this.provider = new ModelProvider(options.fixture);
    this.model = options.model ?? process.env.SHELL_VIBES_MODEL ?? "gpt-5.6-sol";
  }

  listRuns(): readonly RunBundle[] {
    return this.ledger.listRuns().map((state) => this.ledger.getBundle(state.runId));
  }

  getRun(id: string): RunBundle {
    return this.ledger.getBundle(id);
  }

  startRun(input: StartRunInput): RunBundle {
    const requestText = safeText(input.request, "request", 256 * 1024).trim();
    if (requestText === "") throw new Error("request cannot be empty");
    const workspace = resolveGitWorkspace(input.workspace);
    const id = runId();
    const createdAt = new Date().toISOString();
    const requestDraft = { schema: "shell-vibes/request@2" as const, runId: id, text: requestText, workspace, actor: "human-user" as const, createdAt };
    const request: AppRequest = Object.freeze({ ...requestDraft, digest: sha256(canonicalJson(requestDraft)) });
    this.ledger.createRun(request);
    this.ledger.storeArtifact(id, "request.json", request);
    try {
      this.ledger.transition(id, "compiling-context");
      const captured = captureWorkspaceSnapshot(workspace);
      this.ledger.storeRuntimeJson(id, "baseline-contents.json", Object.fromEntries(captured.contents));
      this.ledger.storeArtifact(id, "workspace-snapshot.json", captured.snapshot);
      const context = compileContext(id, requestText, request.digest, workspace);
      writeFileSync(join(this.ledger.runRuntimeRoot(id), "compiled-AGENTS.md"), context.instructionView, { mode: 0o600 });
      this.ledger.storeArtifact(id, "context-pack.json", context.pack);
      this.ledger.storeArtifact(id, "instruction-receipt.json", withDigest({
        schema: "shell-vibes/instruction-receipt@1" as const,
        runId: id,
        instructionViewDigest: context.pack.instructionViewDigest,
        acceptedPersonalMethodDigest: context.pack.personalMethodDigest,
        projectConstraintDigest: context.pack.projectConstraintDigest,
        skillsDisabled: true,
        userConfigIgnored: true,
        authorityBoundary: "System, developer, safety, tool, and project constraints remain non-overridable.",
      }));
      const plan = this.plan(id, null, input.model ?? this.model);
      const top = rankedQuestions(plan).find((entry) => entry.score > 0) ?? null;
      this.writeSchelling(id, plan, null, false);
      if (top !== null) {
        const question: ProposeQuestion = Object.freeze({ id: top.question.id, prompt: top.question.prompt, assumptionId: top.question.assumptionId, score: top.score, answeredAt: null, answer: null });
        this.ledger.storeArtifact(id, "question.json", question);
        this.ledger.transition(id, "questioning", { workspaceSnapshotDigest: captured.snapshot.digest, contextPackDigest: context.pack.digest, proposalSetDigest: sha256(canonicalJson(plan)) });
      } else {
        this.ledger.transition(id, "proposing", { workspaceSnapshotDigest: captured.snapshot.digest, contextPackDigest: context.pack.digest, proposalSetDigest: sha256(canonicalJson(plan)) });
        this.build(id, plan.recommendationId, input.model ?? this.model);
      }
      return this.getRun(id);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const state = this.ledger.getState(id);
      if (state.status !== "refused" && state.status !== "closed-out" && state.status !== "recovery-required") {
        try { this.ledger.transition(id, "refused", { error: message }); } catch { /* retain the original error */ }
      }
      throw error;
    }
  }

  answerQuestion(id: string, answerRaw: string, model = this.model): RunBundle {
    const bundle = this.getRun(id);
    if (bundle.state.status !== "questioning" || bundle.question === null) throw new Error("run is not awaiting a Propose answer");
    const answer = safeText(answerRaw, "answer", 32 * 1024).trim();
    if (answer === "") throw new Error("answer cannot be empty");
    const question: ProposeQuestion = Object.freeze({ ...bundle.question, answer, answeredAt: new Date().toISOString() });
    this.ledger.storeArtifact(id, "question.json", question);
    this.ledger.transition(id, "proposing");
    const proposalSet = this.plan(id, answer, model);
    this.writeSchelling(id, proposalSet, null, false);
    this.build(id, proposalSet.recommendationId, model);
    return this.getRun(id);
  }

  build(id: string, proposalId: string, model = this.model): RunBundle {
    const bundle = this.getRun(id);
    if (bundle.proposalSet === null || bundle.snapshot === null || bundle.context === null) throw new Error("run is missing Propose artifacts");
    const proposal = bundle.proposalSet.proposals.find((entry) => entry.id === proposalId);
    if (proposal === undefined) throw new Error(`unknown proposal: ${proposalId}`);
    if (!["proposing", "awaiting-review", "reviewed", "ready-to-closeout"].includes(bundle.state.status)) throw new Error(`cannot build while run is ${bundle.state.status}`);
    this.ledger.transition(id, "building", { selectedProposalId: proposalId, proposalSetDigest: sha256(canonicalJson(bundle.proposalSet)) });
    const candidateRoot = candidateRuntimeRoot(this.ledger, id, proposalId);
    const baseline = baselineMap(this.ledger, id);
    materializeCandidate(bundle.request.workspace, candidateRoot, bundle.snapshot, baseline);
    const result = this.provider.build({
      runId: id,
      request: bundle.request.text,
      proposal,
      candidateRoot,
      instructionView: readInstructionView(this.ledger, id),
      contextReceipt: contextReceipt(bundle),
      answer: bundle.question?.answer ?? null,
      model,
      runtimeRoot: this.ledger.runRuntimeRoot(id),
    });
    const changes = collectCandidateChanges(bundle.request.workspace, candidateRoot, bundle.snapshot, baseline);
    if (changes.length === 0) throw new Error("candidate build produced no reviewable file changes");
    const configured = parseConfiguredChecks(baseline);
    const grants = Object.freeze([defaultCheckGrant(), ...configured]);
    const capabilityDraft = {
      schema: "shell-vibes/capability-manifest@1" as const,
      runId: id,
      writePaths: Object.freeze(changes.map((change) => change.path).sort()),
      commands: grants,
      refused: REFUSED_EFFECTS,
    };
    const capabilities: CapabilityManifest = withDigest(capabilityDraft);
    const checksArray = runChecks(candidateRoot, grants, this.ledger.runRuntimeRoot(id));
    const checkDraft = { schema: "shell-vibes/check-set@1" as const, runId: id, proposalId, checks: checksArray };
    const checks: CheckSet = withDigest(checkDraft);
    if (checks.checks.some((check) => check.status !== "passed")) throw new Error("candidate checks failed; inspect the private runtime logs");
    enginePreview(bundle.request.workspace, changes, capabilities);
    const publicSet = publicChanges(changes);
    const changeDraft = { schema: "shell-vibes/change-set@1" as const, runId: id, proposalId, files: publicSet };
    const changeSet: ChangeSet = withDigest(changeDraft);
    const candidateDraft = {
      schema: "shell-vibes/build-candidate@1" as const,
      runId: id,
      proposalId,
      summary: result.summary,
      workspaceSnapshotDigest: bundle.snapshot.digest,
      contextPackDigest: bundle.context.digest,
      changeSetDigest: changeSet.digest,
      capabilityManifestDigest: capabilities.digest,
      checkSetDigest: checks.digest,
      changedPaths: capabilities.writePaths,
      builtAt: new Date().toISOString(),
      model: result.model,
      provider: result.provider,
    };
    const candidate: BuildCandidate = withDigest(candidateDraft);
    this.ledger.storeRuntimeJson(id, "candidate-runtime.json", { candidateRoot, changes });
    this.ledger.storeArtifact(id, "change-set.json", changeSet);
    this.ledger.storeArtifact(id, "capability-manifest.json", capabilities);
    this.ledger.storeArtifact(id, "check-set.json", checks);
    this.ledger.storeArtifact(id, "build-candidate.json", candidate);
    const review = this.initializeReview(id, bundle.request.digest, bundle.proposalSet, bundle.context.digest, bundle.snapshot.digest, candidate);
    this.writeSchelling(id, bundle.proposalSet, compatibleReview(review), false);
    this.ledger.transition(id, "awaiting-review", { selectedProposalId: proposalId, candidateDigest: candidate.digest, reviewRevision: review.revision });
    return this.getRun(id);
  }

  saveReview(id: string, expectedRevision: number, input: ReviewInput): RunBundle {
    const bundle = this.getRun(id);
    if (bundle.proposalSet === null || bundle.review === null || bundle.candidate === null) throw new Error("run has no candidate Review");
    if (!["awaiting-review", "reviewed", "ready-to-closeout"].includes(bundle.state.status)) throw new Error(`cannot review while run is ${bundle.state.status}`);
    if (bundle.review.revision !== expectedRevision) throw Object.assign(new Error(`review conflict: expected revision ${expectedRevision}, current is ${bundle.review.revision}`), { code: "REVIEW_CONFLICT" });
    const selected = input.selectedProposalId;
    if (selected !== null && !bundle.proposalSet.proposals.some((proposal) => proposal.id === selected)) throw new Error("selected proposal is unknown");
    if (selected !== null && selected !== bundle.candidate.proposalId) {
      this.build(id, selected);
      return this.getRun(id);
    }
    if (input.propositions.length !== bundle.proposalSet.propositions.length) throw new Error("every proposition must be included in Review");
    const incoming = new Map(input.propositions.map((entry) => [entry.propositionId, entry]));
    const propositions = bundle.proposalSet.propositions.map((source): AppPropositionReview => {
      const answer = incoming.get(source.id);
      if (answer === undefined) throw new Error(`Review is missing proposition ${source.id}`);
      if (!["true", "partly", "wrong", "unanswered"].includes(answer.verdict)) throw new Error(`invalid verdict for ${source.id}`);
      const correction = safeText(answer.correction ?? "", "correction", 16 * 1024);
      const note = safeText(answer.note ?? "", "note", 16 * 1024);
      if ((answer.verdict === "partly" || answer.verdict === "wrong") && correction.trim() === "") throw new Error(`${answer.verdict} requires a correction`);
      return Object.freeze({ propositionId: source.id, verdict: answer.verdict, correction, note, revealedConfidence: answer.verdict !== "unanswered" });
    });
    const sealed = input.sealed === true;
    if (sealed && (selected === null || propositions.some((entry) => entry.verdict === "unanswered"))) throw new Error("sealing requires a selected proposal and every proposition judgment");
    const draft = {
      schema: "shell-vibes/review@2" as const,
      runId: id,
      revision: bundle.review.revision + 1,
      predecessorDigest: bundle.review.digest,
      requestDigest: bundle.review.requestDigest,
      proposalSetDigest: bundle.review.proposalSetDigest,
      contextPackDigest: bundle.review.contextPackDigest,
      workspaceSnapshotDigest: bundle.review.workspaceSnapshotDigest,
      candidateDigest: bundle.review.candidateDigest,
      selectedProposalId: selected,
      propositions: Object.freeze(propositions),
      generalNote: safeText(input.generalNote ?? "", "general note", 32 * 1024),
      sealed,
      actor: "human-user" as const,
      updatedAt: new Date().toISOString(),
    };
    const review: AppReview = Object.freeze({ ...draft, digest: reviewDigest(draft) });
    this.ledger.storeRuntimeJson(id, "review-current.json", review);
    this.ledger.storeRuntimeJson(id, `review-revisions/${String(review.revision).padStart(6, "0")}.json`, review);
    const report = this.writeSchelling(id, bundle.proposalSet, compatibleReview(review), false);
    if (sealed) {
      this.ledger.storeArtifact(id, `reviews/${String(review.revision).padStart(6, "0")}.json`, review);
      this.ledger.storeArtifact(id, "review.json", review);
      this.ledger.storeArtifact(id, "schelling-report.json", report);
      this.recordMemoirs(id, review, bundle.proposalSet);
      const sprint = recordSprintCandidate(this.ledger.runLedgerRoot(id), report);
      this.ledger.storeArtifact(id, "sprint-improvement-candidates.json", withDigest({ schema: "shell-vibes/sprint-candidates@1" as const, runId: id, promotion: "proposal-only", candidates: sprint }));
      this.ledger.transition(id, "reviewed", { selectedProposalId: selected, reviewRevision: review.revision }, undefined, false);
      this.ledger.transition(id, "schelling", {}, undefined, false);
      this.ledger.transition(id, "ready-to-closeout");
    } else {
      // Autosaves are immutable private-runtime revisions. Their visible
      // "Git import pending" state becomes Writ lineage only when Review seals.
    }
    return this.getRun(id);
  }

  prepareApproval(id: string): Approval {
    const bundle = this.getRun(id);
    if (bundle.state.status !== "ready-to-closeout" || bundle.review === null || !bundle.review.sealed || bundle.candidate === null || bundle.changeSet === null || bundle.capabilities === null || bundle.checks === null || bundle.proposalSet === null || bundle.context === null || bundle.snapshot === null) throw new Error("run is not ready for exact closeout approval");
    if (bundle.review.selectedProposalId !== bundle.candidate.proposalId) throw new Error("selected proposal does not match the built candidate");
    const runtime = this.runtimeCandidate(id);
    enginePreview(bundle.request.workspace, runtime.changes, bundle.capabilities);
    const draft = {
      schema: "shell-vibes/approval@1" as const,
      runId: id,
      requestDigest: bundle.request.digest,
      workspaceSnapshotDigest: bundle.snapshot.digest,
      proposalSetDigest: sha256(canonicalJson(bundle.proposalSet)),
      selectedProposalId: bundle.candidate.proposalId,
      contextPackDigest: bundle.context.digest,
      candidateDigest: bundle.candidate.digest,
      capabilityManifestDigest: bundle.capabilities.digest,
      checkSetDigest: bundle.checks.digest,
      changeSetDigest: bundle.changeSet.digest,
      changedPaths: bundle.candidate.changedPaths,
      reviewDigest: bundle.review.digest,
      reviewRevision: bundle.review.revision,
      approvedAt: new Date().toISOString(),
    };
    const approval: Approval = withDigest(draft);
    this.ledger.storeArtifact(id, "approval.json", approval);
    this.ledger.flushRun(id, "bind exact closeout approval", "shell-vibes/approval@1");
    return approval;
  }

  apply(id: string, approvalDigest: string): RunBundle {
    const bundle = this.getRun(id);
    if (bundle.state.status !== "ready-to-closeout" || bundle.approval === null || bundle.candidate === null || bundle.capabilities === null) throw new Error("run is not ready to apply");
    if (approvalDigest !== bundle.approval.digest) throw new Error("approval digest does not bind the exact effects");
    const runtime = this.runtimeCandidate(id);
    const journal = join(this.ledger.runRuntimeRoot(id), "engine-journal.json");
    this.ledger.transition(id, "applying");
    try {
      const engineReceipt = engineApply(bundle.request.workspace, runtime.changes, bundle.capabilities, bundle.candidate.digest, journal);
      this.ledger.storeRuntimeJson(id, "engine-receipt.json", engineReceipt);
      let targetCommit: string;
      try {
        targetCommit = commitExactPaths(bundle.request.workspace, bundle.candidate.changedPaths, `chore(shell-vibes): apply ${id}`, "shell-vibes/closeout@1");
      } catch (commitError) {
        engineUndo(bundle.request.workspace, engineReceipt);
        throw new Error(`target commit failed; candidate bytes were rolled back: ${commitError instanceof Error ? commitError.message : String(commitError)}`);
      }
      const publicReceipt = publicEngineReceipt(engineReceipt);
      const draft = {
        schema: "shell-vibes/closeout-receipt@1" as const,
        runId: id,
        approvalDigest: bundle.approval.digest,
        engineReceiptDigest: sha256(canonicalJson(publicReceipt)),
        targetCommit,
        changedPaths: bundle.candidate.changedPaths,
        appliedAt: new Date().toISOString(),
        undoOf: null,
      };
      const receipt: CloseoutReceipt = withDigest(draft);
      this.ledger.storeArtifact(id, "closeout-receipt.json", receipt);
      this.ledger.transition(id, "closed-out");
      return this.getRun(id);
    } catch (error) {
      this.ledger.transition(id, "recovery-required", { error: error instanceof Error ? error.message : String(error) });
      throw error;
    }
  }

  undo(id: string): RunBundle {
    const bundle = this.getRun(id);
    if (bundle.state.status !== "closed-out" || bundle.receipt === null) throw new Error("only a closed-out run can be undone");
    const receipt = this.ledger.readRuntimeJson<EngineReceipt>(id, "engine-receipt.json");
    if (receipt === null) throw new Error("private engine receipt is unavailable; undo cannot prove exact bytes");
    this.ledger.transition(id, "applying");
    try {
      const undone = engineUndo(bundle.request.workspace, receipt);
      const targetCommit = commitExactPaths(bundle.request.workspace, bundle.receipt.changedPaths, `revert(shell-vibes): undo ${id}`, "shell-vibes/closeout-undo@1");
      const draft = {
        schema: "shell-vibes/closeout-receipt@1" as const,
        runId: id,
        approvalDigest: bundle.receipt.approvalDigest,
        engineReceiptDigest: sha256(canonicalJson(publicEngineReceipt(undone))),
        targetCommit,
        changedPaths: bundle.receipt.changedPaths,
        appliedAt: new Date().toISOString(),
        undoOf: bundle.receipt.digest,
      };
      const undoReceipt: CloseoutReceipt = withDigest(draft);
      this.ledger.storeArtifact(id, `undo/${undoReceipt.digest}.json`, undoReceipt);
      this.ledger.storeArtifact(id, "closeout-receipt.json", undoReceipt);
      this.ledger.transition(id, "closed-out");
      return this.getRun(id);
    } catch (error) {
      this.ledger.transition(id, "recovery-required", { error: error instanceof Error ? error.message : String(error) });
      throw error;
    }
  }

  schellingOnce(id: string): SchellingReport {
    const bundle = this.getRun(id);
    if (bundle.proposalSet === null) throw new Error("proposal set is unavailable");
    return this.writeSchelling(id, bundle.proposalSet, bundle.review === null ? null : compatibleReview(bundle.review), bundle.review?.sealed === true);
  }

  private plan(id: string, answer: string | null, model: string): ProposalSet {
    const bundle = this.getRun(id);
    if (bundle.snapshot === null || bundle.context === null) throw new Error("snapshot and context must be compiled before Propose");
    const result = this.provider.plan({
      runId: id,
      request: bundle.request.text,
      workspace: bundle.request.workspace,
      workspaceSummary: workspaceSummary(bundle.snapshot),
      instructionView: readInstructionView(this.ledger, id),
      contextReceipt: contextReceipt(bundle),
      answer,
      model,
      runtimeRoot: this.ledger.runRuntimeRoot(id),
    });
    this.ledger.storeArtifact(id, "proposal-set.json", result.proposalSet);
    this.ledger.storeArtifact(id, "assumption-set.json", withDigest({ schema: "shell-vibes/assumption-set@1" as const, runId: id, assumptions: result.proposalSet.assumptions }));
    this.ledger.storeArtifact(id, "model-receipt.json", withDigest({
      schema: "shell-vibes/model-receipt@1" as const,
      runId: id,
      provider: result.provider,
      model: result.model,
      userConfigIgnored: true,
      skillsDisabled: true,
      networkDisabled: true,
      eventLogDigest: result.eventLogDigest,
      influences: result.influences,
      unavailableMetadata: ["provider billing reconciliation", "service-side monetary cost", "hidden chain-of-thought"],
    }));
    const distances = result.proposalSet.proposals.map((proposal) => {
      const recommendation = result.proposalSet.proposals.find((entry) => entry.id === result.proposalSet.recommendationId)!;
      return { proposalId: proposal.id, consequential: decisionDistance(recommendation.decisionVector, proposal.decisionVector), textual: textualJaccardDistance(recommendation.summary, proposal.summary) };
    });
    this.ledger.storeArtifact(id, "proposal-distance.json", withDigest({ schema: "shell-vibes/proposal-distance@1" as const, runId: id, distances, governingMetric: "consequential weighted decision distance" }));
    return result.proposalSet;
  }

  private initializeReview(id: string, requestDigestValue: string, proposalSet: ProposalSet, contextPackDigest: string, snapshotDigest: string, candidate: BuildCandidate): AppReview {
    const draft = {
      schema: "shell-vibes/review@2" as const,
      runId: id,
      revision: 0,
      predecessorDigest: null,
      requestDigest: requestDigestValue,
      proposalSetDigest: sha256(canonicalJson(proposalSet)),
      contextPackDigest,
      workspaceSnapshotDigest: snapshotDigest,
      candidateDigest: candidate.digest,
      selectedProposalId: candidate.proposalId,
      propositions: Object.freeze(proposalSet.propositions.map((entry): PropositionReview => Object.freeze({ propositionId: entry.id, verdict: "unanswered", correction: "", note: "", revealedConfidence: false }))),
      generalNote: "",
      sealed: false,
      actor: "human-user" as const,
      updatedAt: new Date().toISOString(),
    };
    const review: AppReview = Object.freeze({ ...draft, digest: reviewDigest(draft) });
    this.ledger.storeRuntimeJson(id, "review-current.json", review);
    this.ledger.storeRuntimeJson(id, "review-revisions/000000.json", review);
    return review;
  }

  private writeSchelling(id: string, proposalSet: ProposalSet, review: ReviewDocument | null, tracked: boolean): SchellingReport {
    const report = computeSchelling(id, proposalSet, review);
    this.ledger.storeRuntimeJson(id, "schelling-current.json", report);
    this.ledger.storeRuntimeJson(id, `schelling-revisions/${Date.now()}-${review?.revision ?? "pre"}.json`, report);
    if (tracked) {
      this.ledger.storeArtifact(id, "schelling-report.json", report);
      this.ledger.flushRun(id, "record inspected Schelling report", "shell-vibes/schelling-report@1");
    }
    return report;
  }

  private recordMemoirs(id: string, review: AppReview, proposalSet: ProposalSet): void {
    let predecessor: string | null = null;
    let ordinal = 0;
    for (const answer of review.propositions) {
      if (answer.verdict !== "partly" && answer.verdict !== "wrong") continue;
      const source = proposalSet.propositions.find((entry) => entry.id === answer.propositionId)!;
      const records: readonly Omit<MemoirRecord, "digest">[] = [
        { schema: "shell-vibes/memoir@1", runId: id, kind: "Mem", status: "accepted-successor", sourceReviewDigest: review.digest, statement: `The human user judged proposition ${source.id} ${answer.verdict} and supplied this correction: ${answer.correction}`, predecessor },
        { schema: "shell-vibes/memoir@1", runId: id, kind: "Moir", status: "accepted-successor", sourceReviewDigest: review.digest, statement: `Attributed human interpretation for assumption ${source.assumptionId}: ${answer.correction}`, predecessor: null },
        { schema: "shell-vibes/memoir@1", runId: id, kind: "Memoir", status: "unpromoted-candidate", sourceReviewDigest: review.digest, statement: `Future Propose runs may test whether the explicit correction to ${source.assumptionId} recurs; it is not silently generalized beyond this reviewed successor.`, predecessor: null },
      ];
      for (const sourceRecord of records) {
        const record: MemoirRecord = withDigest({ ...sourceRecord, predecessor: sourceRecord.predecessor ?? predecessor });
        predecessor = record.digest;
        this.ledger.storeArtifact(id, `memoirs/${String(ordinal).padStart(4, "0")}-${record.kind.toLowerCase()}.json`, record);
        ordinal += 1;
      }
    }
    if (ordinal === 0) {
      const record = withDigest({ schema: "shell-vibes/memoir@1" as const, runId: id, kind: "Memoir" as const, status: "unpromoted-candidate" as const, sourceReviewDigest: review.digest, statement: "The sealed Review contained no explicit corrections; no durable preference was inferred from agreement.", predecessor: null });
      this.ledger.storeArtifact(id, "memoirs/0000-memoir.json", record);
    }
  }

  private runtimeCandidate(id: string): { readonly candidateRoot: string; readonly changes: readonly RuntimeFileChange[] } {
    const value = this.ledger.readRuntimeJson<{ candidateRoot: string; changes: RuntimeFileChange[] }>(id, "candidate-runtime.json");
    if (value === null || !existsSync(value.candidateRoot)) throw new Error("private candidate runtime is unavailable");
    return Object.freeze({ candidateRoot: value.candidateRoot, changes: Object.freeze(value.changes) });
  }
}
