/**
 * Red-phase suite for scripts/dogfood-dashboard.ts — Track E of
 * plans/dogfooding-closure_20260828.rn (the ELI5 dashboard).
 *
 * {<The empty-inputs case is first, on purpose: it is the whole point of the
 * provenance-honesty contract — a page with ZERO report files must still
 * render five valid, honestly-grey cards, never a crash and never a
 * fabricated number. Every later test adds exactly one fixture at a time so a
 * failure points at the one card/branch responsible. ^contract ^invariant>}
 */
import { describe, test, expect } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  BRIDGE_LINE,
  buildGovernanceCard,
  buildRagsCard,
  buildRenownCard,
  buildTideCard,
  buildWallCard,
  computeTrend,
  escapeHtml,
  findRulingNote,
  generateDashboard,
  isStale,
  isTrackPUngated,
  ragsHistoryPoints,
  readJsonFile,
  readJsonLines,
  renderDashboardHtml,
  trackPStatus,
  writeDashboard,
} from "./dogfood-dashboard.ts";
import type { CardResult } from "./dogfood-dashboard.ts";

const NOW = new Date("2026-08-28T00:00:00.000Z");
const FRESH = "2026-08-27T12:00:00.000Z"; // < 7 days before NOW
const STALE = "2026-08-01T00:00:00.000Z"; // > 7 days before NOW

function tmpDir(prefix: string): string {
  return mkdtempSync(join(tmpdir(), `dogfood-dashboard-${prefix}-`));
}

function writeJson(dir: string, name: string, value: unknown): void {
  writeFileSync(join(dir, name), JSON.stringify(value, null, 2));
}

function cardsById(cards: readonly CardResult[]): Map<string, CardResult> {
  return new Map(cards.map((c) => [c.id, c]));
}

// ─── RED FIRST: the empty-inputs case ──────────────────────────────────────

describe("empty inputs (RED-FIRST)", () => {
  test("a directory with zero report files produces five grey cards", () => {
    const dir = tmpDir("empty");
    const { cards } = generateDashboard(dir, NOW);
    expect(cards).toHaveLength(5);
    for (const card of cards) {
      expect(card.color).toBe("grey");
      expect(card.sentence).toContain("haven't measured this yet");
    }
    expect(cards.map((c) => c.id)).toEqual(["rags", "tide", "renown", "wall", "governance"]);
  });

  test("a NONEXISTENT directory (not just empty) still renders five grey cards", () => {
    const dir = join(tmpDir("parent"), "does-not-exist");
    const { cards } = generateDashboard(dir, NOW);
    expect(cards.every((c) => c.color === "grey")).toBe(true);
  });

  test("the generated page is valid, self-contained HTML with five card articles", () => {
    const dir = tmpDir("empty-html");
    const { html } = generateDashboard(dir, NOW);
    expect(html.trimStart().slice(0, 15).toLowerCase()).toBe("<!doctype html>");
    expect(html).toContain("<html");
    expect(html).toContain("</html>");
    expect(html).toContain("<head>");
    expect(html).toContain("</head>");
    expect(html).toContain("<body>");
    expect(html).toContain("</body>");
    expect(html).toContain("<title>");
    expect((html.match(/<article/g) ?? []).length).toBe(5);
    expect((html.match(/<\/article>/g) ?? []).length).toBe(5);
    expect((html.match(/class="card card-grey"/g) ?? []).length).toBe(5);
    // No external JS, per spec.
    expect(html).not.toContain("<script");
    // Fonts: IBM Plex Mono via Google Fonts + a real fallback stack.
    expect(html).toContain("IBM Plex Mono");
    expect(html).toContain("fonts.googleapis.com");
    expect(html).toContain("ui-monospace");
    // The wall card's fixed line renders even with no wall.json at all.
    expect(html).toContain(BRIDGE_LINE);
  });

  test("no 'ungated numbers' marker appears anywhere when governance.json is absent", () => {
    const dir = tmpDir("empty-marker");
    const { cards } = generateDashboard(dir, NOW);
    expect(cards.every((c) => c.ungatedMarker === false)).toBe(true);
  });
});

// ─── IO helpers ─────────────────────────────────────────────────────────────

describe("readJsonFile / readJsonLines", () => {
  test("readJsonFile returns null for a missing file", () => {
    const dir = tmpDir("io");
    expect(readJsonFile(join(dir, "nope.json"))).toBeNull();
  });

  test("readJsonFile returns null (not a throw) for malformed JSON", () => {
    const dir = tmpDir("io-malformed");
    writeFileSync(join(dir, "bad.json"), "{ not json ");
    expect(readJsonFile(join(dir, "bad.json"))).toBeNull();
  });

  test("readJsonFile parses well-formed JSON", () => {
    const dir = tmpDir("io-ok");
    writeJson(dir, "ok.json", { a: 1 });
    expect(readJsonFile(join(dir, "ok.json"))).toEqual({ a: 1 });
  });

  test("readJsonLines returns [] for a missing file", () => {
    const dir = tmpDir("io-lines-missing");
    expect(readJsonLines(join(dir, "nope.jsonl"))).toEqual([]);
  });

  test("readJsonLines parses one object per line and skips a corrupt tail line", () => {
    const dir = tmpDir("io-lines");
    writeFileSync(join(dir, "h.jsonl"), '{"a":1}\n{"a":2}\nnot json\n{"a":3}\n');
    expect(readJsonLines(join(dir, "h.jsonl"))).toEqual([{ a: 1 }, { a: 2 }, { a: 3 }]);
  });

  test("readJsonLines tolerates blank lines", () => {
    const dir = tmpDir("io-lines-blank");
    writeFileSync(join(dir, "h.jsonl"), '{"a":1}\n\n\n{"a":2}\n');
    expect(readJsonLines(join(dir, "h.jsonl"))).toEqual([{ a: 1 }, { a: 2 }]);
  });
});

// ─── isStale ────────────────────────────────────────────────────────────────

describe("isStale", () => {
  test("fresh timestamps (< 7 days old) are not stale", () => {
    expect(isStale(FRESH, NOW)).toBe(false);
  });
  test("timestamps older than 7 days are stale", () => {
    expect(isStale(STALE, NOW)).toBe(true);
  });
  test("exactly 7 days old is not stale (boundary is strictly greater-than)", () => {
    const exactly7d = new Date(NOW.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();
    expect(isStale(exactly7d, NOW)).toBe(false);
  });
  test("null generatedAt is not treated as stale", () => {
    expect(isStale(null, NOW)).toBe(false);
  });
  test("an unparseable date string is not treated as stale", () => {
    expect(isStale("not-a-date", NOW)).toBe(false);
  });
});

// ─── Card 1 — rags ──────────────────────────────────────────────────────────

describe("card 1 — rags", () => {
  const fixture = {
    generatedAt: FRESH,
    schemaVersion: "dogfood/rags@1",
    queries: 11,
    structureAloneFraction: 0.636,
    demotionBar: 0.8,
    meanLatencyMs: { recall: 42, grep: 4 },
    indexBuildMs: 900,
    perQuery: [],
  };

  test("fresh + no history: green, shows the fraction, 'insufficient history'", () => {
    const card = buildRagsCard(fixture, [], NOW, false);
    expect(card.color).toBe("green");
    expect(card.headline).toBe("64%");
    expect(card.details.join(" ")).toContain("insufficient history");
    expect(card.details.join(" ")).toContain("recall 42 ms vs grep 4 ms");
  });

  test("fresh + >=2 history entries: shows an arrow and last values", () => {
    const history = [
      { generatedAt: "2026-08-20T00:00:00.000Z", structureAloneFraction: 0.5 },
      { generatedAt: "2026-08-27T00:00:00.000Z", structureAloneFraction: 0.636 },
    ];
    const card = buildRagsCard(fixture, history, NOW, false);
    expect(card.details.join(" ")).toContain("▲ rising");
    expect(card.details.join(" ")).toContain("50%");
    expect(card.details.join(" ")).toContain("64%");
  });

  test("a falling trend renders a down arrow", () => {
    const history = [
      { generatedAt: "2026-08-20T00:00:00.000Z", structureAloneFraction: 0.7 },
      { generatedAt: "2026-08-27T00:00:00.000Z", structureAloneFraction: 0.4 },
    ];
    const card = buildRagsCard(fixture, history, NOW, false);
    expect(card.details.join(" ")).toContain("▼ falling");
  });

  test("history entries missing structureAloneFraction are skipped, not counted", () => {
    const history = [{ generatedAt: "x" }, { generatedAt: "y", structureAloneFraction: 0.5 }];
    // Only one valid point remains -> still insufficient.
    const card = buildRagsCard(fixture, history, NOW, false);
    expect(card.details.join(" ")).toContain("insufficient history");
  });

  test("stale rags.json renders amber and says so", () => {
    const staleFixture = { ...fixture, generatedAt: STALE };
    const card = buildRagsCard(staleFixture, [], NOW, false);
    expect(card.color).toBe("amber");
    expect(card.colorReason).toContain("more than 7 days old");
  });

  test("missing rags.json renders grey regardless of history", () => {
    const card = buildRagsCard(null, [{ generatedAt: "x", structureAloneFraction: 0.9 }], NOW, false);
    expect(card.color).toBe("grey");
  });

  test("ungated=true propagates the marker onto the rags card", () => {
    const card = buildRagsCard(fixture, [], NOW, true);
    expect(card.ungatedMarker).toBe(true);
  });

  test("computeTrend: exactly the boundary of 2 entries is sufficient", () => {
    const points = ragsHistoryPoints([
      { structureAloneFraction: 0.1 },
      { structureAloneFraction: 0.2 },
    ]);
    expect(computeTrend(points).arrow).toBe("up");
  });

  test("computeTrend: 1 entry is insufficient", () => {
    const points = ragsHistoryPoints([{ structureAloneFraction: 0.1 }]);
    expect(computeTrend(points).arrow).toBe("none");
  });

  test("computeTrend: equal consecutive values are 'flat'", () => {
    const points = ragsHistoryPoints([
      { structureAloneFraction: 0.5 },
      { structureAloneFraction: 0.5 },
    ]);
    expect(computeTrend(points).arrow).toBe("flat");
  });
});

// ─── Card 2 — tide ──────────────────────────────────────────────────────────

describe("card 2 — tide", () => {
  const fixture = {
    generatedAt: FRESH,
    schemaVersion: "dogfood/tide@1",
    engagementEventsIngested: 118,
    influenceEdges: 6,
    shadowTidesRun: 2,
    replayByteIdentical: true,
    wallPrecondition: "pending-W5W6-R1",
    notes: ["shadow mode: goodwill ranks and explains", "latest tide: t-2"],
  };

  test("fresh + replay byte-identical: green", () => {
    const card = buildTideCard(fixture, NOW, false);
    expect(card.color).toBe("green");
    expect(card.headline).toBe("118 events, 6 edges");
    expect(card.sentence).toContain("exactly the same way every time");
  });

  test("fresh but replay NOT byte-identical: amber, named on the card", () => {
    const card = buildTideCard({ ...fixture, replayByteIdentical: false }, NOW, false);
    expect(card.color).toBe("amber");
    expect(card.colorReason).toContain("did not replay byte-identically");
    expect(card.sentence).toContain("does NOT yet come out the same way twice");
  });

  test("ruling-feed status: a note mentioning 'ruling' is surfaced verbatim", () => {
    const withRuling = { ...fixture, notes: [...fixture.notes, "ruling arm: 0/11 records matched"] };
    const card = buildTideCard(withRuling, NOW, false);
    expect(card.details.join(" ")).toContain("ruling arm: 0/11 records matched");
  });

  test("ruling-feed status: absent from notes is stated honestly, not invented", () => {
    const card = buildTideCard(fixture, NOW, false);
    expect(card.details.join(" ")).toContain("not reported in tide.json notes");
  });

  test("missing tide.json renders grey", () => {
    expect(buildTideCard(null, NOW, false).color).toBe("grey");
  });

  test("stale tide.json renders amber for staleness even when replay is identical", () => {
    const card = buildTideCard({ ...fixture, generatedAt: STALE }, NOW, false);
    expect(card.color).toBe("amber");
    expect(card.colorReason).toContain("7 days old");
  });

  test("findRulingNote is case-insensitive", () => {
    expect(findRulingNote(["nothing here", "RULING feed dead"])).toBe("RULING feed dead");
    expect(findRulingNote(["nothing here"])).toBeNull();
  });
});

// ─── Card 3 — renown ────────────────────────────────────────────────────────

describe("card 3 — renown", () => {
  const fixture = {
    generatedAt: FRESH,
    schemaVersion: "dogfood/renown-adoption@1",
    docs: { rnFiles: 100, annotated: 50, thin: 10, bare: 40, inNameOnly: ["a.rn", "b.rn"] },
    code: {
      perPackage: [],
      totals: { files: 200, renownCommented: 26, commentedPlain: 120, uncommented: 54, regexFallbacks: 0 },
    },
  };

  test("fresh: percentages computed correctly and shown as the headline", () => {
    const card = buildRenownCard(fixture, NOW, false);
    expect(card.color).toBe("green");
    expect(card.headline).toBe("50% docs / 13% code");
  });

  test("in-name-only count is shown, and direction is honestly declined", () => {
    const card = buildRenownCard(fixture, NOW, false);
    expect(card.details.join(" ")).toContain("renown-in-name-only: 2 file(s)");
    expect(card.details.join(" ")).toContain("direction not tracked yet");
  });

  test("zero tracked files never divides by zero", () => {
    const zero = {
      generatedAt: FRESH,
      docs: { rnFiles: 0, annotated: 0, thin: 0, bare: 0, inNameOnly: [] },
      code: { perPackage: [], totals: { files: 0, renownCommented: 0, commentedPlain: 0, uncommented: 0, regexFallbacks: 0 } },
    };
    const card = buildRenownCard(zero, NOW, false);
    expect(card.headline).toBe("n/a docs / n/a code");
  });

  test("missing renown-adoption.json renders grey", () => {
    expect(buildRenownCard(null, NOW, false).color).toBe("grey");
  });

  test("stale renown-adoption.json renders amber", () => {
    expect(buildRenownCard({ ...fixture, generatedAt: STALE }, NOW, false).color).toBe("amber");
  });
});

// ─── Card 4 — wall ──────────────────────────────────────────────────────────

describe("card 4 — wall", () => {
  const fixture = {
    generatedAt: FRESH,
    schemaVersion: "dogfood/wall@1",
    wavesGreen: ["W5-advisory", "W6-advisory-legs"],
    nativeToolsDetected: false,
    battery: { perChannel: [] },
    parity: { leg1DigestParity: null, leg2OutcomeParity: null, rowsCompared: 0 },
    skips: [],
    remaining: ["native arms execute only on a Linux Landlock box", "R1 exact-byte ceremony — Sarthak's sitting"],
  };

  test("the fixed bridge line always renders on the wall card", () => {
    const card = buildWallCard(fixture, NOW, false);
    expect(card.details).toContain(BRIDGE_LINE);
    expect(card.sentence).toContain(BRIDGE_LINE);
  });

  test("advisory-only (no native waves): amber, not green", () => {
    const card = buildWallCard(fixture, NOW, false);
    expect(card.color).toBe("amber");
    expect(card.headline).toBe("2/4 wave checks green");
  });

  test("both native waves green: the card is green", () => {
    const bothNative = { ...fixture, wavesGreen: ["W5-advisory", "W6-advisory-legs", "W5-native", "W6-native"], nativeToolsDetected: true };
    const card = buildWallCard(bothNative, NOW, false);
    expect(card.color).toBe("green");
    expect(card.headline).toBe("4/4 wave checks green");
  });

  test("one native wave without the other stays amber", () => {
    const partial = { ...fixture, wavesGreen: ["W5-advisory", "W5-native"], nativeToolsDetected: true };
    expect(buildWallCard(partial, NOW, false).color).toBe("amber");
  });

  test("'what remains' surfaces the first item and a remaining count", () => {
    const card = buildWallCard(fixture, NOW, false);
    expect(card.details.join(" ")).toContain("native arms execute only on a Linux Landlock box");
    expect(card.details.join(" ")).toContain("(+1 more)");
  });

  test("missing wall.json renders grey but STILL carries the bridge line", () => {
    const card = buildWallCard(null, NOW, false);
    expect(card.color).toBe("grey");
    expect(card.details).toContain(BRIDGE_LINE);
  });

  test("stale wall.json renders amber", () => {
    expect(buildWallCard({ ...fixture, generatedAt: STALE }, NOW, false).color).toBe("amber");
  });
});

// ─── Card 5 — governance ────────────────────────────────────────────────────

describe("card 5 — governance", () => {
  test("ungated: amber, and trackPStatus/isTrackPUngated agree", () => {
    const report = {
      generatedAt: FRESH,
      schemaVersion: "dogfood/governance@1",
      trackP: { status: "ungated", candidateBranch: "dogfood/closure", gateVerdict: null, landedAt: null },
    };
    const card = buildGovernanceCard(report, NOW);
    expect(card.color).toBe("amber");
    expect(card.headline).toBe("UNGATED");
    expect(trackPStatus(report)).toBe("ungated");
    expect(isTrackPUngated(report)).toBe(true);
  });

  test("gated: green", () => {
    const report = {
      generatedAt: FRESH,
      trackP: { status: "gated", candidateBranch: "dogfood/closure", gateVerdict: "approved with mutations", landedAt: null },
    };
    const card = buildGovernanceCard(report, NOW);
    expect(card.color).toBe("green");
    expect(card.details.join(" ")).toContain("approved with mutations");
  });

  test("landed: green, and isTrackPUngated is false", () => {
    const report = {
      generatedAt: FRESH,
      trackP: { status: "landed", candidateBranch: "dogfood/closure", gateVerdict: "approved", landedAt: "2026-08-28T00:00:00.000Z" },
    };
    expect(buildGovernanceCard(report, NOW).color).toBe("green");
    expect(isTrackPUngated(report)).toBe(false);
  });

  test("missing governance.json renders grey and is NOT treated as ungated", () => {
    expect(buildGovernanceCard(null, NOW).color).toBe("grey");
    expect(isTrackPUngated(null)).toBe(false);
  });

  test("stale governance.json renders amber regardless of status", () => {
    const report = { generatedAt: STALE, trackP: { status: "landed" } };
    expect(buildGovernanceCard(report, NOW).color).toBe("amber");
  });

  test("the governance card itself never carries the ungated marker", () => {
    const report = { generatedAt: FRESH, trackP: { status: "ungated" } };
    expect(buildGovernanceCard(report, NOW).ungatedMarker).toBe(false);
  });
});

// ─── Cross-card: the "ungated numbers" marker ──────────────────────────────

describe("the ungated-numbers marker (cards 1-4 only)", () => {
  test("governance.json present and saying 'ungated' marks cards 1-4, not card 5", () => {
    const dir = tmpDir("ungated");
    writeJson(dir, "governance.json", {
      generatedAt: FRESH,
      trackP: { status: "ungated", candidateBranch: "dogfood/closure", gateVerdict: null, landedAt: null },
    });
    const { cards } = generateDashboard(dir, NOW);
    const byId = cardsById(cards);
    expect(byId.get("rags")!.ungatedMarker).toBe(true);
    expect(byId.get("tide")!.ungatedMarker).toBe(true);
    expect(byId.get("renown")!.ungatedMarker).toBe(true);
    expect(byId.get("wall")!.ungatedMarker).toBe(true);
    expect(byId.get("governance")!.ungatedMarker).toBe(false);
  });

  test("governance.json present but saying 'gated' marks nobody", () => {
    const dir = tmpDir("gated");
    writeJson(dir, "governance.json", { generatedAt: FRESH, trackP: { status: "gated" } });
    const { cards } = generateDashboard(dir, NOW);
    expect(cards.every((c) => c.ungatedMarker === false)).toBe(true);
  });

  test("governance.json ABSENT does not mark cards 1-4 (absence != ungated)", () => {
    const dir = tmpDir("no-governance");
    writeJson(dir, "rags.json", { generatedAt: FRESH, structureAloneFraction: 0.5, queries: 1, meanLatencyMs: { recall: 1, grep: 1 } });
    const { cards } = generateDashboard(dir, NOW);
    expect(cards.every((c) => c.ungatedMarker === false)).toBe(true);
  });

  test("the marker renders in the HTML for cards 1-4 when ungated", () => {
    const dir = tmpDir("ungated-html");
    writeJson(dir, "governance.json", { generatedAt: FRESH, trackP: { status: "ungated" } });
    const { html } = generateDashboard(dir, NOW);
    expect((html.match(/ungated numbers/g) ?? []).length).toBe(4);
  });
});

// ─── Full-fixture integration: a realistic, all-present run ────────────────

describe("all five inputs present and fresh", () => {
  test("every card is present, non-grey, and the HTML round-trips through writeDashboard", async () => {
    const dogfoodDir = tmpDir("full");
    writeJson(dogfoodDir, "rags.json", {
      generatedAt: FRESH,
      structureAloneFraction: 0.636,
      queries: 11,
      meanLatencyMs: { recall: 42, grep: 4 },
    });
    writeFileSync(
      join(dogfoodDir, "rags-history.jsonl"),
      `${JSON.stringify({ generatedAt: "2026-08-20T00:00:00.000Z", structureAloneFraction: 0.5 })}\n${JSON.stringify({ generatedAt: FRESH, structureAloneFraction: 0.636 })}\n`,
    );
    writeJson(dogfoodDir, "tide.json", {
      generatedAt: FRESH,
      engagementEventsIngested: 118,
      influenceEdges: 6,
      shadowTidesRun: 2,
      replayByteIdentical: true,
      wallPrecondition: "pending-W5W6-R1",
      notes: ["shadow mode only"],
    });
    writeJson(dogfoodDir, "renown-adoption.json", {
      generatedAt: FRESH,
      docs: { rnFiles: 334, annotated: 188, thin: 8, bare: 138, inNameOnly: Array.from({ length: 90 }, (_, i) => `f${i}.rn`) },
      code: { perPackage: [], totals: { files: 313, renownCommented: 42, commentedPlain: 189, uncommented: 82, regexFallbacks: 0 } },
    });
    writeJson(dogfoodDir, "wall.json", {
      generatedAt: FRESH,
      wavesGreen: ["W5-advisory", "W6-advisory-legs"],
      nativeToolsDetected: false,
      remaining: ["box execution pending"],
    });
    writeJson(dogfoodDir, "governance.json", {
      generatedAt: FRESH,
      trackP: { status: "gated", candidateBranch: "dogfood/closure", gateVerdict: "approved, 3 mutations killed", landedAt: null },
    });

    const outPath = join(dogfoodDir, "out", "dogfooding.html");
    const result = writeDashboard(dogfoodDir, outPath, NOW);

    expect(result.cards.map((c) => c.color)).toEqual(["green", "green", "green", "amber", "green"]);
    const written = Bun.file(outPath);
    expect(written.size).toBeGreaterThan(0);
    expect(await written.text()).toBe(result.html);
  });
});

// ─── escapeHtml ─────────────────────────────────────────────────────────────

describe("escapeHtml", () => {
  test("escapes the five HTML-significant characters", () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;");
  });

  test("a candidateBranch or note containing markup cannot break the page structure", () => {
    const dir = tmpDir("xss");
    writeJson(dir, "governance.json", {
      generatedAt: FRESH,
      trackP: { status: "gated", candidateBranch: "</article><script>evil()</script>" },
    });
    const { html } = generateDashboard(dir, NOW);
    expect(html).not.toContain("<script>evil()</script>");
    expect((html.match(/<article/g) ?? []).length).toBe(5);
  });
});

// ─── renderDashboardHtml is a pure function of its cards ───────────────────

describe("renderDashboardHtml", () => {
  test("is deterministic for the same cards and timestamp", () => {
    const dir = tmpDir("determinism");
    const { cards } = generateDashboard(dir, NOW);
    const a = renderDashboardHtml(cards, NOW);
    const b = renderDashboardHtml(cards, NOW);
    expect(a).toBe(b);
  });
});
