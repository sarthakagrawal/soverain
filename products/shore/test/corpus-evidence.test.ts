import { describe, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { libraryState, openLibrary, systemGitRunner } from "@soverain/writ-core";
import { createCorpusGrant, materializePacket, verifyPacket } from "../src/corpus.js";
import { coverageFor, extractEvidence, persistEvidence, resolveEvidenceExcerpt, searchEvidence } from "../src/evidence.js";
import { ShoreStore } from "../src/store.js";
import { NOW, createCorpus, temporary } from "./helpers.js";

describe("the Shoreline and Soundings", () => {
  test("an unselected desk canary never enters the model packet or evidence", () => {
    const root = createCorpus({
      "selected/notes.md": "2026-08-18 I return to explicit tradeoffs before committing to consequential work.",
      "private/canary.md": "UNSELECTED-CANARY-7d7136b6 must never leave this desk.",
    }, [
      { name: "selected", pattern: "selected/**" },
      { name: "private", pattern: "private/**" },
    ]);
    const grant = createCorpusGrant({ name: "selected only", desks: [{ root, desk: "selected" }], now: NOW });
    const sourceLibrary = openLibrary(root, systemGitRunner);
    if (!sourceLibrary.ok) throw new Error("test source did not open");
    const before = libraryState(sourceLibrary.library);
    const materialized = materializePacket(grant);
    try {
      const packetBytes = readFileSync(materialized.path, "utf8");
      const evidence = extractEvidence(materialized.packet, { now: NOW, minimumCharacters: 8, domain: "process" });
      expect(packetBytes).not.toContain("UNSELECTED-CANARY-7d7136b6");
      expect(JSON.stringify(evidence)).not.toContain("UNSELECTED-CANARY-7d7136b6");
      expect(JSON.stringify(searchEvidence(evidence, "canary"))).not.toContain("UNSELECTED-CANARY-7d7136b6");
      expect(searchEvidence(evidence, "explicit tradeoffs")).toHaveLength(1);
      expect(materialized.packet.documents.map((document) => document.path)).toEqual(["selected/notes.md"]);
      expect(verifyPacket(materialized.path).digest).toBe(materialized.packet.digest);
      expect(coverageFor(grant, evidence).visibleDesks).toEqual(["selected"]);
      expect(coverageFor(grant, evidence).excluded).toContain("All Writ desks and writings outside this corpus grant were excluded.");
      expect(libraryState(sourceLibrary.library)).toEqual(before);
    } finally {
      materialized.dispose();
    }
  });

  test("each evidence record rejoins its exact UTF-8 byte span", () => {
    const sentence = "2026-08-18 Café notes show that evidence must survive an accented character.";
    const root = createCorpus({ "selected/unicode.md": sentence }, [{ name: "selected", pattern: "selected/**" }]);
    const grant = createCorpusGrant({ name: "unicode", desks: [{ root, desk: "selected" }], now: NOW });
    const materialized = materializePacket(grant);
    try {
      const [record] = extractEvidence(materialized.packet, { now: NOW, minimumCharacters: 8 });
      expect(record).toBeDefined();
      expect(resolveEvidenceExcerpt(record!)).toBe(sentence);
      expect(record!.source.endByte - record!.source.startByte).toBe(Buffer.byteLength(sentence));
      expect(() => resolveEvidenceExcerpt({ ...record!, source: { ...record!.source, quoteDigest: "0".repeat(64) } })).toThrow("no longer joins");
      expect(() => resolveEvidenceExcerpt({ ...record!, source: { ...record!.source, blobSha: "0".repeat(40) } })).toThrow();
    } finally {
      materialized.dispose();
    }
  });

  test("a dirty source library cannot alter a granted desk definition or smuggle uncommitted content", () => {
    const root = createCorpus({ "selected/read.md": "A committed sentence that is long enough for evidence extraction." }, [{ name: "selected", pattern: "selected/**" }]);
    writeFileSync(`${root}/selected/uncommitted.md`, "UNCOMMITTED-CANARY", "utf8");
    expect(() => createCorpusGrant({ name: "dirty", desks: [{ root, desk: "selected" }], now: NOW })).toThrow("must be clean");
  });

  test("re-extracting the same evidence is idempotent and preserves its first observation time", () => {
    const root = createCorpus({
      "selected/read.md": "2026-08-18 A stable source span should not multiply merely because Shore reads it twice.",
    }, [{ name: "selected", pattern: "selected/**" }]);
    const grant = createCorpusGrant({ name: "repeatable", desks: [{ root, desk: "selected" }], now: NOW });
    const store = new ShoreStore(temporary("shore-repeat-evidence-"));
    const firstPacket = materializePacket(grant);
    const secondPacket = materializePacket(grant);
    try {
      const first = extractEvidence(firstPacket.packet, { now: NOW, minimumCharacters: 8 });
      const second = extractEvidence(secondPacket.packet, { now: "2026-08-18T18:00:00Z", minimumCharacters: 8 });
      expect(persistEvidence(store, first)[0]!.createdAt).toBe(NOW);
      expect(persistEvidence(store, second)[0]!.createdAt).toBe(NOW);
      expect(store.list("shore/evidence@1")).toHaveLength(1);
    } finally {
      firstPacket.dispose();
      secondPacket.dispose();
    }
  });

  test("native containment cannot be claimed before the Linux broker exists", () => {
    const root = createCorpus({
      "selected/read.md": "A committed source span for a grant that must remain advisory.",
    }, [{ name: "selected", pattern: "selected/**" }]);
    expect(() => createCorpusGrant({
      name: "false native claim",
      desks: [{ root, desk: "selected" }],
      enforcement: "native",
      now: NOW,
    })).toThrow("M12 Linux broker");
  });
});
