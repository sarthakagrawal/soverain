import { ingestHouseLedger } from "./house-ledger.ts";

// Minimal duck-typed fake WillStore: just the methods house-ledger.ts /
// git-ledger.ts's ingestDerivedEvents actually call.
function fakeStore() {
  const evidence = [];
  const attention = [];
  return {
    events: () => evidence,
    append: (event) => { evidence.push(event); return { created: true, event, payloadDigest: "x" }; },
    attentionEvents: () => attention,
    appendAttention: (event) => { attention.push(event); return { created: true, event }; },
    _dump: () => ({ evidence, attention }),
  };
}

const siteA = [
  '{"id":"v1","type":"view","accession":"TA-26-E-005","observedAt":"2026-08-31T10:00:00.000Z"}',
  '{"id":"l1","type":"like","accession":"TA-26-E-005","observedAt":"2026-08-31T10:05:00.000Z"}',
  '{"id":"o1","type":"outcome","accession":"TA-26-E-005","observedAt":"2026-08-31T10:10:00.000Z","kind":"subscription","value":{"numerator":"1","denominator":"1"},"unit":"subscription"}',
  'not even json',
  '{"id":"o2","type":"outcome","accession":"TA-26-E-005","observedAt":"2026-08-31T10:11:00.000Z","kind":"rsvp","value":{"numerator":"1","denominator":"1"},"unit":"like"}',
].join("\n");

const siteB = [
  '{"id":"v2","type":"view","accession":"TA-20-P-001","observedAt":"2026-08-31T11:00:00.000Z"}',
].join("\n");

const sources = [
  { site: "sarthak-one", path: "n/a", text: siteA },
  { site: "ursa2", path: "n/a", text: siteB },
];

const store = fakeStore();
const report1 = ingestHouseLedger(sources, store, "sarthak");
console.log("REPORT 1:", JSON.stringify(report1, null, 2));
console.log("STORE AFTER 1:", JSON.stringify(store._dump(), null, 2));

const report2 = ingestHouseLedger(sources, store, "sarthak");
console.log("REPORT 2 (idempotent re-run):", JSON.stringify(report2, null, 2));
