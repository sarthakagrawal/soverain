/**
 * Fleet Fabric operational records.
 *
 * These interfaces describe the repository's private control plane. They are
 * deliberately not exported from any @soverain package and are not canonical
 * Soverain process or primitive types.
 */

export type UsageChannel =
  | "runtime-library"
  | "tooling-build-ci"
  | "data-schema"
  | "operations"
  | "spec-planned"
  | "copied-legacy-violation";

export type UsageLevel =
  | "none"
  | "name-only"
  | "mention"
  | "planned"
  | "stub-legacy"
  | "linked"
  | "integrated"
  | "operational";

export type ReadinessState =
  | "production-confirmed"
  | "reported-live-unverified"
  | "under-three-hours-validated"
  | "under-three-hours-estimate-unverified"
  | "not-qualified"
  | "unknown";

export type Confidence = "high" | "medium" | "low";

export interface Evidence {
  readonly logicalPath: string;
  readonly resolvedPath: string;
  readonly line?: number;
  readonly channel: UsageChannel;
  readonly kind: string;
  readonly excerpt: string;
  readonly digest: string;
}

export interface ManifestBoundary {
  readonly logicalPath: string;
  readonly resolvedPath: string;
  readonly manifest: string;
  readonly kind: string;
}

export interface ProjectBoundary {
  readonly id: string;
  readonly projectId: string;
  readonly logicalPath: string;
  readonly manifestKinds: readonly string[];
  readonly boundaryKind: "package" | "deployable" | "build-brief";
  readonly inheritsCanonicalAuthority: true;
  readonly independentAuthorityAllowed: false;
}

export interface ReadinessAssessment {
  readonly state: ReadinessState;
  readonly p90HumanMinutes: number | null;
  readonly machineMinutes: number | null;
  readonly blockers: readonly string[];
  readonly confidence: Confidence;
  readonly evidenceDate: string;
}

export interface ProjectRecord {
  readonly id: string;
  readonly logicalPath: string;
  readonly resolvedPath: string | null;
  readonly entryKind: "directory" | "file" | "symlink" | "other" | "unreadable";
  readonly gitRoot: boolean;
  readonly manifests: readonly ManifestBoundary[];
  readonly usageChannels: readonly UsageChannel[];
  readonly usageLevel: UsageLevel;
  readonly evidence: readonly Evidence[];
  readonly lifecycle: string;
  readonly readiness: ReadinessAssessment;
  readonly capabilities: readonly string[];
  readonly observableOutcome: string | null;
  readonly acceptanceCommand: string | null;
  readonly stackGaps: readonly string[];
  readonly violations: readonly string[];
  readonly scanErrors: readonly string[];
  readonly notes: readonly string[];
}

export interface BuildBriefRecord {
  readonly id: string;
  readonly logicalPath: string;
  readonly resolvedPath: string;
  readonly status: string;
  readonly relationship: "greenfield" | "revive-extension" | "shipped" | "in-build" | "unknown";
  readonly matchedProjects: readonly string[];
  readonly confidence: Confidence;
  readonly usableNow: readonly string[];
  readonly ordinaryStackGaps: readonly string[];
  readonly protectedTypeProposals: readonly string[];
  readonly developmentHypothesis: string;
  readonly userHypothesis: string;
  readonly acceptanceExperiment: string;
}

export interface FleetSnapshot {
  readonly schemaVersion: 1;
  readonly generatedAt: string;
  readonly devRoot: string;
  readonly authorityRoot: string;
  readonly scanPolicy: {
    readonly staticOnly: true;
    readonly followedBriefSymlinks: true;
    readonly arbitrarySymlinksFollowed: false;
    readonly externalCommandsExecuted: false;
  };
  readonly projects: readonly ProjectRecord[];
  readonly boundaries: readonly ProjectBoundary[];
  readonly buildBriefs: readonly BuildBriefRecord[];
  readonly reconciliation: {
    readonly topLevelEntries: number;
    readonly classifiedEntries: number;
    readonly discoveredManifests: number;
    readonly discoveredBoundaries: number;
    readonly entriesWithErrors: number;
  };
}

export interface CapabilityRecord {
  readonly id: string;
  readonly status: "implemented-and-verified" | "implemented-with-acceptance-debt" | "unavailable";
  readonly enforcement?: "advisory" | "native";
  readonly evidence: readonly string[];
  readonly limitation: string | null;
}

export interface CapabilityLedger {
  readonly schemaVersion: 1;
  readonly generatedAt: string;
  readonly capabilities: readonly CapabilityRecord[];
}

export interface CompatibilityReceipt {
  readonly schemaVersion: 1;
  readonly activationEpoch: string;
  readonly consumerId: string;
  readonly consumerDigest: string;
  readonly stackTreeDigest: string;
  readonly protectedManifestDigest: string;
  readonly environment: {
    readonly platform: string;
    readonly architecture: string;
    readonly runtime: string;
    readonly sandbox: "linux-rootless-podman" | "static-only";
  };
  readonly command: readonly string[];
  readonly result: "pass" | "fail" | "blocked";
  readonly observedAt: string;
  readonly evidence: readonly string[];
}

export interface ProtectedCandidateBinding {
  readonly changeId: string;
  readonly baseCommit: string;
  readonly manifestDigest: string;
  readonly candidateDigest: string;
  readonly authoritySourceDigest: string;
  readonly expiresAt: string;
}

export interface CandidateCompatibilityReceipt {
  readonly schema: "fleet-candidate-compatibility@1";
  readonly candidate: ProtectedCandidateBinding;
  readonly consumerId: string;
  readonly consumerDigest: string;
  readonly consumerCommit: string;
  readonly consumerTreeDigest: string;
  readonly protectedManifestDigest: string;
  readonly dependencyBundle: {
    readonly path: string;
    readonly manifestSha256: string;
    readonly archiveSha256: string;
    readonly authorityPackagesDigest: string;
  } | null;
  readonly environment: {
    readonly platform: string;
    readonly architecture: string;
    readonly runtime: string;
    readonly sandbox: "linux-rootless-podman" | "static-only";
    readonly network: "none" | "not-executed";
    readonly sourceMount: "read-only" | "not-mounted";
    readonly dependencyMount: "read-only" | "not-mounted";
    readonly lifecycleScripts: "disabled" | "not-executed";
    readonly packageAuthority: "SOVERAIN2_ROOT-read-only-links" | "not-executed";
    readonly verifierImage: string | null;
  };
  readonly command: readonly string[];
  readonly result: "pass" | "fail" | "blocked";
  readonly observedAt: string;
  readonly evidence: {
    readonly exitCode: number | null;
    readonly outputDigest: string;
    readonly excerpt: string;
    readonly log: { readonly path: string; readonly sha256: string } | null;
  };
}

export interface DeploymentEntrypoint {
  readonly schemaVersion: 1;
  readonly consumerId: string;
  readonly consumerDigest: string;
  readonly stackTreeDigest: string;
  readonly artifactDigest: string;
  readonly command: readonly [string, ...string[]];
}

export interface ActiveFleetEpoch {
  readonly schemaVersion: 1;
  readonly activationEpoch: string;
  readonly candidateRef: string;
  readonly stackTreeDigest: string;
  readonly receiptDigests: readonly string[];
  readonly deployments: readonly {
    readonly consumerId: string;
    readonly consumerDigest: string;
    readonly artifactDigest: string;
  }[];
  readonly activatedAt: string;
}

export interface ProtectedSurfaceManifest {
  readonly schemaVersion: 2;
  readonly humanRatified: boolean;
  readonly authorityRoot: string;
  readonly allowedSignersFile: string;
  readonly requiredKeyType: "ssh-ed25519";
  readonly protectedGlobs: readonly string[];
  readonly proposalRoot: string;
  readonly renownAuthorityRecord: string;
  readonly defaultReceiptGatedPaths: readonly string[];
  readonly governancePaths: readonly string[];
  readonly governanceGlobs: readonly string[];
  readonly allowedGateIds: readonly string[];
  readonly explanation: string;
}
