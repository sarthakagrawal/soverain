import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { canonicalJson, goodwillDigest, isUtcTimestamp } from "./canonical.ts";
import type { GoodwillValueEvent } from "./contracts.ts";

function parseCsv(text: string): readonly string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let index = 0; index < text.length; index++) {
    const char = text[index]!;
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') { field += '"'; index += 1; }
      else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"') quoted = true;
    else if (char === ",") { row.push(field); field = ""; }
    else if (char === "\n") { row.push(field.replace(/\r$/, "")); rows.push(row); row = []; field = ""; }
    else field += char;
  }
  if (quoted) throw new Error("unterminated CSV quotation");
  if (field.length > 0 || row.length > 0) { row.push(field); rows.push(row); }
  return Object.freeze(rows);
}

function feedbackTime(row: Readonly<Record<string, string>>): string {
  try {
    const comments = JSON.parse(row["human_comments"] ?? "[]") as readonly { at?: string }[];
    const candidates = comments.map((comment) => comment.at).filter(isUtcTimestamp).sort();
    return candidates.at(-1) ?? row["identified_at"]!;
  } catch { return row["identified_at"]!; }
}

export function backfillTradeoffUsefulness(root: string, evaluatorPrincipal: string, startingSequence = 1): readonly GoodwillValueEvent[] {
  const rows = parseCsv(readFileSync(join(root, "genAI-tradeoffs/tradeoffs.csv"), "utf8"));
  const header = rows[0] ?? [];
  const records = rows.slice(1).map((values) => Object.fromEntries(header.map((key, index) => [key, values[index] ?? ""])));
  let sequence = startingSequence;
  const events: GoodwillValueEvent[] = [];
  for (const row of records) {
    if (row["user_found_analysis_useful"] !== "True") continue;
    const slug = row["slug"]!;
    const analysisPath = join(root, "genAI-tradeoffs/analyses", `${slug}.rn`);
    if (!existsSync(analysisPath)) continue;
    const analysisDigest = goodwillDigest(readFileSync(analysisPath, "utf8"));
    const observedAt = feedbackTime(row);
    const identity = { evaluatorPrincipal, slug, analysisDigest, observedAt };
    events.push(Object.freeze({
      schema: "goodwill-value-event@1", eventId: `tradeoff-useful:${goodwillDigest(identity)}`, evaluatorPrincipal,
      work: { workId: `genAI-tradeoffs:${slug}`, revision: 1, digest: analysisDigest }, kind: "explicit-acceptance", evidenceClass: "observed",
      value: { numerator: "1", denominator: "1" }, unit: "accepted-analysis",
      sourceReceipt: { scheme: "find-tradeoffs-feedback", digest: goodwillDigest(canonicalJson(row)) },
      visibility: { scope: `genAI-tradeoffs:${slug}`, sensitivity: "internal" as const }, emitter: "find-tradeoffs", sequence, observedAt,
      idempotencyKey: `find-tradeoffs:${slug}:useful`,
    }));
    sequence += 1;
  }
  return Object.freeze(events);
}
