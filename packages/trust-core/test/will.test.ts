import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createMeshWillAdapter, openMeshWillAdapter, orderPublishedMeshWill } from "../../../fleet/src/will/mesh.ts";
import { parseMeshWillEvaluation, type MeshWillEvaluation } from "../src/will-view.ts";
import { authorLens, parseLens } from "../src/lens.ts";
import { WillStore } from "../../../fleet/src/will/store.ts";
import { runTide, shadowTidePolicy } from "../../../fleet/src/will/tide.ts";
import { syntheticPrincipleRef } from "../../../fleet/src/will/influence-scan.ts";
import { rational } from "../../../fleet/src/will/rational.ts";
import { willDigest } from "../../../fleet/src/will/canonical.ts";
import { createIdentity } from "../src/identity.ts";

test("Will views replay the canonical ledger, ignore imported values and isolate evaluator houses", async () => {
  const directory = await mkdtemp(join(tmpdir(), "mesh-will-")), path = join(directory, "will.sqlite");
  const house = "primary-superuser", other = createIdentity().house, store = new WillStore(path);
  const asOf = "2026-09-09T00:00:00.000Z", principle = syntheticPrincipleRef("renown-first-search");
  try {
    const tide = runTide({ store, evaluatorPrincipal: house, principle, policy: shadowTidePolicy(["count"], asOf), asOf, decayRate: rational(1, 2), scorerDigest: willDigest("mesh-will-test") }).record;
    const adapter = createMeshWillAdapter(store), view = adapter.project("resource:a", house, { tideId: tide.tideId, will: "99999999/1" });
    expect(view.exactValue).toBe("0/1");
    expect(view.verification).toBe("canonical-replay");
    expect(parseMeshWillEvaluation({ ...view, resource: `trust://${other}/documents/idea` }).evaluatorHouse).toBe(house);
    for (const evaluator of [house, "none", "evaluator:research", "reading {<carefully>} ^claim"]) {
      const source = authorLens({ id: "will", name: "Will", include: [], exclude: [], order: "will", evaluatorHouse: evaluator, hue: "read" });
      expect(parseLens(source).evaluatorHouse).toBe(evaluator);
    }
    expect(() => adapter.project("resource:a", other, tide.tideId)).toThrow("WILL_MESH_EVALUATOR_MISMATCH");
    expect(() => createMeshWillAdapter().project("resource:a", house, tide)).toThrow("WILL_MESH_REPLAY_STORE_REQUIRED");
    expect(adapter.order(["unrated", "resource:a"], house, [{ ...view, exactValue: "999999/1" }])).toEqual(["resource:a", "unrated"]);
    expect(adapter.order(["unrated", "resource:a"], other, [view])).toEqual(["unrated", "resource:a"]);
    expect(() => adapter.order(["resource:a"], house, [{ ...view, tide: "forged-tide" }])).toThrow();
    store.close();
    const before = await readFile(path), readonly = openMeshWillAdapter(path);
    try { expect(readonly.project("resource:a", house, tide.tideId)).toEqual(view); } finally { readonly.close?.(); }
    expect(await readFile(path)).toEqual(before);
  } finally { try { store.close(); } catch {} await rm(directory, { recursive: true, force: true }); }
});

test("public historical Will ordering keeps exact fractions, editions, evaluator houses and unrated values separate", () => {
  const house = createIdentity().house, other = createIdentity().house, digest = "a".repeat(64), old = "b".repeat(64);
  const ref = (id: string, edition = digest) => `trust://${house}/documents/${id}?rev=${edition}`;
  const view = (id: string, exactValue: string, evaluatorHouse = house, principleDigest = digest): MeshWillEvaluation => ({ schema: "trust-will-view@1", resource: `trust://${house}/documents/${id}`, evaluatorHouse, tide: `tide-${id}-${principleDigest}`, asOf: "2026-09-09T00:00:00.000Z", principle: "knowledge", principleRevision: "v1", principleDigest, status: "complete", exactValue, verification: "canonical-replay" });
  const input = [ref("unrated"), ref("a"), ref("b"), ref("zero"), ref("other")];
  const views = [view("a", "1/1"), view("b", "9007199254740993/9007199254740992"), view("zero", "0/1"), view("other", "1000/1", other), view("a", "10000/1", house, old)];
  expect(Number("9007199254740993") / Number("9007199254740992")).toBe(1);
  expect(orderPublishedMeshWill(input, house, views)).toEqual([ref("b"), ref("a"), ref("zero"), ref("unrated"), ref("other")]);
  expect(orderPublishedMeshWill(input, other, views)[0]).toBe(ref("other"));
  expect(() => orderPublishedMeshWill(input, house, [view("a", "2/2")])).toThrow();
  expect(() => orderPublishedMeshWill(input, house, [view("a", "1/0")])).toThrow();
});
