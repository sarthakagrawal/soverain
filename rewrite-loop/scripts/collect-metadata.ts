import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { relative, resolve } from "node:path";

import { ensureParent, git, repoRoot, run, sha256 } from "./lib.ts";

const root = repoRoot();
const runId = process.argv.find((value) => value.startsWith("--run-id="))?.slice("--run-id=".length) ?? "reference-2026-08-18";
const outputRoot = resolve(root, "rewrite-loop/runs", runId, "metadata");
const statusBeforeCollection = git(root, "status", "--porcelain=v1");
ensureParent(resolve(outputRoot, "manifest.json"));
const planPath = resolve(root, "rewrite-loop/runs", runId, "metadata/plan.json");
const plan = statSafe(planPath) ? JSON.parse(readFileSync(planPath, "utf8")) as { repositoryStart?: { branch?: string; head?: string; tree?: string; status?: string } } : {};
const eventsPath = resolve(root, "rewrite-loop/runs", runId, "metadata/events.jsonl");
const firstPublished = statSafe(eventsPath)
  ? readFileSync(eventsPath, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line) as { kind?: string; orchestratorCommit?: string }).find((event) => event.kind === "published" && typeof event.orchestratorCommit === "string")
  : undefined;
const inferredStartHead = plan.repositoryStart?.head
  ?? (firstPublished?.orchestratorCommit === undefined ? null : git(root, "rev-parse", `${firstPublished.orchestratorCommit}^`));

function walk(path: string): string[] {
  return readdirSync(path).flatMap((name) => {
    const child = resolve(path, name);
    return statSync(child).isDirectory() ? walk(child) : [child];
  });
}

const artifactRoots = [resolve(root, "rewrite-loop"), resolve(root, "soverain-rewrite-draft-1.md")];
const draft2 = resolve(root, "soverain-rewrite-draft-2.md");
if (statSafe(draft2)) artifactRoots.push(draft2);
const paths = artifactRoots.flatMap((path) => statSync(path).isDirectory() ? walk(path) : [path])
  // Generated viewer payloads embed the manifest, while the manifest hashes
  // the stable source artifacts. Excluding the payload and self-produced
  // verification files prevents an impossible recursive hash dependency.
  .filter((path) => ![
    "/metadata/hashes.sha256",
    "/metadata/manifest.json",
    "/metadata/verification.json",
    "/viewer/data.js",
    "/viewer/data.json",
  ].some((suffix) => path.endsWith(suffix)))
  .sort();
const hashes = paths.map((path) => `${sha256(readFileSync(path))}  ${relative(root, path)}`);
writeFileSync(resolve(outputRoot, "hashes.sha256"), `${hashes.join("\n")}\n`);

const tool = (command: string[]) => {
  try { return run(command, root); } catch (error) { return `unavailable: ${error instanceof Error ? error.message : String(error)}`; }
};
const manifest = {
  schema: "soverain/rewrite-run-manifest@1",
  runId,
  collectedAt: new Date().toISOString(),
  repository: {
    root,
    branch: git(root, "branch", "--show-current"),
    head: git(root, "rev-parse", "HEAD"),
    tree: git(root, "rev-parse", "HEAD^{tree}"),
    runStartHead: inferredStartHead,
    runStartTree: plan.repositoryStart?.tree ?? (inferredStartHead === null ? null : git(root, "rev-parse", `${inferredStartHead}^{tree}`)),
    runStartBranch: plan.repositoryStart?.branch ?? null,
    runStartStatus: plan.repositoryStart?.status ?? null,
    statusBeforeCollection,
    recentCommits: git(root, "log", "--format=%H%x09%aI%x09%s", "--max-count=80"),
    worktrees: git(root, "worktree", "list", "--porcelain"),
  },
  environment: {
    platform: process.platform,
    arch: process.arch,
    node: process.version,
    bun: Bun.version,
    git: tool(["git", "--version"]),
    codex: tool(["codex", "--version"]),
    os: tool(["uname", "-a"]),
  },
  evidence: {
    files: paths.map((path) => relative(root, path)),
    fileCount: paths.length,
    hashesFile: relative(root, resolve(outputRoot, "hashes.sha256")),
    combinedSha256: createHash("sha256").update(hashes.join("\n")).digest("hex"),
  },
  limitations: [
    "Git worktrees isolate branch content and provenance, not Unix read authority.",
    "Harkness enforcement in this repository is advisory and is not an OS sandbox.",
    "Public design rationale is recorded; private model chain-of-thought is neither captured nor disclosed.",
    "Codex service-side implementation details and unavailable telemetry cannot be reconstructed from local files.",
    "Generated viewer data embeds this manifest and is therefore excluded from the manifest hash set; viewer source, checks, and final rendered behavior are verified separately.",
    runId === "reference-2026-08-18"
      ? "Reference passes 1–2 preserve the pre-amendment brief gap; passes 3–5 are frozen from the corrected invocation-compliant role commits, with superseded attempts retained in Git and the manual event ledger."
      : "All configured role outputs in this run are required to carry influence ledgers; failed attempts outside this run ID remain separate versioned evidence rather than members of this event lineage.",
  ],
};
writeFileSync(resolve(outputRoot, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
process.stdout.write(`${JSON.stringify({ ok: true, runId, fileCount: paths.length, manifest: relative(root, resolve(outputRoot, "manifest.json")) })}\n`);

function statSafe(path: string): boolean {
  try { statSync(path); return true; } catch { return false; }
}
