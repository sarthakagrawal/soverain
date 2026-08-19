import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { extractProposalSet } from "../src/proposal-markup.ts";
import type { DoctorReport } from "../src/privacy.ts";
import type { ProposalSet, WorkflowState } from "../src/types.ts";

export const repositoryRoot = resolve(import.meta.dir, "../../..");

export function fixtureProposalSet(): ProposalSet {
  return extractProposalSet(readFileSync(resolve(repositoryRoot, "rewrite-loop/designs/shell-vibes-propose-review-schelling/initial-draft.md"), "utf8"));
}

export function fixtureState(runId: string, proposalSetDigest = "a".repeat(64), contextManifestDigest = "b".repeat(64)): WorkflowState {
  return {
    schema: "shell-vibes/workflow@1",
    runId,
    status: "awaiting-review",
    revision: 3,
    createdAt: "2026-08-19T00:00:00.000Z",
    updatedAt: "2026-08-19T00:00:00.000Z",
    baseHead: "c".repeat(40),
    baseTree: "d".repeat(40),
    requestDigest: "e".repeat(64),
    proposalSetDigest,
    contextManifestDigest,
    privacyStatus: "privacy-not-certified",
    limitations: [],
  };
}

export function fakeCertifiedReport(): DoctorReport {
  return {
    schema: "shell-vibes/doctor@1",
    checkedAt: "2026-08-19T00:00:00.000Z",
    platform: "linux",
    architecture: "x64",
    provenanceIsolation: "git-worktrees",
    harkness: "advisory",
    privateCell: "native-certified-linux",
    privateModeAvailable: true,
    closeout: "local-git-files-only",
    facts: [],
  };
}
