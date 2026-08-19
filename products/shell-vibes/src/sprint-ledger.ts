import { RunStore, type Clock, type IsoUtcTimestamp, type RunManifest, type Sha256Hex } from "@soverain/sprint-core";
import { resolve } from "node:path";

import { canonicalJson, sha256 } from "./canonical.ts";
import type { SchellingReport } from "./types.ts";

function timestamp(value: string): IsoUtcTimestamp {
  return value.replace(/\.\d{3}Z$/, "Z") as IsoUtcTimestamp;
}

export function recordSprintCandidate(runRoot: string, report: SchellingReport): readonly unknown[] {
  const now = timestamp(report.generatedAt);
  const clock: Clock = { now: () => now };
  const draft = {
    schema: "sprint/run-manifest@1" as const,
    chainNoun: "shell-vibes-schelling" as RunManifest["chainNoun"],
    chainDigest: sha256("shell-vibes-schelling@1") as Sha256Hex,
    steps: Object.freeze([]),
    workspace: runRoot,
    inputDigest: sha256(canonicalJson(report)) as Sha256Hex,
    judge: Object.freeze({ provider: "recorded" as const, promptVersion: "shell-vibes/schelling@1", promptDigest: sha256("shell-vibes/schelling@1") as Sha256Hex }),
    spawner: Object.freeze({ kind: "recorded" as const, enforcement: "none" as const }),
  };
  const digest = sha256(canonicalJson(draft)) as Sha256Hex;
  const manifest = Object.freeze({ ...draft, digest, runId: `run:${digest}`, frozenAt: now }) as RunManifest;
  const store = new RunStore({ db: resolve(runRoot, "sprint.db"), env: {} });
  store.openRun(manifest, clock);
  if (report.nextQuestion !== null) {
    store.recordProposal({
      runId: manifest.runId,
      ordinal: 0,
      currentSpineDigest: sha256(canonicalJson(report.dimensions)) as Sha256Hex,
      text: report.nextQuestion.prompt,
      rationale: "Highest-scoring unasked consequential-distance question after burden and risk penalties; remains unpromoted.",
    }, clock);
  }
  store.closeRun(manifest.runId, "passed", clock);
  const proposals = store.listProposals({ runId: manifest.runId });
  store.close();
  return proposals;
}
