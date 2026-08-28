#!/usr/bin/env bun
/**
 * Track E of plans/dogfooding-closure_20260828.rn — the ELI5 dashboard.
 *
 * One static, self-contained HTML page, five cards, each answering a child's
 * question with one number, one color, and one plain sentence. Generated from
 * the report JSONs under `fleet/reports/dogfood/` into `progress/dogfooding.html`.
 *
 * {<Every input is OPTIONAL and the page must render correctly with ZERO of
 * them present: a missing input renders its card GREY ("not yet measured"); a
 * present-but-unparseable file is treated identically to absent — the
 * dashboard never guesses at a broken report's meaning, it only reports what
 * it can read. A `generatedAt` older than 7 days renders AMBER ("stale"),
 * checked against the `now` passed to `generateDashboard` for testability.
 * ^contract ^honesty>}
 *
 * {<Duck-typed, not schema-gated: every reader pulls named fields with
 * `typeof` guards and never rejects a report for a `schemaVersion` mismatch.
 * Presentation should degrade gracefully on upstream drift, not hard-fail —
 * the five producers this reads (`packages/renown-recall/src/sprint.ts`,
 * `fleet/src/goodwill/cli.ts`, `scripts/renown-adoption-scan.ts`,
 * `packages/harkness-native/src/wall-report.ts`, and governance.json defined
 * below) are owned by other tracks that land after this one. ^decision ^why>}
 *
 * {<Card 1's metric (`structureAloneFraction`) carries NO invented pass/fail
 * bar: Track R2 deleted the 0.8 bar in favor of ADR-0031's ratchet ("rising,
 * not high" — ratified as a TREND, not a bar). This dashboard extends the
 * same non-invention discipline to card 3 (renown adoption), where the plan
 * likewise ratifies no target percentage. Both cards render GREEN whenever
 * their input is present and fresh; the trend/percentages carry the nuance in
 * plain text, never in an invented threshold color. Cards 2 (tide) and 4
 * (wall) DO use color to reflect health, but only off booleans/lists their
 * own pinned schemas already hand over (`replayByteIdentical`, the named wave
 * labels `W5-native`/`W6-native`) — never a number this dashboard made up.
 * ^decision ^rationale>}
 *
 * {<`fleet/reports/dogfood/governance.json` (`dogfood/governance@1`) has no
 * producer yet — Track P writes it. This file is the CANONICAL definition,
 * per the Track E brief: `{ generatedAt, schemaVersion: "dogfood/governance@1",
 * trackP: { status: "ungated" | "gated" | "landed", candidateBranch: string |
 * null, gateVerdict: string | null, landedAt: string | null } }`. Cards 1-4
 * carry a small "ungated numbers" marker exactly when this file is present,
 * parses, and states `trackP.status === "ungated"` — absence of the file does
 * NOT imply ungated; the marker is conditioned on the file SAYING so, per the
 * brief's literal wording. ^decision ^schema>}
 *
 * {<Card 3's "direction" (whether renown-in-name-only is shrinking) is not
 * computed: unlike card 1, no history file is named as an input for
 * renown-adoption, and nothing in this repo writes one yet. The card states
 * the count and says plainly that direction isn't tracked, rather than
 * fabricating a trend from a single reading. ^constraint ^honesty>}
 *
 * {<Card 2's "ruling-feed status" has no dedicated field in `dogfood/tide@1`
 * (`fleet/src/goodwill/cli.ts`) — it is free text in `notes`. This reads the
 * first note matching /ruling/i and shows it verbatim; absent, it says so
 * rather than inventing a status. ^decision ^why>}
 *
 * {<The fixed line "the bridge: not designed — the wall is proven, not in
 * force" (plan §5) is a standing fact about the PROGRAM, not a reading of
 * wall.json, so it renders unconditionally on the wall card in all three
 * color states — including grey, before any wall data exists at all.
 * ^decision ^invariant>}
 *
 * Pure core, IO shell: everything down to `readDashboardInputs` is a pure
 * function of its inputs (mirrors `scripts/renown-adoption-scan.ts` and
 * `packages/harkness-native/src/wall-report.ts`); only `readDashboardInputs`,
 * `writeDashboard`, and `main` touch the filesystem.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// ─── Card vocabulary ────────────────────────────────────────────────────────

export type CardColor = "grey" | "amber" | "green";
export type CardId = "rags" | "tide" | "renown" | "wall" | "governance";

export interface CardResult {
  readonly id: CardId;
  readonly title: string;
  readonly color: CardColor;
  /** Why this color — always stated on the card face, never only in code. */
  readonly colorReason: string;
  readonly headline: string;
  readonly sentence: string;
  readonly details: readonly string[];
  readonly ungatedMarker: boolean;
}

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
const TREND_WINDOW = 5;
export const BRIDGE_LINE = "the bridge: not designed — the wall is proven, not in force";
/** The 4 wave labels `packages/harkness-native/src/wall-report.ts` can emit. */
const WALL_KNOWN_WAVES = ["W5-advisory", "W6-advisory-legs", "W5-native", "W6-native"] as const;
const WALL_NATIVE_WAVES = ["W5-native", "W6-native"] as const;

// ─── Defensive field readers — never throw on a malformed/foreign report ───

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function str(value: unknown, key: string): string | null {
  if (!isRecord(value)) return null;
  const v = value[key];
  return typeof v === "string" ? v : null;
}
function num(value: unknown, key: string): number | null {
  if (!isRecord(value)) return null;
  const v = value[key];
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}
function bool(value: unknown, key: string): boolean | null {
  if (!isRecord(value)) return null;
  const v = value[key];
  return typeof v === "boolean" ? v : null;
}
function obj(value: unknown, key: string): Record<string, unknown> | null {
  if (!isRecord(value)) return null;
  const v = value[key];
  return isRecord(v) ? v : null;
}
function strArr(value: unknown, key: string): readonly string[] {
  if (!isRecord(value)) return [];
  const v = value[key];
  if (!Array.isArray(v)) return [];
  return v.filter((item): item is string => typeof item === "string");
}

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function pct(value: number | null): string {
  return value === null ? "n/a" : `${Math.round(value * 100)}%`;
}

/** {<Threshold stated here AND on every card face via `colorReason`/`sentence` text — never hidden in code alone. ^invariant>} */
export function isStale(generatedAt: string | null, now: Date): boolean {
  if (generatedAt === null) return false;
  const parsed = new Date(generatedAt);
  if (Number.isNaN(parsed.getTime())) return false;
  return now.getTime() - parsed.getTime() > SEVEN_DAYS_MS;
}

// ─── IO shell: reading the six optional inputs ─────────────────────────────

export function readJsonFile(path: string): unknown | null {
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null; // malformed is treated exactly like absent
  }
}

export function readJsonLines(path: string): readonly unknown[] {
  if (!existsSync(path)) return [];
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch {
    return [];
  }
  const out: unknown[] = [];
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (trimmed.length === 0) continue;
    try {
      out.push(JSON.parse(trimmed));
    } catch {
      // one corrupt tail line in an append-only log does not sink the rest
    }
  }
  return out;
}

export interface DashboardInputs {
  readonly rags: unknown | null;
  readonly ragsHistory: readonly unknown[];
  readonly tide: unknown | null;
  readonly renownAdoption: unknown | null;
  readonly wall: unknown | null;
  readonly governance: unknown | null;
}

export function readDashboardInputs(dogfoodDir: string): DashboardInputs {
  return {
    rags: readJsonFile(join(dogfoodDir, "rags.json")),
    ragsHistory: readJsonLines(join(dogfoodDir, "rags-history.jsonl")),
    tide: readJsonFile(join(dogfoodDir, "tide.json")),
    renownAdoption: readJsonFile(join(dogfoodDir, "renown-adoption.json")),
    wall: readJsonFile(join(dogfoodDir, "wall.json")),
    governance: readJsonFile(join(dogfoodDir, "governance.json")),
  };
}

// ─── Presence/staleness gate shared by every card ──────────────────────────

type Presence =
  | { readonly kind: "grey" }
  | { readonly kind: "amber"; readonly generatedAt: string }
  | { readonly kind: "fresh"; readonly generatedAt: string | null };

function presenceGate(report: unknown | null, now: Date): Presence {
  if (report === null) return { kind: "grey" };
  const generatedAt = str(report, "generatedAt");
  if (generatedAt !== null && isStale(generatedAt, now)) return { kind: "amber", generatedAt };
  return { kind: "fresh", generatedAt };
}

function greyCard(
  id: CardId,
  title: string,
  missingFile: string,
  ungated: boolean,
  extraDetails: readonly string[] = [],
): CardResult {
  return {
    id,
    title,
    color: "grey",
    colorReason: `${missingFile} has not been generated yet`,
    headline: "—",
    sentence: `We haven't measured this yet — ${missingFile} does not exist yet.`,
    details: extraDetails,
    ungatedMarker: ungated,
  };
}

// ─── Card 1 — rags ──────────────────────────────────────────────────────────

export interface HistoryPoint {
  readonly generatedAt: string | null;
  readonly fraction: number;
}

/** {<Only lines with a numeric `structureAloneFraction` count as a history
 * point; anything else (a corrupt line, a differently-shaped record) is
 * skipped rather than crashing the trend computation. ^invariant>} */
export function ragsHistoryPoints(lines: readonly unknown[]): readonly HistoryPoint[] {
  const points: HistoryPoint[] = [];
  for (const line of lines) {
    const fraction = num(line, "structureAloneFraction");
    if (fraction === null) continue;
    points.push({ generatedAt: str(line, "generatedAt"), fraction });
  }
  return points;
}

export interface TrendResult {
  readonly text: string;
  readonly arrow: "up" | "down" | "flat" | "none";
}

/** Trend for card 1: arrow + last values from history when >= 2 entries, else "insufficient history". */
export function computeTrend(points: readonly HistoryPoint[]): TrendResult {
  if (points.length < 2) return { text: "insufficient history (need ≥ 2 recorded runs)", arrow: "none" };
  const last = points.slice(-TREND_WINDOW);
  const a = last[last.length - 2]!.fraction;
  const b = last[last.length - 1]!.fraction;
  const arrow: TrendResult["arrow"] = b > a ? "up" : b < a ? "down" : "flat";
  const symbol = arrow === "up" ? "▲ rising" : arrow === "down" ? "▼ falling" : "→ flat";
  const values = last.map((p) => pct(p.fraction)).join(" → ");
  return { text: `${symbol}: ${values}`, arrow };
}

export function buildRagsCard(
  rags: unknown | null,
  historyLines: readonly unknown[],
  now: Date,
  ungated: boolean,
): CardResult {
  const title = "Can agents find things with rags?";
  const presence = presenceGate(rags, now);
  if (presence.kind === "grey") return greyCard("rags", title, "fleet/reports/dogfood/rags.json", ungated);

  const fraction = num(rags, "structureAloneFraction");
  const queries = num(rags, "queries");
  const meanLatency = obj(rags, "meanLatencyMs");
  const recallMs = num(meanLatency, "recall");
  const grepMs = num(meanLatency, "grep");
  const trend = computeTrend(ragsHistoryPoints(historyLines));

  const details = [
    `${queries ?? "n/a"} example questions tried this run`,
    `latency both ways: recall ${recallMs ?? "n/a"} ms vs grep ${grepMs ?? "n/a"} ms`,
    `trend: ${trend.text}`,
    "demotion of grep follows this trend, not a fixed bar (ADR-0031; the 0.8 bar was deleted)",
  ];
  const trendPhrase =
    trend.arrow === "none" ? "there isn't enough history yet to say if it's getting better" : `the recent trend is ${trend.arrow === "up" ? "rising" : trend.arrow === "down" ? "falling" : "flat"}`;
  const baseSentence = `Out of ${queries ?? "some"} example questions, the computer found the right answer using just its map (no full-text reading) ${pct(fraction)} of the time; ${trendPhrase}.`;

  if (presence.kind === "amber") {
    return {
      id: "rags",
      title,
      color: "amber",
      colorReason: `rags.json is more than 7 days old (generated ${presence.generatedAt})`,
      headline: pct(fraction),
      sentence: `${baseSentence} (Measured ${presence.generatedAt}, over a week ago — treat as stale news.)`,
      details,
      ungatedMarker: ungated,
    };
  }
  return {
    id: "rags",
    title,
    color: "green",
    colorReason: "rags.json is present and fresh",
    headline: pct(fraction),
    sentence: baseSentence,
    details,
    ungatedMarker: ungated,
  };
}

// ─── Card 2 — tide ──────────────────────────────────────────────────────────

export function findRulingNote(notes: readonly string[]): string | null {
  return notes.find((n) => /ruling/i.test(n)) ?? null;
}

export function buildTideCard(tide: unknown | null, now: Date, ungated: boolean): CardResult {
  const title = "Is Tide getting fed?";
  const presence = presenceGate(tide, now);
  if (presence.kind === "grey") return greyCard("tide", title, "fleet/reports/dogfood/tide.json", ungated);

  const events = num(tide, "engagementEventsIngested");
  const edges = num(tide, "influenceEdges");
  const shadowRuns = num(tide, "shadowTidesRun");
  const identical = bool(tide, "replayByteIdentical");
  const wallPrecondition = str(tide, "wallPrecondition");
  const rulingNote = findRulingNote(strArr(tide, "notes"));

  const details = [
    `${shadowRuns ?? "n/a"} shadow tide run(s) so far`,
    `replay byte-identical: ${identical === null ? "not reported" : identical ? "yes" : "no"}`,
    `ruling feed: ${rulingNote ?? "not reported in tide.json notes"}`,
    `wall precondition: ${wallPrecondition ?? "not reported"} (Tide stays shadow-only until the wall + bridge are in force)`,
  ];
  const headline = `${events ?? "n/a"} events, ${edges ?? "n/a"} edges`;
  const replaySentence =
    identical === false
      ? "Replaying a practice run does NOT yet come out the same way twice."
      : identical === true
        ? "Replaying a practice run comes out exactly the same way every time."
        : "We don't yet know if replaying a practice run is repeatable.";
  const baseSentence = `Tide is the fairness scoreboard: it has counted ${events ?? "some"} things that happened and drawn ${edges ?? "some"} lines connecting work to its effects. ${replaySentence}`;

  if (presence.kind === "amber") {
    return {
      id: "tide",
      title,
      color: "amber",
      colorReason: `tide.json is more than 7 days old (generated ${presence.generatedAt})`,
      headline,
      sentence: `${baseSentence} (Numbers are more than a week old as of ${presence.generatedAt}.)`,
      details,
      ungatedMarker: ungated,
    };
  }
  const color: CardColor = identical === false ? "amber" : "green";
  const colorReason =
    identical === false
      ? "tide.json is fresh, but the latest shadow tide did not replay byte-identically"
      : "tide.json is present and fresh";
  return { id: "tide", title, color, colorReason, headline, sentence: baseSentence, details, ungatedMarker: ungated };
}

// ─── Card 3 — renown ────────────────────────────────────────────────────────

export function buildRenownCard(report: unknown | null, now: Date, ungated: boolean): CardResult {
  const title = "Is everything written in renown?";
  const presence = presenceGate(report, now);
  if (presence.kind === "grey") {
    return greyCard("renown", title, "fleet/reports/dogfood/renown-adoption.json", ungated);
  }

  const docs = obj(report, "docs");
  const codeTotals = obj(obj(report, "code"), "totals");
  const rnFiles = num(docs, "rnFiles");
  const annotated = num(docs, "annotated");
  const thin = num(docs, "thin");
  const bare = num(docs, "bare");
  const inNameOnly = strArr(docs, "inNameOnly");
  const files = num(codeTotals, "files");
  const renownCommented = num(codeTotals, "renownCommented");
  const commentedPlain = num(codeTotals, "commentedPlain");
  const uncommented = num(codeTotals, "uncommented");

  const docPct = rnFiles !== null && rnFiles > 0 && annotated !== null ? annotated / rnFiles : null;
  const codePct = files !== null && files > 0 && renownCommented !== null ? renownCommented / files : null;

  const headline = `${pct(docPct)} docs / ${pct(codePct)} code`;
  const baseSentence = `Renown is our way of writing notes that explain "why", not just "what". Right now ${pct(docPct)} of tracked documents and ${pct(codePct)} of tracked code comments use it; ${inNameOnly.length} document(s) are named like they should have notes but don't have any yet.`;
  const details = [
    `docs: ${annotated ?? "n/a"} annotated / ${thin ?? "n/a"} thin / ${bare ?? "n/a"} bare (of ${rnFiles ?? "n/a"})`,
    `code: ${renownCommented ?? "n/a"} renown-commented / ${commentedPlain ?? "n/a"} plain comments / ${uncommented ?? "n/a"} uncommented (of ${files ?? "n/a"})`,
    `renown-in-name-only: ${inNameOnly.length} file(s) — direction not tracked yet (no history file wired for this report)`,
  ];

  if (presence.kind === "amber") {
    return {
      id: "renown",
      title,
      color: "amber",
      colorReason: `renown-adoption.json is more than 7 days old (generated ${presence.generatedAt})`,
      headline,
      sentence: `${baseSentence} (Measured ${presence.generatedAt}, over a week ago.)`,
      details,
      ungatedMarker: ungated,
    };
  }
  return {
    id: "renown",
    title,
    color: "green",
    colorReason: "renown-adoption.json is present and fresh",
    headline,
    sentence: baseSentence,
    details,
    ungatedMarker: ungated,
  };
}

// ─── Card 4 — wall ──────────────────────────────────────────────────────────

export function buildWallCard(report: unknown | null, now: Date, ungated: boolean): CardResult {
  const title = "Is the wall up?";
  const presence = presenceGate(report, now);
  if (presence.kind === "grey") {
    return greyCard("wall", title, "fleet/reports/dogfood/wall.json", ungated, [BRIDGE_LINE]);
  }

  const wavesGreen = strArr(report, "wavesGreen");
  const nativeDetected = bool(report, "nativeToolsDetected");
  const remaining = strArr(report, "remaining");
  const nativeProven = WALL_NATIVE_WAVES.every((w) => wavesGreen.includes(w));

  const headline = `${wavesGreen.length}/${WALL_KNOWN_WAVES.length} wave checks green`;
  const baseSentence = `The wall keeps one program from reading or touching another program's private files. So far ${wavesGreen.length} of ${WALL_KNOWN_WAVES.length} known checks are green${nativeDetected === false ? " (this run couldn't try the real kernel checks at all)" : ""}. ${BRIDGE_LINE}.`;
  const details = [
    `waves green: ${wavesGreen.length > 0 ? wavesGreen.join(", ") : "none yet"}`,
    `native tools detected this run: ${nativeDetected === null ? "not reported" : nativeDetected ? "yes" : "no (arms skipped honestly)"}`,
    `what remains (${remaining.length}): ${remaining.length > 0 ? remaining[0] : "nothing recorded"}${remaining.length > 1 ? ` (+${remaining.length - 1} more)` : ""}`,
    BRIDGE_LINE,
  ];

  if (presence.kind === "amber") {
    return {
      id: "wall",
      title,
      color: "amber",
      colorReason: `wall.json is more than 7 days old (generated ${presence.generatedAt})`,
      headline,
      sentence: baseSentence,
      details,
      ungatedMarker: ungated,
    };
  }
  const color: CardColor = nativeProven ? "green" : "amber";
  const colorReason = nativeProven
    ? "both native waves (W5-native, W6-native) are green"
    : "native waves are not both green yet — the wall is proven only where the box has actually run";
  return { id: "wall", title, color, colorReason, headline, sentence: baseSentence, details, ungatedMarker: ungated };
}

// ─── Card 5 — governance ────────────────────────────────────────────────────

export type TrackPStatus = "ungated" | "gated" | "landed";

export function trackPStatus(report: unknown | null): TrackPStatus | null {
  const status = str(obj(report, "trackP"), "status");
  return status === "ungated" || status === "gated" || status === "landed" ? status : null;
}

/** {<Conditioned on the file SAYING ungated — absence of governance.json must
 * never be silently read as "ungated" for cards 1-4's marker. ^invariant>} */
export function isTrackPUngated(report: unknown | null): boolean {
  return trackPStatus(report) === "ungated";
}

function governanceSentence(status: TrackPStatus | null): string {
  if (status === "ungated") return "Nobody has checked this work yet, so the safety rule keeps it off the main project.";
  if (status === "gated") return "A reviewer checked this work and approved it, but it hasn't moved into the main project yet.";
  if (status === "landed") return "A reviewer checked this work, approved it, and it is now part of the main project.";
  return "The governance status wasn't reported in a form we recognize.";
}

export function buildGovernanceCard(report: unknown | null, now: Date): CardResult {
  const title = "Is the plan governed?";
  const presence = presenceGate(report, now);
  if (presence.kind === "grey") return greyCard("governance", title, "fleet/reports/dogfood/governance.json", false);

  const status = trackPStatus(report);
  const trackP = obj(report, "trackP");
  const details = [
    `candidate branch: ${str(trackP, "candidateBranch") ?? "none recorded"}`,
    `gate verdict: ${str(trackP, "gateVerdict") ?? "not yet gated"}`,
    `landed at: ${str(trackP, "landedAt") ?? "not landed yet"}`,
  ];
  const headline = status === null ? "UNKNOWN" : status.toUpperCase();
  const sentence = governanceSentence(status);

  if (presence.kind === "amber") {
    return {
      id: "governance",
      title,
      color: "amber",
      colorReason: `governance.json is more than 7 days old (generated ${presence.generatedAt})`,
      headline,
      sentence,
      details,
      ungatedMarker: false,
    };
  }
  const color: CardColor = status === "gated" || status === "landed" ? "green" : "amber";
  const colorReason =
    status === "ungated"
      ? "Track P has not been gated yet"
      : status === "gated"
        ? "Track P passed its gate"
        : status === "landed"
          ? "Track P landed on main"
          : "governance.json did not report a recognized status";
  return { id: "governance", title, color, colorReason, headline, sentence, details, ungatedMarker: false };
}

// ─── Orchestration ──────────────────────────────────────────────────────────

export function buildCards(inputs: DashboardInputs, now: Date): readonly CardResult[] {
  const ungated = isTrackPUngated(inputs.governance);
  return [
    buildRagsCard(inputs.rags, inputs.ragsHistory, now, ungated),
    buildTideCard(inputs.tide, now, ungated),
    buildRenownCard(inputs.renownAdoption, now, ungated),
    buildWallCard(inputs.wall, now, ungated),
    buildGovernanceCard(inputs.governance, now),
  ];
}

// ─── HTML rendering ─────────────────────────────────────────────────────────

function colorLabel(color: CardColor): string {
  return color === "grey" ? "NOT YET MEASURED" : color === "amber" ? "STALE / CAUTION" : "OK";
}

function renderCard(card: CardResult): string {
  const marker = card.ungatedMarker ? `<span class="marker">⚠ ungated numbers</span>` : "";
  const detailsHtml =
    card.details.length > 0
      ? `<ul class="details">${card.details.map((d) => `<li>${escapeHtml(d)}</li>`).join("")}</ul>`
      : "";
  return `      <article class="card card-${card.color}" data-card="${card.id}">
        <div class="card-head">
          <h2>${escapeHtml(card.title)}</h2>
          ${marker}
        </div>
        <div class="badge">${colorLabel(card.color)}</div>
        <p class="headline">${escapeHtml(card.headline)}</p>
        <p class="sentence">${escapeHtml(card.sentence)}</p>
        ${detailsHtml}
        <p class="reason">${escapeHtml(card.colorReason)}</p>
      </article>`;
}

const CSS = `:root {
  --bg: #ffffff;
  --fg: #0a0a0a;
  --line: #0a0a0a;
  --muted: #444444;
  --grey-bg: #e5e5e5;
  --grey-fg: #333333;
  --amber-bg: #fff3cd;
  --amber-fg: #7a4b00;
  --green-bg: #d9f2df;
  --green-fg: #124a24;
  --marker-bg: #ffeb99;
  --marker-fg: #4a3900;
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #0a0a0a;
    --fg: #eaeaea;
    --line: #eaeaea;
    --muted: #b0b0b0;
    --grey-bg: #2a2a2a;
    --grey-fg: #cfcfcf;
    --amber-bg: #4a3a00;
    --amber-fg: #ffd875;
    --green-bg: #0f3d20;
    --green-fg: #a9f2c1;
    --marker-bg: #4a3900;
    --marker-fg: #ffe28a;
  }
}
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
body {
  background: var(--bg);
  color: var(--fg);
  font-family: "IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace;
  line-height: 1.5;
  padding: 2rem 1.25rem 4rem;
}
main { max-width: 960px; margin: 0 auto; }
h1 { font-size: 1.5rem; text-transform: uppercase; letter-spacing: 0.04em; border-bottom: 3px solid var(--line); padding-bottom: 0.5rem; margin-bottom: 0.25rem; }
.meta { color: var(--muted); font-size: 0.8rem; margin-top: 0; margin-bottom: 2rem; }
.meta a { color: var(--fg); }
.cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 1.25rem; padding: 0; margin: 0; list-style: none; }
.card { border: 3px solid var(--line); padding: 1rem 1.1rem; background: var(--bg); }
.card-head { display: flex; justify-content: space-between; align-items: baseline; gap: 0.5rem; flex-wrap: wrap; }
.card h2 { font-size: 1rem; margin: 0 0 0.5rem; text-transform: uppercase; letter-spacing: 0.02em; }
.marker { font-size: 0.7rem; background: var(--marker-bg); color: var(--marker-fg); border: 1px solid var(--line); padding: 0.1rem 0.35rem; white-space: nowrap; }
.badge { display: inline-block; font-size: 0.7rem; font-weight: 700; letter-spacing: 0.08em; border: 1px solid var(--line); padding: 0.15rem 0.5rem; margin-bottom: 0.6rem; }
.card-grey .badge { background: var(--grey-bg); color: var(--grey-fg); }
.card-amber .badge { background: var(--amber-bg); color: var(--amber-fg); }
.card-green .badge { background: var(--green-bg); color: var(--green-fg); }
.headline { font-size: 1.6rem; font-weight: 700; margin: 0 0 0.5rem; }
.sentence { margin: 0 0 0.75rem; }
.details { margin: 0 0 0.5rem; padding-left: 1.1rem; font-size: 0.85rem; color: var(--muted); }
.details li { margin-bottom: 0.2rem; }
.reason { color: var(--muted); font-size: 0.75rem; margin: 0; border-top: 1px solid var(--line); padding-top: 0.4rem; }
footer { margin-top: 2rem; border-top: 3px solid var(--line); padding-top: 0.75rem; font-size: 0.8rem; color: var(--muted); }`;

export function renderDashboardHtml(cards: readonly CardResult[], generatedAt: Date): string {
  const iso = generatedAt.toISOString();
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Dogfooding — plain-English status</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500;700&display=swap" rel="stylesheet" />
  <style>
${CSS}
  </style>
</head>
<body>
  <main>
    <h1>Dogfooding — plain-English status</h1>
    <p class="meta">generated ${iso} by scripts/dogfood-dashboard.ts &middot; record of the program's work stays at <a href="board.html">board.html</a></p>
    <section class="cards">
${cards.map(renderCard).join("\n")}
    </section>
    <footer>
      <p>Grey = not yet measured. Amber = stale (&gt;7 days old) or a named caution. Green = present, fresh, and healthy by its own schema's terms — never an invented bar.</p>
    </footer>
  </main>
</body>
</html>
`;
}

// ─── Top-level generate/write ───────────────────────────────────────────────

export interface GenerateResult {
  readonly cards: readonly CardResult[];
  readonly html: string;
}

export function generateDashboard(dogfoodDir: string, now: Date = new Date()): GenerateResult {
  const inputs = readDashboardInputs(dogfoodDir);
  const cards = buildCards(inputs, now);
  const html = renderDashboardHtml(cards, now);
  return { cards, html };
}

export function writeDashboard(
  dogfoodDir: string,
  outPath: string,
  now: Date = new Date(),
): GenerateResult & { readonly path: string } {
  const result = generateDashboard(dogfoodDir, now);
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, result.html, "utf8");
  return { ...result, path: outPath };
}

if (import.meta.main) {
  const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
  const dogfoodDir = join(repoRoot, "fleet", "reports", "dogfood");
  const outPath = join(repoRoot, "progress", "dogfooding.html");
  const { path } = writeDashboard(dogfoodDir, outPath);
  // eslint-disable-next-line no-console
  console.log(`wrote ${path}`);
}
