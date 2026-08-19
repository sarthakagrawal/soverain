#!/usr/bin/env bun
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { applyCloseout, undoCloseout } from "./closeout.ts";
import { readJson } from "./canonical.ts";
import { doctor } from "./privacy.ts";
import { ReviewStore } from "./review-store.ts";
import { startReviewServer } from "./review-server.ts";
import { computeSchelling } from "./schelling.ts";
import { parseProposalSet } from "./types.ts";
import { finalizeReview, propose } from "./workflow.ts";
import { WorkflowStore } from "./workflow-store.ts";

function repositoryRoot(): string {
  const result = Bun.spawnSync(["git", "rev-parse", "--show-toplevel"], { stdout: "pipe", stderr: "pipe" });
  if (result.exitCode !== 0) throw new Error("shell-vibes must run in a Git worktree");
  return result.stdout.toString().trim();
}

const args = process.argv.slice(2);
const command = args[0];
const flag = (name: string): string | undefined => {
  const inline = args.find((value) => value.startsWith(`--${name}=`));
  if (inline !== undefined) return inline.slice(name.length + 3);
  const index = args.indexOf(`--${name}`);
  return index >= 0 ? args[index + 1] : undefined;
};
const has = (name: string): boolean => args.includes(`--${name}`);
const root = repositoryRoot();
const designRootRelative = "rewrite-loop/designs/shell-vibes-propose-review-schelling";
const rolesRelative = `${designRootRelative}/roles.json`;

async function main(): Promise<unknown> {
  if (command === "doctor") return doctor(resolve(root, "..", ".."));
  if (command === "propose" || command === "create") {
    const runId = flag("run-id") ?? new Date().toISOString().replace(/[:.]/g, "-");
    const privacy = flag("privacy") ?? "public-evidence";
    if (privacy !== "public-evidence" && privacy !== "private") throw new Error("--privacy must be public-evidence or private");
    return propose({
      root,
      runId,
      request: flag("request") ?? `${designRootRelative}/original-request.md`,
      target: flag("target") ?? root,
      model: flag("model") ?? "gpt-5.6-sol",
      privacy,
      discoveryRoot: flag("discovery-root") ?? "/Users/atlantic-01/dev",
      rolesRelative,
      designRootRelative,
      iterations: Number.parseInt(flag("iterations") ?? "5", 10),
    });
  }
  if (command === "review") {
    const runId = flag("run-id");
    if (runId === undefined) throw new Error("review requires --run-id");
    if (has("finalize")) return finalizeReview(root, runId);
    if (has("apply")) {
      const approved = flag("approve");
      if (approved === undefined) throw new Error("review --apply requires --approve <candidate-digest>");
      return applyCloseout(root, runId, approved);
    }
    if (has("undo")) return undoCloseout(root, runId);
    const workflow = new WorkflowStore(root, runId);
    const rawPort = flag("port");
    const served = startReviewServer({ root, workflow, ...(rawPort === undefined ? {} : { port: Number.parseInt(rawPort, 10) }) });
    process.stdout.write(`${JSON.stringify({ ok: true, runId, status: workflow.read().status, url: served.url })}\n`);
    await new Promise(() => {});
  }
  if (command === "schelling") {
    const runId = flag("run-id");
    if (runId === undefined || !has("once")) throw new Error("schelling requires --run-id and --once");
    const workflow = new WorkflowStore(root, runId);
    const state = workflow.read();
    const proposalSet = parseProposalSet(readJson<unknown>(resolve(workflow.runRoot, "proposal-set.json")));
    let review = null;
    try { review = new ReviewStore(root, runId).read(); } catch { review = null; }
    return computeSchelling(runId, proposalSet, review);
  }
  throw new Error("usage: shell-vibes <propose|create|review|schelling|doctor> [options]");
}

try {
  const result = await main();
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
} catch (error) {
  process.stderr.write(`shell-vibes: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}
