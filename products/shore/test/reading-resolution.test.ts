import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import fc from "fast-check";
import { calibrate, reviewQueue } from "../src/calibration.js";
import { canonicalJson } from "../src/canonical.js";
import { createCorpusGrant, materializePacket } from "../src/corpus.js";
import { coverageFor, extractEvidence, persistEvidence } from "../src/evidence.js";
import { compileReading, verifyReading } from "../src/reading.js";
import {
  createResolution,
  createReviewPack,
  importResolutionBundle,
  persistResolution,
  renderReviewPackHtml,
  sealResolutionBundle,
  statementDigest,
  verifyResolutionBundle,
  verifyReviewPack,
} from "../src/resolution.js";
import { ShoreStore } from "../src/store.js";
import { NOW, createCorpus, temporary } from "./helpers.js";

function fixture() {
  const root = createCorpus({
    "selected/a.md": "2026-06-01 You asked for alternatives to be compared before making the decision.",
    "selected/b.md": "2026-08-18 You chose to freeze the evidence before reviewing the conclusion.",
  }, [{ name: "selected", pattern: "selected/**" }]);
  const store = new ShoreStore(temporary("shore-state-"));
  const grant = createCorpusGrant({ name: "reading", desks: [{ root, desk: "selected" }], now: NOW });
  store.append("shore/corpus-grant@1", grant, "grant test corpus");
  const packet = materializePacket(grant);
  const evidence = extractEvidence(packet.packet, { now: NOW, minimumCharacters: 8, domain: "process" });
  packet.dispose();
  persistEvidence(store, evidence);
  const candidates = [{
    text: "You prefer to freeze evidence before making a consequential judgment.",
    evidenceIds: evidence.map((record) => record.evidenceId),
    domain: "process",
    rationale: "Two separate committed writings connect decisions to frozen evidence.",
  }];
  const input = { subject: "test subject", grant, evidence, candidates, coverage: coverageFor(grant, evidence), now: NOW, store };
  const reading = compileReading(input);
  store.append("shore/reading@1", reading, "publish test reading");
  return { root, store, grant, evidence, input, reading };
}

describe("sealed readings", () => {
  test("frozen inputs reproduce and every seal field is load-bearing", () => {
    const { reading, input } = fixture();
    const second = compileReading(input);
    expect(canonicalJson(second)).toBe(canonicalJson(reading));
    expect(verifyReading(reading)).toBe(true);
    const paths: (string | number)[][] = [];
    const visit = (value: unknown, path: (string | number)[]) => {
      if (value !== null && typeof value === "object") {
        for (const [key, child] of Object.entries(value)) {
          if (path.length === 0 && key === "seal") continue;
          visit(child, [...path, Array.isArray(value) ? Number(key) : key]);
        }
      } else paths.push(path);
    };
    visit(reading, []);
    expect(paths.length).toBeGreaterThan(30);
    for (const path of paths) {
      const tampered = structuredClone(reading) as unknown as Record<string | number, unknown>;
      let cursor = tampered;
      for (const segment of path.slice(0, -1)) cursor = cursor[segment] as Record<string | number, unknown>;
      const last = path.at(-1)!;
      const prior = cursor[last];
      cursor[last] = typeof prior === "string" ? `${prior}-tampered` : typeof prior === "number" ? prior + 0.000_001 : typeof prior === "boolean" ? !prior : "tampered-null";
      expect(verifyReading(tampered as unknown as typeof reading)).toBe(false);
    }
    expect(verifyReading({ ...reading, seal: "0".repeat(64) })).toBe(false);
  });

  test("a claim with an unavailable evidence id cannot be published", () => {
    const { input } = fixture();
    expect(() => compileReading({
      ...input,
      candidates: [{ ...input.candidates[0]!, evidenceIds: ["evidence:unavailable"] }],
    })).toThrow("unavailable evidence");
  });

  test("publication verifies every evidence record against its pinned Writ blob and exact span", () => {
    const { input, evidence } = fixture();
    const tampered = [{
      ...evidence[0]!,
      source: { ...evidence[0]!.source, quoteDigest: "0".repeat(64) },
    }, ...evidence.slice(1)];
    expect(() => compileReading({ ...input, evidence: tampered })).toThrow("no longer joins");
  });

  test("publication rejects evidence from a different corpus grant", () => {
    const { input, evidence } = fixture();
    expect(() => compileReading({
      ...input,
      evidence: [{ ...evidence[0]!, grantId: "grant:foreign" }, ...evidence.slice(1)],
    })).toThrow("different corpus grant");
  });

  test("a claim cannot generalize into a domain its cited support does not cover", () => {
    const { input } = fixture();
    expect(() => compileReading({
      ...input,
      candidates: [{ ...input.candidates[0]!, domain: "unseen-domain" }],
    })).toThrow("no supporting evidence in its declared domain");
  });

  test("visible contradictory evidence in the claim domain cannot be dropped by regeneration", () => {
    const { input, evidence } = fixture();
    const contradiction = { ...evidence[1]!, evidenceId: `evidence:${"c".repeat(64)}`, relation: "contradicts" as const };
    const reading = compileReading({
      ...input,
      evidence: [evidence[0]!, contradiction],
      candidates: [{ ...input.candidates[0]!, evidenceIds: [evidence[0]!.evidenceId] }],
    });
    expect(reading.statements[0]!.evidenceIds).toContain(contradiction.evidenceId);
    expect(reading.statements[0]!.supportStrength).toBeLessThan(1);
  });

  test("portable reading and default review pack contain neither excerpts nor source paths", () => {
    const { root, reading, evidence } = fixture();
    const pack = createReviewPack({ reading, evidence, now: NOW });
    expect(pack.selectedEvidence).toEqual([]);
    expect(JSON.stringify(reading)).not.toContain(root);
    expect(JSON.stringify(pack)).not.toContain(root);
    expect(JSON.stringify(pack)).not.toContain("You asked for alternatives");
    expect(verifyReviewPack(pack)).toBe(true);
    expect(verifyReviewPack({ ...pack, subject: "tampered" })).toBe(false);
    const reviewHtml = renderReviewPackHtml(pack);
    expect(reviewHtml).not.toContain("You asked for alternatives");
    const script = /<script>([\s\S]*)<\/script>/.exec(reviewHtml)?.[1];
    expect(script).toBeDefined();
    expect(() => new Function(script!)).not.toThrow();
    const evidencePack = createReviewPack({ reading, evidence, selectedEvidenceIds: [evidence[0]!.evidenceId], now: NOW });
    const evidenceHtml = renderReviewPackHtml(evidencePack);
    expect(evidencePack.selectedEvidence[0]!.excerpt).toContain("You asked for alternatives");
    expect(evidenceHtml).toContain("Evidence the subject explicitly chose to share");
    expect(evidenceHtml).toContain("You asked for alternatives");
    expect(evidenceHtml).not.toContain(root);
    const foreign = { ...evidence[0]!, evidenceId: `evidence:${"f".repeat(64)}`, grantId: "grant:foreign" };
    expect(() => createReviewPack({
      reading,
      evidence: [...evidence, foreign],
      selectedEvidenceIds: [foreign.evidenceId],
      now: NOW,
    })).toThrow("outside the sealed reading");
  });

  test("a digested trusted-reader bundle is tamper-evident and imports idempotently", () => {
    const { store, reading, evidence } = fixture();
    const pack = createReviewPack({ reading, evidence, now: NOW });
    store.append("shore/review-pack@1", pack, "create test review pack");
    const bundle = sealResolutionBundle({
      packDigest: pack.digest,
      readingSeal: reading.seal,
      resolverId: "reader-1",
      resolverRole: "trusted-reader",
      responses: [{
        statementDigest: statementDigest(reading.statements[0]!),
        verdict: "false",
        correctedText: "You sometimes freeze evidence, but only when the decision is expensive.",
        note: "The absolute wording misses low-stakes choices.",
        resolvedAt: "2026-08-18T16:00:00Z",
      }],
      createdAt: "2026-08-18T16:01:00Z",
    });
    expect(verifyResolutionBundle(bundle, pack)).toBe(true);
    expect(verifyResolutionBundle({ ...bundle, resolverId: "intruder" }, pack)).toBe(false);
    expect(importResolutionBundle(store, reading, pack, bundle)).toHaveLength(1);
    expect(importResolutionBundle(store, reading, pack, bundle)).toHaveLength(1);
    expect(store.list("shore/resolution@1")).toHaveLength(1);
  });
});

describe("append-only hearing", () => {
  test("resolver isolation and proposition preservation hold over generated hearings", () => {
    fc.assert(fc.property(
      fc.uniqueArray(fc.integer({ min: 1, max: 999 }), { minLength: 1, maxLength: 5 }),
      fc.stringMatching(/^[A-Za-z0-9][A-Za-z0-9 .,!?-]{0,79}$/),
      (resolverNumbers, correctionText) => {
        const { store, reading } = fixture();
        const sealedOriginal = canonicalJson(reading);
        const self = createResolution(store, {
          reading,
          statementId: "S01",
          resolverId: "self",
          resolverRole: "self",
          verdict: "partly",
          correctedText: correctionText.trim(),
          editKind: "clarify",
          resolvedAt: "2026-08-18T13:00:00Z",
        });
        persistResolution(store, self);
        resolverNumbers.forEach((number, index) => persistResolution(store, createResolution(store, {
          reading,
          statementId: "S01",
          resolverId: `reader-${number}`,
          resolverRole: "trusted-reader",
          verdict: index % 2 === 0 ? "true" : "false",
          resolvedAt: `2026-08-18T13:00:${String(index + 1).padStart(2, "0")}Z`,
        })));
        const reopened = new ShoreStore(store.root);
        const records = reopened.list("shore/resolution@1");
        expect(new Set(records.map((record) => record.resolverId)).size).toBe(resolverNumbers.length + 1);
        expect(records).toHaveLength(resolverNumbers.length + 1);
        expect(canonicalJson(reading)).toBe(sealedOriginal);
        expect(self.correction?.proposition.predecessorDigest).toBe(reading.statements[0]!.proposition.digest);
        expect(self.correction?.proposition.version).toBe(reading.statements[0]!.proposition.version + 1);
      },
    ), { numRuns: 10, seed: 20260818 });
  }, 20_000);

  test("resolver state is isolated, durable across restart, and the sealed original survives correction", () => {
    const { store, reading } = fixture();
    const original = canonicalJson(reading);
    const self = createResolution(store, {
      reading,
      statementId: "S01",
      resolverId: "self",
      resolverRole: "self",
      verdict: "partly",
      correctedText: "You often freeze evidence before consequential judgments, when the cost justifies it.",
      note: "The original was too absolute.",
      resolvedAt: "2026-08-18T12:03:00Z",
    });
    persistResolution(store, self);
    const reader = createResolution(store, {
      reading,
      statementId: "S01",
      resolverId: "reader-1",
      resolverRole: "trusted-reader",
      verdict: "true",
      note: "I have seen this repeatedly.",
      resolvedAt: "2026-08-18T12:04:00Z",
    });
    persistResolution(store, reader);
    const reopened = new ShoreStore(store.root);
    const records = reopened.list("shore/resolution@1");
    expect(records).toHaveLength(2);
    expect(records.map((record) => record.resolverId).sort()).toEqual(["reader-1", "self"]);
    expect(canonicalJson(reading)).toBe(original);
    expect(self.correction?.proposition.predecessorDigest).toBe(reading.statements[0]!.proposition.digest);
    expect(self.resolvedAt).not.toBe(reading.generatedAt);
    expect(readFileSync(join(store.root, `renown/entities/${reading.statements[0]!.proposition.handle}.rn`), "utf8")).toContain("def-v2(active)");
  });

  test("a later reading reuses the corrected proposition version without rewriting the old reading", () => {
    const { store, reading, input, evidence } = fixture();
    const correctedText = "You often freeze evidence before consequential judgments, when the cost justifies it.";
    const correction = createResolution(store, {
      reading,
      statementId: "S01",
      resolverId: "self",
      resolverRole: "self",
      verdict: "partly",
      correctedText,
      editKind: "narrow",
      resolvedAt: "2026-08-18T12:05:00Z",
    });
    persistResolution(store, correction);
    const later = compileReading({
      ...input,
      candidates: [{ ...input.candidates[0]!, text: correctedText }],
      priorReadingSeal: reading.seal,
    });
    expect(reading.statements[0]!.proposition.version).toBe(1);
    expect(later.statements[0]!.proposition).toEqual(correction.correction!.proposition);
    expect(later.statements[0]!.proposition.handle).toBe(reading.statements[0]!.proposition.handle);
    expect(reviewQueue([reading, later], [correction], evidence)[0]!.reasons).toContain("proposition-meaning-changed");
  });

  test("evidence challenges are scoped to the cited spans and persist in the resolution", () => {
    const { store, reading } = fixture();
    const evidenceId = reading.statements[0]!.evidenceIds[0]!;
    const resolution = createResolution(store, {
      reading,
      statementId: "S01",
      resolverId: "self",
      resolverRole: "self",
      verdict: "unclear",
      evidenceChallenge: { evidenceId, reason: "The span describes a single expensive decision, not a stable tendency." },
      resolvedAt: "2026-08-18T13:10:00Z",
    });
    expect(resolution.evidenceChallenge).toEqual({ evidenceId, reason: "The span describes a single expensive decision, not a stable tendency." });
    expect(() => createResolution(store, {
      reading,
      statementId: "S01",
      resolverId: "self",
      resolverRole: "self",
      verdict: "unclear",
      evidenceChallenge: { evidenceId: "evidence:foreign", reason: "Not part of this statement." },
      resolvedAt: "2026-08-18T13:11:00Z",
    })).toThrow("outside statement S01");
  });

  test("split and merge fail closed instead of creating structurally invalid Renown lineage", () => {
    const { store, reading } = fixture();
    for (const editKind of ["split", "merge"] as const) {
      expect(() => createResolution(store, {
        reading,
        statementId: "S01",
        resolverId: "self",
        resolverRole: "self",
        verdict: "partly",
        correctedText: `A proposed ${editKind} that lacks structural identities.`,
        editKind,
        resolvedAt: "2026-08-18T13:20:00Z",
      })).toThrow("explicit Renown source and target handles");
    }
    expect(readFileSync(join(store.root, `renown/entities/${reading.statements[0]!.proposition.handle}.rn`), "utf8")).toContain("def-v1(active)");
  });

  test("partly and unclear never enter Brier calibration and scorer versions stay separate", () => {
    const { store, reading } = fixture();
    const verdicts = ["true", "partly", "unclear"] as const;
    const resolutions = verdicts.map((verdict, index) => createResolution(store, {
      reading,
      statementId: "S01",
      resolverId: `resolver-${index}`,
      resolverRole: "trusted-reader",
      verdict,
      resolvedAt: `2026-08-18T12:0${index + 1}:00Z`,
    }));
    const otherReading = { ...reading, scorerVersion: "different-scorer", seal: "a".repeat(64) };
    const otherResolution = { ...resolutions[0]!, readingSeal: otherReading.seal, resolutionId: `resolution:${"b".repeat(64)}` };
    const calibration = calibrate([reading, otherReading], [...resolutions, otherResolution], NOW, 5);
    expect(calibration.segments).toHaveLength(2);
    expect(calibration.segments.map((segment) => segment.samples)).toEqual([1, 1]);
    expect(calibration.segments.every((segment) => segment.bins.every((bin) => bin.suppressed))).toBe(true);
    expect(() => calibrate([reading], resolutions, NOW, 0)).toThrow("positive integer");
  });

  test("calibration segments scorer, domain, coverage, and resolver role independently", () => {
    const { reading } = fixture();
    const domainReading = {
      ...reading,
      seal: "b".repeat(64),
      statements: [{ ...reading.statements[0]!, domain: "craft" }],
    };
    const coverageReading = {
      ...reading,
      seal: "c".repeat(64),
      coverage: { ...reading.coverage, band: "partial" as const },
    };
    const make = (source: typeof reading, id: string, role: "self" | "trusted-reader") => ({
      schema: "shore/resolution@1" as const,
      resolutionId: `resolution:${id.repeat(64)}`,
      readingSeal: source.seal,
      statementDigest: statementDigest(source.statements[0]!),
      resolverId: `${role}-${id}`,
      resolverRole: role,
      verdict: "true" as const,
      correction: null,
      note: "",
      resolvedAt: "2026-08-18T15:00:00Z",
      evidenceChallenge: null,
    });
    const calibration = calibrate(
      [reading, domainReading, coverageReading],
      [make(reading, "1", "self"), make(reading, "2", "trusted-reader"), make(domainReading, "3", "self"), make(coverageReading, "4", "self")],
      NOW,
    );
    expect(calibration.segments).toHaveLength(4);
    expect(new Set(calibration.segments.map((segment) => segment.domain))).toEqual(new Set(["process", "craft"]));
    expect(new Set(calibration.segments.map((segment) => segment.coverageBand))).toEqual(new Set(["thin", "partial"]));
    expect(new Set(calibration.segments.map((segment) => segment.resolverRole))).toEqual(new Set(["self", "trusted-reader"]));
  });

  test("the review queue separates evidence change, possible user change, and poor historical calibration", () => {
    const { reading, evidence } = fixture();
    const opposite = reading.statements[0]!.bet >= 0.5 ? "false" as const : "true" as const;
    const resolutions = Array.from({ length: 5 }, (_, index) => ({
      schema: "shore/resolution@1" as const,
      resolutionId: `resolution:${String(index).padStart(64, "a")}`,
      readingSeal: reading.seal,
      statementDigest: statementDigest(reading.statements[0]!),
      resolverId: `self-${index}`,
      resolverRole: "self" as const,
      verdict: opposite,
      correction: null,
      note: "",
      resolvedAt: `2026-08-18T13:0${index}:00Z`,
      evidenceChallenge: null,
    }));
    const contradiction = {
      ...evidence[0]!,
      evidenceId: `evidence:${"d".repeat(64)}`,
      relation: "contradicts" as const,
      createdAt: "2026-08-18T23:00:00Z",
    };
    const reasons = reviewQueue([reading], resolutions, [...evidence, contradiction])[0]!.reasons;
    expect(reasons).toContain("shore-changed-with-evidence");
    expect(reasons).toContain("user-may-have-changed");
    expect(reasons).toContain("poor-historical-calibration");
  });
});
