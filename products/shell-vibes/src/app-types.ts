import type { ProposalSet, ReviewVerdict, SchellingReport } from "./types.ts";

export const APP_STATE_SCHEMA = "shell-vibes/app-state@1" as const;

export type AppRunStatus =
  | "draft"
  | "compiling-context"
  | "questioning"
  | "proposing"
  | "building"
  | "awaiting-review"
  | "reviewed"
  | "schelling"
  | "ready-to-closeout"
  | "applying"
  | "closed-out"
  | "refused"
  | "recovery-required";

export interface AppState {
  readonly schema: typeof APP_STATE_SCHEMA;
  readonly runId: string;
  readonly status: AppRunStatus;
  readonly revision: number;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly workspace: string;
  readonly requestDigest: string;
  readonly workspaceSnapshotDigest: string | null;
  readonly contextPackDigest: string | null;
  readonly proposalSetDigest: string | null;
  readonly selectedProposalId: string | null;
  readonly candidateDigest: string | null;
  readonly reviewRevision: number;
  readonly privacyStatus: "privacy-not-certified";
  readonly error: string | null;
}

export interface AppRequest {
  readonly schema: "shell-vibes/request@2";
  readonly runId: string;
  readonly text: string;
  readonly workspace: string;
  readonly actor: "human-user";
  readonly createdAt: string;
  readonly digest: string;
}

export interface SnapshotFile {
  readonly path: string;
  readonly digest: string;
  readonly bytes: number;
  readonly mode: number;
  readonly tracked: boolean;
  readonly classification: "content" | "metadata-only" | "excluded";
  readonly reason: string | null;
}

export interface WorkspaceSnapshot {
  readonly schema: "shell-vibes/workspace-snapshot@1";
  readonly workspace: string;
  readonly head: string;
  readonly tree: string;
  readonly dirty: boolean;
  readonly capturedAt: string;
  readonly files: readonly SnapshotFile[];
  readonly exclusions: readonly string[];
  readonly digest: string;
}

export interface ContextPack {
  readonly schema: "shell-vibes/context-pack@2";
  readonly runId: string;
  readonly requestDigest: string;
  readonly projectConstraintDigest: string | null;
  readonly personalMethodDigest: string | null;
  readonly instructionViewDigest: string;
  readonly renownRevision: string;
  readonly retrieval: readonly {
    readonly term: string;
    readonly via: "exact" | "family" | "authored-affects" | "embedding-candidate";
    readonly from: string | null;
    readonly relation: string | null;
    readonly depth: number;
    readonly source: string;
    readonly definition: string;
  }[];
  readonly cycles: readonly string[];
  readonly truncated: boolean;
  readonly authority: readonly {
    readonly source: string;
    readonly role: "personal-method" | "project-constraint" | "evidence-only";
    readonly digest: string;
  }[];
  readonly embeddingCandidates: readonly string[];
  readonly digest: string;
}

export interface ProposeQuestion {
  readonly id: string;
  readonly prompt: string;
  readonly assumptionId: string;
  readonly score: number;
  readonly answeredAt: string | null;
  readonly answer: string | null;
}

export interface PublicFileChange {
  readonly path: string;
  readonly kind: "create" | "modify" | "delete";
  readonly beforeDigest: string | null;
  readonly afterDigest: string | null;
  readonly beforeMode: number | null;
  readonly afterMode: number | null;
  readonly additions: number;
  readonly deletions: number;
  readonly diff: string;
}

export interface RuntimeFileChange extends PublicFileChange {
  readonly beforeText: string | null;
  readonly afterText: string | null;
}

export interface ChangeSet {
  readonly schema: "shell-vibes/change-set@1";
  readonly runId: string;
  readonly proposalId: string;
  readonly files: readonly PublicFileChange[];
  readonly digest: string;
}

export interface CapabilityManifest {
  readonly schema: "shell-vibes/capability-manifest@1";
  readonly runId: string;
  readonly writePaths: readonly string[];
  readonly commands: readonly CommandGrant[];
  readonly refused: readonly ["network", "deploy", "push", "message", "database", "package-install"];
  readonly digest: string;
}

export interface CommandGrant {
  readonly executable: string;
  readonly args: readonly string[];
  readonly cwd: string;
  readonly timeoutSeconds: number;
  readonly network: false;
}

export interface CheckResult {
  readonly command: string;
  readonly status: "passed" | "failed" | "not-run" | "refused";
  readonly exitCode: number | null;
  readonly outputDigest: string | null;
  readonly summary: string;
}

export interface CheckSet {
  readonly schema: "shell-vibes/check-set@1";
  readonly runId: string;
  readonly proposalId: string;
  readonly checks: readonly CheckResult[];
  readonly digest: string;
}

export interface BuildCandidate {
  readonly schema: "shell-vibes/build-candidate@1";
  readonly runId: string;
  readonly proposalId: string;
  readonly summary: string;
  readonly workspaceSnapshotDigest: string;
  readonly contextPackDigest: string;
  readonly changeSetDigest: string;
  readonly capabilityManifestDigest: string;
  readonly checkSetDigest: string;
  readonly changedPaths: readonly string[];
  readonly builtAt: string;
  readonly model: string;
  readonly provider: "codex" | "fixture";
  readonly digest: string;
}

export interface AppPropositionReview {
  readonly propositionId: string;
  readonly verdict: ReviewVerdict;
  readonly correction: string;
  readonly note: string;
  readonly revealedConfidence: boolean;
}

export interface AppReview {
  readonly schema: "shell-vibes/review@2";
  readonly runId: string;
  readonly revision: number;
  readonly predecessorDigest: string | null;
  readonly requestDigest: string;
  readonly proposalSetDigest: string;
  readonly contextPackDigest: string;
  readonly workspaceSnapshotDigest: string;
  readonly candidateDigest: string;
  readonly selectedProposalId: string | null;
  readonly propositions: readonly AppPropositionReview[];
  readonly generalNote: string;
  readonly sealed: boolean;
  readonly actor: "human-user";
  readonly updatedAt: string;
  readonly digest: string;
}

export interface Approval {
  readonly schema: "shell-vibes/approval@1";
  readonly runId: string;
  readonly requestDigest: string;
  readonly workspaceSnapshotDigest: string;
  readonly proposalSetDigest: string;
  readonly selectedProposalId: string;
  readonly contextPackDigest: string;
  readonly candidateDigest: string;
  readonly capabilityManifestDigest: string;
  readonly checkSetDigest: string;
  readonly changeSetDigest: string;
  readonly changedPaths: readonly string[];
  readonly reviewDigest: string;
  readonly reviewRevision: number;
  readonly approvedAt: string;
  readonly digest: string;
}

export interface CloseoutReceipt {
  readonly schema: "shell-vibes/closeout-receipt@1";
  readonly runId: string;
  readonly approvalDigest: string;
  readonly engineReceiptDigest: string;
  readonly targetCommit: string;
  readonly changedPaths: readonly string[];
  readonly appliedAt: string;
  readonly undoOf: string | null;
  readonly digest: string;
}

export interface MemoirRecord {
  readonly schema: "shell-vibes/memoir@1";
  readonly runId: string;
  readonly kind: "Mem" | "Moir" | "Memoir";
  readonly status: "accepted-successor" | "unpromoted-candidate";
  readonly sourceReviewDigest: string;
  readonly statement: string;
  readonly predecessor: string | null;
  readonly digest: string;
}

export interface RenownCompanion {
  readonly schema: "shell-vibes/renown-companion@1";
  readonly rag: string;
  readonly artifactSchema: string;
  readonly artifactDigest: string;
  readonly runId: string;
  readonly predecessor: string | null;
  readonly recordedAt: string;
  readonly digest: string;
}

export interface RunBundle {
  readonly state: AppState;
  readonly request: AppRequest;
  readonly snapshot: WorkspaceSnapshot | null;
  readonly context: ContextPack | null;
  readonly proposalSet: ProposalSet | null;
  readonly question: ProposeQuestion | null;
  readonly candidate: BuildCandidate | null;
  readonly changeSet: ChangeSet | null;
  readonly capabilities: CapabilityManifest | null;
  readonly checks: CheckSet | null;
  readonly review: AppReview | null;
  readonly schelling: SchellingReport | null;
  readonly approval: Approval | null;
  readonly receipt: CloseoutReceipt | null;
  readonly memoirs: readonly MemoirRecord[];
}
