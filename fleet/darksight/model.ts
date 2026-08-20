export type ParityStateName =
  | "current"
  | "presentation-debt"
  | "repairing"
  | "blocked-protected"
  | "failed"
  | "sla-breached";

export interface InventoryIssue {
  readonly id: string;
  readonly kind: "manifest-drift" | "registration-drift" | "unclassified-source" | "shared-semantics-missing" | "presentation-missing" | "native-adapter-invalid";
  readonly severity: "release-blocking" | "repairable";
  readonly message: string;
  readonly capabilityId?: string;
  readonly evidence: readonly string[];
}

export interface DarksightInventory {
  readonly schemaVersion: 1;
  readonly generatedAt: string;
  readonly renownVersion: string;
  readonly renownSourceDigest: string;
  readonly catalogDigest: string;
  readonly adapterDigest: string;
  readonly commands: {
    readonly manifest: readonly string[];
    readonly registered: readonly string[];
    readonly catalog: readonly string[];
  };
  readonly settings: {
    readonly manifest: readonly string[];
    readonly catalog: readonly string[];
  };
  readonly activationEvents: readonly string[];
  readonly customEditors: readonly string[];
  readonly views: readonly string[];
  readonly classifiedSources: Readonly<Record<string, "host-adapter" | "extension-semantics" | "service-entrypoint">>;
  readonly issues: readonly InventoryIssue[];
}

export interface ParityDebt {
  readonly id: string;
  readonly capabilityId: string | null;
  readonly reason: InventoryIssue["kind"];
  readonly state: Exclude<ParityStateName, "current">;
  readonly detectedAt: string;
  readonly dueAt: string;
  readonly attempts: number;
  readonly lastAttemptAt: string | null;
  readonly evidence: readonly string[];
}

export interface ParityBaseline {
  readonly schemaVersion: 1;
  readonly renownVersion: string;
  readonly renownSourceDigest: string;
  readonly catalogDigest: string;
  readonly adapterDigest: string;
  readonly observedAt: string;
}

export interface DarksightParityState {
  readonly schemaVersion: 1;
  readonly reconciledAt: string;
  readonly baseline: ParityBaseline;
  readonly state: ParityStateName;
  readonly debts: readonly ParityDebt[];
}

export interface AdapterJob {
  readonly schemaVersion: 1;
  readonly id: string;
  readonly capabilityId: string;
  readonly baseline: ParityBaseline;
  readonly createdAt: string;
  readonly dueAt: string;
  readonly allowedPaths: readonly string[];
  readonly forbiddenPaths: readonly string[];
  readonly acceptanceCommands: readonly (readonly [string, ...string[]])[];
  readonly promptFile: string;
}

export interface ParityReceipt {
  readonly schemaVersion: 1;
  readonly status: "current";
  readonly renownVersion: string;
  readonly renownSourceDigest: string;
  readonly catalogDigest: string;
  readonly adapterDigest: string;
  readonly protocolVersion: 2;
  readonly darksightArtifactDigest: string;
  readonly verifiedCapabilities: readonly string[];
  readonly commands: readonly (readonly string[])[];
  readonly observedAt: string;
  readonly evidence: readonly string[];
  readonly uiStories: readonly string[];
  readonly uiScreenshots: readonly { readonly name: string; readonly sha256: string }[];
}
