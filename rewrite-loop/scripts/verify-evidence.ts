import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

import { ensureParent, git, repoRoot } from "./lib.ts";

const root = repoRoot();
const runId = process.argv.find((value) => value.startsWith("--run-id="))?.slice("--run-id=".length) ?? "reference-2026-08-18";
const finalRelative = process.argv.find((value) => value.startsWith("--final="))?.slice("--final=".length) ?? "soverain-rewrite-draft-2.md";
const iterationsArgument = process.argv.find((value) => value.startsWith("--iterations="))?.slice("--iterations=".length);
const iterationCount = iterationsArgument === undefined ? 5 : Number.parseInt(iterationsArgument, 10);
if (!Number.isInteger(iterationCount) || iterationCount < 1 || iterationCount > 12) throw new Error("--iterations must be an integer from 1 to 12");
const metadataRoot = resolve(root, "rewrite-loop/runs", runId, "metadata");
const failures: string[] = [];
const checks: Record<string, unknown> = {};

function read(relative: string): string {
  const path = resolve(root, relative);
  if (!existsSync(path)) {
    failures.push(`missing required evidence: ${relative}`);
    return "";
  }
  return readFileSync(path, "utf8");
}

const hashLines = read(`rewrite-loop/runs/${runId}/metadata/hashes.sha256`).trim().split("\n").filter(Boolean);
let verifiedHashes = 0;
for (const line of hashLines) {
  const match = /^([a-f0-9]{64})  (.+)$/.exec(line);
  if (match === null) {
    failures.push(`malformed hash line: ${line}`);
    continue;
  }
  const [, expected, relative] = match;
  const path = resolve(root, relative);
  if (!path.startsWith(`${root}/`) || !existsSync(path)) {
    failures.push(`hashed path missing or escaped: ${relative}`);
    continue;
  }
  const actual = createHash("sha256").update(readFileSync(path)).digest("hex");
  if (actual !== expected) failures.push(`hash mismatch: ${relative}`);
  else verifiedHashes += 1;
}
checks.hashes = { listed: hashLines.length, verified: verifiedHashes };

const requiredOutputs: string[] = [];
const runIterations = `rewrite-loop/runs/${runId}/iterations`;
const useRunOutputs = existsSync(resolve(root, runIterations, "01", "synthesis.md"));
// The reference run preserves passes 1–2 as the pre-amendment gap. Corrected,
// invocation-compliant passes 3–5 must satisfy the influence-honesty policy.
const influenceLedgerRequiredFrom = runId === "reference-2026-08-18" ? 3 : 1;
for (let iteration = 1; iteration <= iterationCount; iteration += 1) {
  const n = String(iteration).padStart(2, "0");
  for (const name of ["venture-analysis.md", "missionary-analysis.md", "synthesis.md"]) {
    const relative = `${useRunOutputs ? runIterations : "rewrite-loop/iterations"}/${n}/${name}`;
    requiredOutputs.push(relative);
    const content = read(relative);
    if (iteration >= influenceLedgerRequiredFrom && !content.includes("## Influence and acknowledgments")) {
      failures.push(`missing influence ledger: ${relative}`);
    }
  }
}
checks.iterations = {
  requiredOutputs: requiredOutputs.length,
  source: useRunOutputs ? runIterations : "rewrite-loop/iterations",
  influenceLedgerRequiredFrom,
  preservedGap: influenceLedgerRequiredFrom === 3 ? [1, 2] : [],
};

const finalDraft = read(finalRelative);
const finalIteration = String(iterationCount).padStart(2, "0");
const finalSynthesis = read(`${useRunOutputs ? runIterations : "rewrite-loop/iterations"}/${finalIteration}/synthesis.md`);
if (finalDraft !== finalSynthesis) failures.push(`canonical draft is not byte-identical to iteration ${finalIteration} synthesis`);
checks.canonicalDraft = { path: finalRelative, finalIteration, byteIdenticalToFinalSynthesis: finalDraft === finalSynthesis };

const trackedSouls = git(root, "ls-files", "SOUL.md", "SOUL.rn");
if (trackedSouls !== "") failures.push(`orchestration branch tracks role souls: ${trackedSouls}`);
checks.separation = { orchestratorTracksSouls: trackedSouls !== "", securityBoundary: false, kind: "procedural-git-provenance" };

const result = {
  schema: "soverain/rewrite-evidence-verification@1",
  runId,
  verifiedAt: new Date().toISOString(),
  ok: failures.length === 0,
  checks,
  failures,
};
ensureParent(resolve(metadataRoot, "verification.json"));
writeFileSync(resolve(metadataRoot, "verification.json"), `${JSON.stringify(result, null, 2)}\n`);

if (failures.length > 0) {
  process.stderr.write(`${failures.map((failure) => `- ${failure}`).join("\n")}\n`);
  process.exit(1);
}
process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
