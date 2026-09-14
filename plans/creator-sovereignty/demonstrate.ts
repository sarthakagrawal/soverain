import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  parseDocument, markdownProfile, type DocumentId,
} from "@soverain/renown-core";
import {
  checkRecord, evaluateFold, foldRational, printTide, printMemoir,
} from "@soverain/renown-algebra";
import {
  all, eq, evaluate, type WorkAtom, type LabelId, type ArtifactId,
} from "@soverain/soverain-kernel";

// {<This executable composes existing public package exports. All events are
// synthetic and one-house. Pure rule membership is not grounded authority.
// No filesystem provider, network, payment or signature verifier is simulated
// as if it were implemented. ^contract ^synthetic ^boundary>}
const path = new URL("./creator-flow.rn", import.meta.url);
const source = readFileSync(path, "utf8");
const digest = (bytes: string) => createHash("sha256").update(bytes).digest("hex");
function graphOf(bytes: string) {
  const result = parseDocument(bytes, {
    documentId: "creator-flow.rn" as DocumentId,
    profile: markdownProfile,
  });
  assert.equal(result.ok, true);
  if (!result.ok) throw new Error("The demonstration record must parse.");
  return result.graph;
}
const graph = graphOf(source);
assert.deepEqual(checkRecord(graph), []);

// {<The resource is an opaque identifier. Its membership result does not
// depend on a local path. The casts create the fixture's branded IDs only;
// it does not validate a real resource or grant an action. ^invariant ^why>}
const atom: WorkAtom = {
  id: "demo-action" as WorkAtom["id"],
  process: "demo" as WorkAtom["process"],
  resource: "urn:creator-demo:poem" as WorkAtom["resource"],
  operation: "adapt" as WorkAtom["operation"],
  method: "presentation" as WorkAtom["method"],
  before: digest("poem-version-one") as WorkAtom["before"],
  after: digest("adaptation-version-one") as WorkAtom["after"],
  labels: new Set(["creative-work" as LabelId]),
  evidence: new Set([digest(source) as ArtifactId]),
};
const rule = all(eq("resource", "urn:creator-demo:poem"), eq("operation", "adapt"));
assert.equal(evaluate(rule, atom), true);
assert.equal(evaluate(rule, { ...atom, operation: "publish" as WorkAtom["operation"] }), false);

// {<Pin the snapshot's existing policy explicitly where it matters to this
// example. Hop attenuation is an existing, contested policy input; these
// values illustrate that implementation, not a proposed cash split.
// ^constraint ^policy-input ^not-settlement>}
const rate = foldRational(1, 2);
const options = { policy: {
  sourceSeed: foldRational(0), hopAttenuation: foldRational(1, 2),
  likesFeedPotential: false, potentialCarries: false,
} };
const before = evaluateFold(graph, rate, { asOf: "250" }, options);
assert.deepEqual(before.tide.nodes.get("adaptation")?.will, foldRational(0));
const after = evaluateFold(graph, rate, { asOf: "300" }, options);
assert.deepEqual(after.tide.nodes.get("adaptation")?.will, foldRational(1));
assert.deepEqual(after.tide.nodes.get("poem")?.will, foldRational(3, 8));
assert.deepEqual(after.tide.nodes.get("repetition")?.will, foldRational(1, 4));
const ledger = printTide(after.tide);
const memoir = printMemoir(after.memoir);
const replay = evaluateFold(graph, rate, { asOf: "300" }, options);
assert.equal(printTide(replay.tide), ledger);
assert.equal(printMemoir(replay.memoir), memoir);
graphOf(ledger);
graphOf(memoir);

const inflated = graphOf(source.replace(
  "^influence(poem[0.75],repetition[0.25])",
  "^influence(poem[1],repetition[1])",
));
assert.ok(checkRecord(inflated).length > 0);
const crossed = graphOf(source.replace(
  "^house(studio) ^handle(adaptation)",
  "^house(peer) ^handle(adaptation)",
));
assert.throws(() => evaluateFold(crossed, rate, { asOf: "300" }, options));

process.stdout.write(`#!renown/1.1
# Creator-flow demonstration result

{<record: demonstration-result
schema: soverain/demonstration-result@1
command: bun run plans/creator-sovereignty/demonstrate.ts
implementation-base: 5818f058e0d5c13a78215b903b5181a716375622
input-sha256: ${digest(source)}
ledger-print-sha256: ${digest(ledger)}
memoir-print-sha256: ${digest(memoir)}
^evidence ^synthetic ^replay>}

{<The kernel matches an adaptation action on an opaque resource identifier and rejects a publish action under the same rule. This is inert membership, not an access grant. ^result ^resource-identity ^authority-boundary>}

{<Before the synthetic acceptance, the adaptation has zero Will. After acceptance it has 1; the poem has 3/8 and its declared lesson has 1/4 under the pinned snapshot policy. These values apply to works under one evaluator, never to human worth or cash entitlements. ^result ^will ^one-house ^not-settlement>}

{<The same source produces a parseable ledger and memoir; both replay byte-identically. Inflated influence shares are diagnosed and crossing an influence into another house is refused. ^result ^verified ^negative-controls>}

{<This demonstrates composition of the existing kernel, Renown parser and shared evaluator. It does not demonstrate asset custody, independent authorization of remote resources, Writ persistence, a working creator UI, cross-house exchange, settlement, or truthful external outcome verification. Those are acceptance work in the execution plan. ^limitation ^next-work>}
`);
