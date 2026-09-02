import { WillStore } from "./_scratch_store_node.ts";
import { ingestGitLedger } from "./git-ledger.ts";
import { runTide, replayTide, shadowTidePolicy } from "./tide.ts";
import { rational } from "./rational.ts";
import { willDigest } from "./canonical.ts";

const root = process.argv[2];
const principal = "primary-superuser";
const store = new WillStore(":memory:");

const gitReport = ingestGitLedger(root, store, principal);
console.log("GIT LEDGER REPORT:", JSON.stringify(gitReport, null, 2));

const asOf = new Date().toISOString();
const events = store.events({ evaluatorPrincipal: principal });
const units = events.filter((e) => e.schema === "will-value-event@1").map((e) => e.unit);
console.log(`ingested ${events.length} evidence events across ${new Set(units).size} distinct units`);

const outcome = runTide({
  store,
  evaluatorPrincipal: principal,
  principle: {
    principleId: "principle:renown-first-search",
    displayLabel: "renown-first-search",
    handle: "renown-first-search",
    revision: "unratified",
    digest: willDigest("principle-atom:renown-first-search"),
    clauses: ["unratified-atom"],
  },
  policy: shadowTidePolicy(units, asOf),
  asOf,
  decayRate: rational(1, 2),
  scorerDigest: willDigest("shadow-tide-scorer@1"),
});
console.log("TIDE RUN:", JSON.stringify({
  created: outcome.created,
  tideId: outcome.record.tideId,
  tideIndex: outcome.record.tideIndex,
  asOf: outcome.record.asOf,
  status: outcome.record.status,
  will: outcome.record.will,
  carried: outcome.record.carried,
  freshMint: outcome.record.freshMint,
  attentionMint: outcome.record.attentionMint,
  contactSheetEntries: outcome.record.contactSheet.length,
}, null, 2));

const replay = replayTide(store, outcome.record.tideId);
console.log("REPLAY IDENTICAL:", replay.identical);
if (!replay.identical) {
  console.log("STORED:", JSON.stringify(replay.stored));
  console.log("RECOMPUTED:", JSON.stringify(replay.recomputed));
  process.exit(1);
}

// A second, independent replay call to further stress determinism.
const replay2 = replayTide(store, outcome.record.tideId);
console.log("REPLAY 2 IDENTICAL:", replay2.identical);

store.close();
process.exit(replay.identical && replay2.identical ? 0 : 1);
