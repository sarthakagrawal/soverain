/** Clean-checkout demonstration of Shore's five end-to-end product builds. */
import { readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { calibrate, reviewQueue } from "../src/calibration.js";
import { canonicalJson, sha256 } from "../src/canonical.js";
import { createCorpusGrant, materializePacket } from "../src/corpus.js";
import { coverageFor, extractEvidence, persistEvidence, resolveEvidenceExcerpt } from "../src/evidence.js";
import { compileReading, verifyReading } from "../src/reading.js";
import {
  createResolution,
  createReviewPack,
  importResolutionBundle,
  persistResolution,
  sealResolutionBundle,
  statementDigest,
  verifyReviewPack,
} from "../src/resolution.js";
import { ShoreStore } from "../src/store.js";
import { NOW, createCorpus, temporary } from "../test/helpers.js";

function invariant(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`SHORE DEMO FAILED: ${message}`);
}

const sourceRoot = createCorpus({
  "selected/one.md": "2026-05-01 You compare alternatives before committing to consequential work.",
  "selected/two.md": "2026-08-18 You freeze evidence before reviewing a conclusion.",
  "unselected/canary.md": "SHORE-DEMO-PRIVATE-CANARY must remain outside every authorized product surface.",
}, [
  { name: "selected", pattern: "selected/**" },
  { name: "unselected", pattern: "unselected/**" },
]);
const stateRoot = temporary("shore-demo-state-");

try {
  const store = new ShoreStore(stateRoot);
  const grant = createCorpusGrant({ name: "demo consent", desks: [{ root: sourceRoot, desk: "selected" }], now: NOW });
  store.append("shore/corpus-grant@1", grant as unknown as Record<string, unknown>, "demo: freeze selected corpus");
  const packet = materializePacket(grant);
  let evidence;
  try {
    const bytes = readFileSync(packet.path, "utf8");
    invariant(!bytes.includes("SHORE-DEMO-PRIVATE-CANARY"), "unselected content entered the clean-room packet");
    evidence = extractEvidence(packet.packet, { now: NOW, minimumCharacters: 8, domain: "decision-making" });
  } finally {
    packet.dispose();
  }
  invariant(evidence.length === 2, "the selected desk did not produce its two exact spans");
  console.log("SHORE BUILD 1 — SHORELINE: PASS (selected-only grant, temporary packet, no canary)");

  const storedEvidence = persistEvidence(store, evidence);
  for (const record of storedEvidence) invariant(resolveEvidenceExcerpt(record).length > 0, `evidence ${record.evidenceId} did not rejoin its span`);
  const coverage = coverageFor(grant, storedEvidence);
  invariant(coverage.excluded.length > 0 && coverage.visibleDesks.join() === "selected", "coverage did not record its visible and excluded universe");
  console.log("SHORE BUILD 2 — SOUNDINGS: PASS (exact spans, contradiction-ready ledger, coverage limits)");

  const candidates = [{
    text: "You tend to freeze and compare evidence before consequential decisions.",
    evidenceIds: storedEvidence.map((record) => record.evidenceId),
    domain: "decision-making",
    rationale: "Two committed writings connect consequential decisions with comparison and frozen evidence.",
    competing: {
      text: "You use this ritual only when someone explicitly asks for it.",
      evidenceIds: [storedEvidence[0]!.evidenceId],
      prediction: "Newly authorized low-stakes work would omit the ritual.",
    },
  }];
  const reading = compileReading({ subject: "demo subject", grant, evidence: storedEvidence, candidates, coverage, now: NOW, store });
  store.append("shore/reading@1", reading as unknown as Record<string, unknown>, "demo: publish sealed reading");
  invariant(verifyReading(reading), "the reading seal did not verify");
  invariant(reading.statements.every((statement) => statement.bet >= 0.05 && statement.bet <= 0.95), "a forecast escaped its bounded range");
  console.log("SHORE BUILD 3 — SEALED READING: PASS (Sprint verification, deterministic support, bounded bet, seal)");

  const statement = reading.statements[0]!;
  const correctionText = "You often freeze and compare evidence before consequential decisions when the cost justifies it.";
  const self = createResolution(store, {
    reading,
    statementId: statement.statementId,
    resolverId: "self",
    resolverRole: "self",
    verdict: "partly",
    correctedText: correctionText,
    editKind: "narrow",
    note: "The original was too absolute.",
    evidenceChallenge: { evidenceId: statement.evidenceIds[0]!, reason: "One span is a single episode, not proof of an invariant trait." },
    resolvedAt: "2026-08-18T14:00:00Z",
  });
  persistResolution(store, self);
  const pack = createReviewPack({ reading, evidence: storedEvidence, now: "2026-08-18T14:01:00Z" });
  store.append("shore/review-pack@1", pack as unknown as Record<string, unknown>, "demo: create claims-only review pack");
  invariant(verifyReviewPack(pack) && pack.selectedEvidence.length === 0, "the default review pack was not valid and claims-only");
  const bundle = sealResolutionBundle({
    packDigest: pack.digest,
    readingSeal: reading.seal,
    resolverId: "trusted-reader",
    resolverRole: "trusted-reader",
    responses: [{ statementDigest: statementDigest(statement), verdict: "true", note: "Observed repeatedly.", resolvedAt: "2026-08-18T14:02:00Z" }],
    createdAt: "2026-08-18T14:03:00Z",
  });
  invariant(importResolutionBundle(store, reading, pack, bundle).length === 1, "the trusted-reader response did not import");
  invariant(importResolutionBundle(store, reading, pack, bundle).length === 1, "idempotent re-import did not return the canonical resolution");
  invariant(canonicalJson(reading).includes(statement.proposition.digest), "the sealed original disappeared after correction");
  console.log("SHORE BUILD 4 — HEARING: PASS (append-only correction, challenge, claims-only review, idempotent import)");

  const laterPacket = materializePacket(grant);
  let contradiction;
  try {
    contradiction = extractEvidence(laterPacket.packet, {
      now: "2026-08-19T12:00:00Z",
      minimumCharacters: 8,
      domain: "decision-making",
      relation: "contradicts",
    });
  } finally {
    laterPacket.dispose();
  }
  const allEvidence = [...storedEvidence, ...persistEvidence(store, contradiction)];
  const later = compileReading({
    subject: "demo subject",
    grant,
    evidence: allEvidence,
    candidates: [{ ...candidates[0]!, text: correctionText, handle: self.correction!.proposition.handle }],
    coverage: coverageFor(grant, allEvidence),
    now: "2026-08-19T12:01:00Z",
    store,
    priorReadingSeal: reading.seal,
  });
  store.append("shore/reading@1", later as unknown as Record<string, unknown>, "demo: publish longitudinal reading");
  const calibrationResolutions = Array.from({ length: 5 }, (_, index) => createResolution(store, {
    reading: later,
    statementId: later.statements[0]!.statementId,
    resolverId: `reader-${index}`,
    resolverRole: "trusted-reader",
    verdict: index % 2 === 0 ? "true" : "false",
    resolvedAt: `2026-08-19T13:0${index}:00Z`,
  }));
  calibrationResolutions.forEach((record) => persistResolution(store, record));
  const resolutions = store.list("shore/resolution@1") as unknown as ReturnType<typeof createResolution>[];
  const calibration = calibrate([reading, later], resolutions, "2026-08-19T14:00:00Z");
  const queue = reviewQueue([reading, later], resolutions, allEvidence);
  invariant(later.lineage.priorReadingSeal === reading.seal, "the later reading lost its lineage");
  invariant(calibration.segments.some((segment) => segment.samples >= 5 && segment.bins.some((bin) => !bin.suppressed)), "compatible calibration did not cross the disclosure floor");
  invariant(queue.some((item) => item.reasons.includes("proposition-meaning-changed")), "meaning drift was not queued explicitly");
  console.log("SHORE BUILD 5 — TIDE TABLE: PASS (version lineage, separated review causes, segmented calibration)");
  console.log("SHORE END-TO-END DEMO: PASS");
} finally {
  rmSync(sourceRoot, { recursive: true, force: true });
  rmSync(stateRoot, { recursive: true, force: true });
  rmSync(join(dirname(stateRoot), ".shore-runtime", sha256(stateRoot)), { recursive: true, force: true });
}
