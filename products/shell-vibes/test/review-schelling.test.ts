import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

import { ReviewStore } from "../src/review-store.ts";
import { computeSchelling } from "../src/schelling.ts";
import { fixtureProposalSet, fixtureState } from "./helpers.ts";

const temporary: string[] = [];
afterEach(() => { for (const path of temporary.splice(0)) rmSync(path, { recursive: true, force: true }); });

function repository(): string {
  const root = mkdtempSync(resolve(tmpdir(), "shell-vibes-review-")); temporary.push(root);
  const init = Bun.spawnSync(["git", "init"], { cwd: root, stdout: "pipe", stderr: "pipe" });
  if (init.exitCode !== 0) throw new Error(init.stderr.toString());
  return root;
}

describe("Review closes evidence, not authority", () => {
  test("autosaves with compare-and-swap and demands corrections plus an exact selection before seal", () => {
    const root = repository();
    const proposals = fixtureProposalSet();
    const store = new ReviewStore(root, "review-1");
    const initial = store.initialize(fixtureState("review-1"), proposals, "csrf", "2026-08-19T00:00:00.000Z");
    const partial = { ...initial, propositions: initial.propositions.map((item, index) => index === 0 ? { ...item, verdict: "wrong", correction: "" } : item) };
    expect(() => store.update(partial, 0, proposals)).toThrow("requires a correction");
    const saved = store.update({ ...partial, propositions: partial.propositions.map((item, index) => index === 0 ? { ...item, correction: "The first user remains one person, but the evidence boundary is narrower." } : item) }, 0, proposals, "2026-08-19T00:01:00.000Z");
    expect(saved.revision).toBe(1);
    expect(() => store.update(saved, 0, proposals)).toThrow("stale review revision");
    expect(() => store.update({ ...saved, sealed: true }, 1, proposals)).toThrow("requires one proposal and every proposition judgment");
    const sealed = store.update({ ...saved, selectedProposalId: proposals.recommendationId, sealed: true, propositions: saved.propositions.map((item) => item.verdict === "unanswered" ? { ...item, verdict: "true" } : item) }, 1, proposals, "2026-08-19T00:02:00.000Z");
    expect(sealed.sealed).toBeTrue();
    expect(store.exportTracked(resolve(root, "tracked")).eventCount).toBe(3);
  });
});

describe("Schelling is reviewed counterfactual stability", () => {
  test("never calls the pre-review proposal a Schelling point", () => {
    const report = computeSchelling("run", fixtureProposalSet(), null, "2026-08-19T00:00:00.000Z");
    expect(report.pointIdentified).toBeFalse();
    expect(report.status).toBe("pre-review");
    expect(report.nonClaims).toContain("Agent agreement is not user evidence.");
  });
});
