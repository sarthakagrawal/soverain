/**
 * `@soverain/dialectic-core` — `separation.ts`: the separation receipt
 * (ADR-0050 §2). Separation is computed from git and from the two build
 * records, never asserted.
 *
 * {<Five checks, each a fact the receipt carries with its evidence: the two
 * worktrees are distinct real paths; the two branches are distinct refs; the
 * sets of paths each branch touched since the base intersect only inside the
 * two shared per-agent directories (portraits/observations/, renown-agent-
 * logs/) and even there on distinct file names; both build records exist and
 * carry a grounding manifest; the manifests name distinct principals. The
 * enforcement stamp is read from the manifests (`advisory` or `native`), so a
 * receipt can never claim more than the venue provided. A check that cannot
 * be computed is `false`, not skipped. ^definition ^invariant ^honest>}
 *
 * {<A sixth check, added 2026-09-10: the base must be an ancestor of BOTH
 * branches. The verb once accepted any `--base`; given a commit that was not
 * an ancestor it answered NOT-SEPARATED, charging the builders with three
 * files neither had opened — the orchestrator's own later commits. The
 * dennett orchestrator of the rag-hegelian-dialectic run found it by
 * re-running at the true merge-base. A receipt at a wrong base is not
 * evidence, so the CLI refuses to write one. ^decision ^ancestry>}
 *
 * Git is reached through `spawnSync` with an explicit `-C`; nothing here
 * changes the tree.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync } from "node:fs";

const FULL_COMMIT_SHA = /^[0-9a-f]{40}$/u;

export const SHARED_PREFIXES: readonly string[] = ["portraits/observations/", "renown-agent-logs/"];

export interface SeparationInput {
  readonly repo: string;
  readonly run: string;
  readonly base: string;
  readonly branchA: string;
  readonly branchB: string;
  readonly worktreeA: string;
  readonly worktreeB: string;
  readonly recordA: string;
  readonly recordB: string;
}

export interface Grounding {
  readonly principal: string | null;
  readonly policyDigest: string | null;
  readonly planDigest: string | null;
  readonly enforcement: string | null;
}

export interface SeparationReceipt {
  readonly schema: "soverain/dialectic-separation-receipt@1";
  readonly run: string;
  readonly base: string;
  readonly baseSha: string | null;
  readonly branches: readonly [string, string];
  readonly tipA: string | null;
  readonly tipB: string | null;
  readonly worktrees: readonly [string, string];
  readonly distinctWorktrees: boolean;
  readonly distinctBranches: boolean;
  /** Whether the base is an ancestor of branch A and of branch B; a diff from a non-ancestor is not the build's. */
  readonly baseIsAncestor: readonly [boolean, boolean];
  readonly touchedA: readonly string[];
  readonly touchedB: readonly string[];
  readonly intersectionOutsideShared: readonly string[];
  readonly intersectionInsideShared: readonly string[];
  readonly groundingA: Grounding;
  readonly groundingB: Grounding;
  readonly distinctPrincipals: boolean;
  readonly distinctPolicies: boolean;
  readonly enforcement: "advisory" | "native" | "mixed" | "unknown";
  readonly ok: boolean;
  readonly reasons: readonly string[];
}

function git(repo: string, args: readonly string[]): string | null {
  const result = spawnSync("git", ["-C", repo, ...args], { encoding: "utf8" });
  return result.status === 0 ? result.stdout : null;
}

/** `git merge-base --is-ancestor`: true, false, or null when git could not answer (an unknown ref, no repository). */
export function isAncestor(repo: string, base: string, branch: string): boolean | null {
  const result = spawnSync("git", ["-C", repo, "merge-base", "--is-ancestor", base, branch], { encoding: "utf8" });
  if (result.status === 0) return true;
  if (result.status === 1) return false;
  return null;
}

export function resolveCommit(repo: string, ref: string): string | null {
  const out = git(repo, ["rev-parse", "--verify", `${ref}^{commit}`]);
  const sha = out?.trim() ?? "";
  return FULL_COMMIT_SHA.test(sha) ? sha : null;
}

export function touchedPaths(repo: string, base: string, branch: string): readonly string[] | null {
  const out = git(repo, ["diff", "--name-only", `${base}..${branch}`]);
  if (out === null) return null;
  return out.split("\n").map((s) => s.trim()).filter((s) => s.length > 0).sort();
}

/** Reads the `grounding:` line of a build record and parses its JSON, plus the record's `agent:` as a fallback principal. */
export function readGrounding(recordPath: string): Grounding {
  if (!existsSync(recordPath)) return { principal: null, policyDigest: null, planDigest: null, enforcement: null };
  const text = readFileSync(recordPath, "utf8");
  const line = text.split(/\r?\n/u).find((l) => l.startsWith("grounding:"));
  const agentLine = text.split(/\r?\n/u).find((l) => l.startsWith("agent:"));
  const agent = agentLine === undefined ? null : agentLine.slice("agent:".length).trim();
  if (line === undefined) return { principal: agent, policyDigest: null, planDigest: null, enforcement: null };
  const jsonStart = line.indexOf("{");
  if (jsonStart === -1) return { principal: agent, policyDigest: null, planDigest: null, enforcement: null };
  try {
    const parsed = JSON.parse(line.slice(jsonStart)) as Record<string, unknown>;
    return {
      principal: agent,
      policyDigest: typeof parsed["policyDigest"] === "string" ? (parsed["policyDigest"] as string) : null,
      planDigest: typeof parsed["planDigest"] === "string" ? (parsed["planDigest"] as string) : null,
      enforcement: typeof parsed["enforcement"] === "string" ? (parsed["enforcement"] as string) : null,
    };
  } catch {
    return { principal: agent, policyDigest: null, planDigest: null, enforcement: null };
  }
}

function real(path: string): string | null {
  try {
    return realpathSync(path);
  } catch {
    return null;
  }
}

export function separationReceipt(input: SeparationInput): SeparationReceipt {
  const reasons: string[] = [];
  const baseSha = resolveCommit(input.repo, input.base);
  const tipA = resolveCommit(input.repo, input.branchA);
  const tipB = resolveCommit(input.repo, input.branchB);
  if (baseSha === null) reasons.push(`base ${input.base} does not resolve to a full forty-hex commit`);
  if (tipA === null) reasons.push(`branch ${input.branchA} does not resolve to a full forty-hex commit`);
  if (tipB === null) reasons.push(`branch ${input.branchB} does not resolve to a full forty-hex commit`);
  const realA = real(input.worktreeA);
  const realB = real(input.worktreeB);
  const distinctWorktrees = realA !== null && realB !== null && realA !== realB;
  if (!distinctWorktrees) reasons.push("worktrees are not two distinct real paths");
  const distinctBranches = input.branchA !== input.branchB && tipA !== null && tipB !== null;
  if (!distinctBranches) reasons.push("branches are not two distinct existing refs");
  const ancestorA = baseSha !== null && tipA !== null && isAncestor(input.repo, baseSha, tipA) === true;
  const ancestorB = baseSha !== null && tipB !== null && isAncestor(input.repo, baseSha, tipB) === true;
  if (!ancestorA) reasons.push(`base ${input.base} is not an ancestor of ${input.branchA}`);
  if (!ancestorB) reasons.push(`base ${input.base} is not an ancestor of ${input.branchB}`);
  const touchedA = baseSha !== null && tipA !== null ? touchedPaths(input.repo, baseSha, tipA) ?? [] : [];
  const touchedB = baseSha !== null && tipB !== null ? touchedPaths(input.repo, baseSha, tipB) ?? [] : [];
  if (touchedA.length === 0) reasons.push(`${input.branchA} touched nothing since ${input.base} (or the diff failed)`);
  if (touchedB.length === 0) reasons.push(`${input.branchB} touched nothing since ${input.base} (or the diff failed)`);
  const setB = new Set(touchedB);
  const both = touchedA.filter((p) => setB.has(p));
  const inShared = both.filter((p) => SHARED_PREFIXES.some((prefix) => p.startsWith(prefix)));
  const outside = both.filter((p) => !SHARED_PREFIXES.some((prefix) => p.startsWith(prefix)));
  if (outside.length > 0) reasons.push(`both builds touched: ${outside.join(", ")}`);
  if (inShared.length > 0) reasons.push(`both builds wrote the same shared-directory file: ${inShared.join(", ")}`);
  const groundingA = readGrounding(input.recordA);
  const groundingB = readGrounding(input.recordB);
  if (groundingA.policyDigest === null) reasons.push(`${input.recordA} has no parsable grounding manifest`);
  if (groundingB.policyDigest === null) reasons.push(`${input.recordB} has no parsable grounding manifest`);
  const distinctPrincipals = groundingA.principal !== null && groundingB.principal !== null && groundingA.principal !== groundingB.principal;
  if (!distinctPrincipals) reasons.push("principals are not two distinct names");
  const distinctPolicies = groundingA.policyDigest !== null && groundingB.policyDigest !== null && groundingA.policyDigest !== groundingB.policyDigest;
  if (!distinctPolicies) reasons.push("policy digests are not distinct (the two roles should ground different templates)");
  const stamps = new Set([groundingA.enforcement, groundingB.enforcement].filter((s): s is string => s !== null));
  const enforcement: SeparationReceipt["enforcement"] = stamps.size === 0 ? "unknown" : stamps.size > 1 ? "mixed" : stamps.has("native") ? "native" : "advisory";
  return {
    schema: "soverain/dialectic-separation-receipt@1",
    run: input.run,
    base: input.base,
    baseSha,
    branches: [input.branchA, input.branchB],
    tipA,
    tipB,
    worktrees: [input.worktreeA, input.worktreeB],
    distinctWorktrees,
    distinctBranches,
    baseIsAncestor: [ancestorA, ancestorB],
    touchedA,
    touchedB,
    intersectionOutsideShared: outside,
    intersectionInsideShared: inShared,
    groundingA,
    groundingB,
    distinctPrincipals,
    distinctPolicies,
    enforcement,
    ok: reasons.length === 0,
    reasons,
  };
}

/** The receipt as a renown 1.1 document — a record sequence plus one fact sequence per check. */
export function renderReceipt(receipt: SeparationReceipt): string {
  const mark = (b: boolean) => (b ? "yes" : "NO");
  return [
    "#!renown/1.1",
    `# Separation receipt — ${receipt.run}`,
    "",
    "{<record: separation-receipt",
    `schema: ${receipt.schema}`,
    `run: ${receipt.run}`,
    `base: ${receipt.base}`,
    `base-sha: ${receipt.baseSha ?? "none"}`,
    `branch-a: ${receipt.branches[0]}`,
    `tip-a: ${receipt.tipA ?? "none"}`,
    `branch-b: ${receipt.branches[1]}`,
    `tip-b: ${receipt.tipB ?? "none"}`,
    `worktree-a: ${receipt.worktrees[0]}`,
    `worktree-b: ${receipt.worktrees[1]}`,
    `distinct-worktrees: ${mark(receipt.distinctWorktrees)}`,
    `distinct-branches: ${mark(receipt.distinctBranches)}`,
    `base-ancestor-a: ${mark(receipt.baseIsAncestor[0])}`,
    `base-ancestor-b: ${mark(receipt.baseIsAncestor[1])}`,
    `touched-a: ${receipt.touchedA.length}`,
    `touched-b: ${receipt.touchedB.length}`,
    `intersection-outside-shared: ${receipt.intersectionOutsideShared.length === 0 ? "none" : receipt.intersectionOutsideShared.join(" | ")}`,
    `intersection-inside-shared: ${receipt.intersectionInsideShared.length === 0 ? "none" : receipt.intersectionInsideShared.join(" | ")}`,
    `principal-a: ${receipt.groundingA.principal ?? "none"}`,
    `principal-b: ${receipt.groundingB.principal ?? "none"}`,
    `policy-a: ${receipt.groundingA.policyDigest ?? "none"}`,
    `policy-b: ${receipt.groundingB.policyDigest ?? "none"}`,
    `distinct-principals: ${mark(receipt.distinctPrincipals)}`,
    `distinct-policies: ${mark(receipt.distinctPolicies)}`,
    `enforcement: ${receipt.enforcement}`,
    `verdict: ${receipt.ok ? "separated" : "NOT-SEPARATED"}`,
    `^separation-receipt ^${receipt.ok ? "separated" : "not-separated"}>}`,
    "",
    receipt.ok
      // The receipt's own prose obeys the fifteen-unit law it certifies: nested subsequences carry the counts
      // (the gandhi orchestrator found all six landed receipts at 25 units — no check read what the checker wrote).
      ? `{<Separation shown {<two worktrees and two branches>} {<${receipt.touchedA.length} and ${receipt.touchedB.length} paths touched, none shared outside the standing directories>} {<two principals under two policies>}; enforcement ${receipt.enforcement}. ^fact ^separated>}`
      : `{<Separation NOT shown ${receipt.reasons.map((reason) => `{<${reason}>}`).join(" ")}. ^fact ^not-separated>}`,
    "",
  ].join("\n");
}
