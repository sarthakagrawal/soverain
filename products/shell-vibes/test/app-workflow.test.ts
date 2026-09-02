import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

import { ensureAppPaths, resolveAppPaths } from "../src/app-home.ts";
import { ShellVibesApplication } from "../src/app-workflow.ts";

const temporary: string[] = [];
afterEach(() => { for (const path of temporary.splice(0)) rmSync(path, { recursive: true, force: true }); });

function git(cwd: string, ...args: string[]): string {
  const result = Bun.spawnSync(["git", ...args], { cwd, stdout: "pipe", stderr: "pipe" });
  if (result.exitCode !== 0) throw new Error(result.stderr.toString());
  return result.stdout.toString().trim();
}

function fixture(): { app: ShellVibesApplication; repository: string; home: string } {
  const repository = mkdtempSync(resolve(tmpdir(), "shell-vibes-app-repo-"));
  const home = mkdtempSync(resolve(tmpdir(), "shell-vibes-app-home-"));
  temporary.push(repository, home);
  git(repository, "init", "--quiet");
  git(repository, "config", "user.email", "test@example.invalid");
  git(repository, "config", "user.name", "Shell Vibes Test");
  writeFileSync(resolve(repository, "README.md"), "# Fixture\n\nOriginal bytes.\n");
  git(repository, "add", "README.md");
  git(repository, "commit", "--quiet", "-m", "chore: initialize fixture");
  writeFileSync(resolve(repository, "unrelated-notes.txt"), "dirty and unrelated\n");
  const paths = resolveAppPaths(home);
  ensureAppPaths(paths);
  return { app: new ShellVibesApplication(paths, { fixture: true }), repository, home };
}

function judgments(bundle: ReturnType<ShellVibesApplication["getRun"]>, verdict: "true" | "partly" | "wrong" = "true") {
  return bundle.proposalSet!.propositions.map((entry) => ({ propositionId: entry.id, verdict, correction: verdict === "true" ? "" : "Corrected by the human user.", note: "" }));
}

describe("Shell Vibes 0.2 application workflow", () => {
  test("proposes, reviews, finds a Schelling point, applies exact bytes, and undoes without touching unrelated dirt", () => {
    const { app, repository } = fixture();
    let bundle = app.startRun({ request: "Create a monochrome guidance artifact for this fixture.", workspace: repository });
    expect(bundle.state.status).toBe("questioning");
    expect(bundle.context?.retrieval.some((hop) => hop.term === "monochrome" && hop.via === "exact")).toBeTrue();
    expect(bundle.context?.retrieval.some((hop) => hop.from === "monochrome" && hop.term === "review" && hop.via === "authored-affects")).toBeTrue();
    expect(bundle.context?.embeddingCandidates).toEqual([]);
    expect(existsSync(resolve(repository, "MONOCHROME.md"))).toBeFalse();

    bundle = app.answerQuestion(bundle.state.runId, "Keep this focused; no reusable framework is needed.");
    expect(bundle.state.status).toBe("awaiting-review");
    expect(bundle.candidate?.provider).toBe("fixture");
    expect(bundle.changeSet?.files.map((file) => file.path)).toEqual(["MONOCHROME.md"]);
    expect(existsSync(resolve(repository, "MONOCHROME.md"))).toBeFalse();
    expect(() => app.saveReview(bundle.state.runId, 0, { selectedProposalId: bundle.candidate!.proposalId, propositions: judgments(bundle, "wrong").map((entry, index) => index === 0 ? { ...entry, correction: "" } : entry), sealed: false })).toThrow("requires a correction");

    const id = bundle.state.runId;
    bundle = app.saveReview(id, 0, { selectedProposalId: bundle.candidate!.proposalId, propositions: judgments(bundle), generalNote: "The focused candidate matches the requested outcome.", sealed: false });
    expect(bundle.review?.revision).toBe(1);
    expect(() => app.saveReview(id, 0, { selectedProposalId: bundle.candidate!.proposalId, propositions: judgments(bundle), sealed: false })).toThrow("review conflict");
    bundle = app.saveReview(id, 1, { selectedProposalId: bundle.candidate!.proposalId, propositions: judgments(bundle), generalNote: "The focused candidate matches the requested outcome.", sealed: true });
    expect(bundle.state.status).toBe("ready-to-closeout");
    expect(bundle.schelling?.pointIdentified).toBeTrue();
    expect(bundle.memoirs.every((record) => record.status === "unpromoted-candidate")).toBeTrue();

    const approval = app.prepareApproval(id);
    writeFileSync(resolve(repository, "unrelated-notes.txt"), "dirty, unrelated, and changed again\n");
    bundle = app.apply(id, approval.digest);
    expect(bundle.state.status).toBe("closed-out");
    expect(readFileSync(resolve(repository, "MONOCHROME.md"), "utf8")).toContain("Create a monochrome guidance artifact");
    expect(readFileSync(resolve(repository, "unrelated-notes.txt"), "utf8")).toBe("dirty, unrelated, and changed again\n");
    expect(git(repository, "show", "--name-only", "--format=", "HEAD")).toBe("MONOCHROME.md");

    bundle = app.undo(id);
    expect(bundle.state.status).toBe("closed-out");
    expect(bundle.receipt?.undoOf).not.toBeNull();
    expect(existsSync(resolve(repository, "MONOCHROME.md"))).toBeFalse();
    expect(readFileSync(resolve(repository, "unrelated-notes.txt"), "utf8")).toBe("dirty, unrelated, and changed again\n");
    expect(git(repository, "status", "--porcelain=v1")).toContain("?? unrelated-notes.txt");
  }, 60_000);

  test("rebuilds a selected counterproposal and refuses a stale target file", () => {
    const { app, repository } = fixture();
    let bundle = app.startRun({ request: "Create a local guidance artifact.", workspace: repository });
    bundle = app.answerQuestion(bundle.state.runId, "Keep the immediate change focused.");
    const original = bundle.candidate!.digest;
    const alternative = bundle.proposalSet!.proposals.find((proposal) => proposal.id !== bundle.candidate!.proposalId)!;
    bundle = app.saveReview(bundle.state.runId, 0, { selectedProposalId: alternative.id, propositions: judgments(bundle), sealed: false });
    expect(bundle.state.status).toBe("awaiting-review");
    expect(bundle.candidate?.proposalId).toBe(alternative.id);
    expect(bundle.candidate?.digest).not.toBe(original);
    expect(bundle.review?.revision).toBe(0);

    bundle = app.saveReview(bundle.state.runId, 0, { selectedProposalId: alternative.id, propositions: judgments(bundle), sealed: true });
    expect(bundle.state.status).toBe("ready-to-closeout");
    const target = bundle.changeSet!.files[0]!.path;
    writeFileSync(resolve(repository, target), "intervening target bytes\n");
    expect(() => app.prepareApproval(bundle.state.runId)).toThrow("stale or mismatched baseline");
  }, 60_000);
});
