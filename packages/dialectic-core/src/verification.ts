import { existsSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

import { FULL_COMMIT_SHA, parseCandidate } from "./candidate.js";

interface ReceiptPins {
  readonly baseSha: string | null;
  readonly tipA: string | null;
  readonly tipB: string | null;
}

interface ObjectCheck {
  readonly name: "base" | "tip-a" | "tip-b" | "candidate";
  readonly sha: string | null;
  readonly exists: boolean;
}

export interface VerifiedRecord {
  readonly schema: "soverain/dialectic-verified@1";
  readonly run: string;
  readonly integration: string;
  readonly receiptPath: string;
  readonly candidatePath: string;
  readonly pins: ReceiptPins & { readonly candidateSha: string | null };
  readonly objects: readonly ObjectCheck[];
  readonly candidateAncestor: boolean;
  readonly ok: boolean;
  readonly reasons: readonly string[];
}

function git(repo: string, args: readonly string[]): number {
  return spawnSync("git", ["-C", repo, ...args], { stdio: "ignore" }).status ?? 1;
}

function line(source: string, name: string): string | null {
  const match = source.match(new RegExp(`^${name}:\\s*(\\S+)\\s*$`, "mu"));
  return match?.[1] ?? null;
}

function pinned(source: string | null, name: string, reasons: string[]): string | null {
  if (source === null) {
    reasons.push(`${name} cannot be read from the separation receipt`);
    return null;
  }
  const value = line(source, name);
  if (value === null) {
    reasons.push(`separation receipt does not carry ${name}; it is not pinned`);
    return null;
  }
  if (!FULL_COMMIT_SHA.test(value)) {
    reasons.push(`separation receipt ${name} is not a full forty-hex commit; refs and abbreviations are not resolved`);
    return null;
  }
  return value;
}

function read(path: string, label: string, reasons: string[]): string | null {
  if (!existsSync(path)) {
    reasons.push(`${label} is missing at ${path}`);
    return null;
  }
  try {
    return readFileSync(path, "utf8");
  } catch (error) {
    reasons.push(`${label} cannot be read at ${path}: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}

export function verifyRun(repo: string, run: string, integration: string): VerifiedRecord {
  const reasons: string[] = [];
  const receiptPath = join(repo, "dialectic", "receipts", run, "separation.rn");
  const candidatePath = join(repo, "dialectic", "synthesis", run, "candidate.txt");
  const receiptSource = read(receiptPath, "separation receipt", reasons);
  const candidateSource = read(candidatePath, "candidate record", reasons);
  const baseSha = pinned(receiptSource, "base-sha", reasons);
  const tipA = pinned(receiptSource, "tip-a", reasons);
  const tipB = pinned(receiptSource, "tip-b", reasons);
  const candidateModule = candidateSource === null ? null : parseCandidate(candidateSource);
  const candidateSha = candidateModule?.sha ?? null;
  if (candidateModule === null) reasons.push("candidate.txt does not begin with the canonical candidate record");
  else if (candidateModule.run !== run) reasons.push(`candidate record names run ${candidateModule.run}, not ${run}`);

  const candidates: readonly ObjectCheck[] = [
    { name: "base", sha: baseSha, exists: baseSha !== null && git(repo, ["cat-file", "-e", `${baseSha}^{commit}`]) === 0 },
    { name: "tip-a", sha: tipA, exists: tipA !== null && git(repo, ["cat-file", "-e", `${tipA}^{commit}`]) === 0 },
    { name: "tip-b", sha: tipB, exists: tipB !== null && git(repo, ["cat-file", "-e", `${tipB}^{commit}`]) === 0 },
    { name: "candidate", sha: candidateSha, exists: candidateSha !== null && git(repo, ["cat-file", "-e", `${candidateSha}^{commit}`]) === 0 },
  ];
  for (const object of candidates) {
    if (!object.exists) reasons.push(`${object.name} object is not present as a commit: ${object.sha ?? "missing"}`);
  }
  const candidateAncestor = candidateSha !== null && git(repo, ["merge-base", "--is-ancestor", candidateSha, integration]) === 0;
  if (!candidateAncestor) reasons.push(`candidate ${candidateSha ?? "missing"} is not an ancestor of integration ref ${integration}`);
  return {
    schema: "soverain/dialectic-verified@1",
    run,
    integration,
    receiptPath,
    candidatePath,
    pins: { baseSha, tipA, tipB, candidateSha },
    objects: candidates,
    candidateAncestor,
    ok: reasons.length === 0,
    reasons,
  };
}
