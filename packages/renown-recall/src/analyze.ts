/**
 * `@soverain/renown-recall` — increment 2: the analysis verb.
 *
 * Contract: specs/contracts/rag-provenance-interfaces.rn §4 (analyze); the
 * committed red suite `test/provenance.test.ts` pins the design [ADR-0031].
 *
 * {<`analyzeLedger` is pure counting over one file — no index, no corpus, no
 * model. Breakdowns count provisional members of JUDGED records only, since
 * an unjudged appearance evidences nothing about helpfulness. Every published
 * ratio is a goodwill exact rational, canonical and reduced. ^decision
 * ^measurable>}
 */
import { readFileSync } from "node:fs";

import { rational, type Rational } from "../../../fleet/src/goodwill/rational.ts";

// ─── The ledger's on-disk shape (as `ledger.ts` writes it) ──────────────────

interface StoredMember {
  readonly sequenceId: string;
  readonly provisional: boolean;
  readonly model?: string;
  readonly effort?: string;
  readonly adopted?: string | null;
}

interface StoredRecord {
  readonly query: string;
  readonly corpusDigest: string;
  readonly returned: readonly StoredMember[];
  readonly optimal: readonly StoredMember[] | null;
  readonly judge: unknown;
  readonly reason: string | null;
  readonly timestamp: string;
}

// ─── The pinned envelope (contract §4) ───────────────────────────────────────

export interface BreakdownRow {
  readonly returned: number;
  readonly inOptimal: number;
  readonly helpfulness: Rational;
}

export interface AnalyzeEnvelope {
  readonly ok: true;
  readonly ledger: {
    readonly path: string;
    readonly records: number;
    readonly judged: number;
    readonly unjudged: number;
  };
  readonly provisional: { readonly returned: number; readonly inOptimal: number };
  readonly precision: { readonly included: Rational; readonly excluded: Rational };
  readonly recall: { readonly included: Rational; readonly excluded: Rational };
  readonly byModel: readonly (BreakdownRow & { readonly model: string })[];
  readonly byEffort: readonly (BreakdownRow & { readonly effort: string })[];
  readonly byAge: readonly (BreakdownRow & { readonly bucket: string })[];
}

function readLedger(ledgerPath: string): readonly StoredRecord[] {
  const content = readFileSync(ledgerPath, "utf8");
  return content
    .split("\n")
    .filter((line) => line.length > 0)
    .map((line) => JSON.parse(line) as StoredRecord);
}

function establishedOnly(members: readonly StoredMember[]): readonly StoredMember[] {
  return members.filter((member) => !member.provisional);
}

function idsOf(members: readonly StoredMember[]): ReadonlySet<string> {
  return new Set(members.map((member) => member.sequenceId));
}

function intersectionCount(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  let count = 0;
  for (const id of a) if (b.has(id)) count += 1;
  return count;
}

// ─── The age buckets (law §4, fixed order, closed on the older boundary) ────

const AGE_BUCKET_ORDER = ["day", "week", "older", "unknown"] as const;
type AgeBucket = (typeof AGE_BUCKET_ORDER)[number];

function seconds(iso: string): number {
  return Math.trunc(Date.parse(iso) / 1000);
}

function ageBucket(recordTimestamp: string, adopted: string | null | undefined): AgeBucket {
  if (adopted === null || adopted === undefined) return "unknown";
  const age = seconds(recordTimestamp) - seconds(adopted);
  if (age < 86400) return "day";
  if (age < 604800) return "week";
  return "older";
}

interface Tally {
  returned: number;
  inOptimal: number;
}

function bump(map: Map<string, Tally>, key: string, inOptimal: boolean): void {
  const held = map.get(key) ?? { returned: 0, inOptimal: 0 };
  held.returned += 1;
  if (inOptimal) held.inOptimal += 1;
  map.set(key, held);
}

function rows<K extends string>(
  map: ReadonlyMap<string, Tally>,
  keyField: K,
  order: readonly string[] | null,
): readonly (BreakdownRow & Record<K, string>)[] {
  const keys = order !== null ? order.filter((key) => map.has(key)) : [...map.keys()].sort();
  return keys.map((key) => {
    const tally = map.get(key) as Tally;
    return {
      [keyField]: key,
      returned: tally.returned,
      inOptimal: tally.inOptimal,
      helpfulness: rational(tally.inOptimal, tally.returned),
    } as BreakdownRow & Record<K, string>;
  });
}

// ─── analyzeLedger (contract §4) ─────────────────────────────────────────────

export function analyzeLedger(ledgerPath: string): AnalyzeEnvelope {
  const records = readLedger(ledgerPath);
  const judgedRecords = records.filter((record) => record.optimal !== null);
  const unjudged = records.length - judgedRecords.length;

  let provisionalReturned = 0;
  for (const record of records) {
    for (const member of record.returned) if (member.provisional) provisionalReturned += 1;
  }
  let provisionalInOptimal = 0;
  for (const record of judgedRecords) {
    for (const member of record.optimal ?? []) if (member.provisional) provisionalInOptimal += 1;
  }

  let includedIntersection = 0;
  let includedReturned = 0;
  let includedOptimal = 0;
  let excludedIntersection = 0;
  let excludedReturned = 0;
  let excludedOptimal = 0;

  const byModel = new Map<string, Tally>();
  const byEffort = new Map<string, Tally>();
  const byAge = new Map<string, Tally>();

  for (const record of judgedRecords) {
    const optimalSet = record.optimal ?? [];
    const returnedIds = idsOf(record.returned);
    const optimalIds = idsOf(optimalSet);
    includedReturned += record.returned.length;
    includedOptimal += optimalSet.length;
    includedIntersection += intersectionCount(returnedIds, optimalIds);

    const returnedEstablished = establishedOnly(record.returned);
    const optimalEstablished = establishedOnly(optimalSet);
    excludedReturned += returnedEstablished.length;
    excludedOptimal += optimalEstablished.length;
    excludedIntersection += intersectionCount(idsOf(returnedEstablished), idsOf(optimalEstablished));

    for (const member of record.returned) {
      if (!member.provisional) continue;
      const inOptimal = optimalIds.has(member.sequenceId);
      bump(byModel, member.model ?? "", inOptimal);
      bump(byEffort, member.effort ?? "", inOptimal);
      bump(byAge, ageBucket(record.timestamp, member.adopted), inOptimal);
    }
  }

  return {
    ok: true,
    ledger: { path: ledgerPath, records: records.length, judged: judgedRecords.length, unjudged },
    provisional: { returned: provisionalReturned, inOptimal: provisionalInOptimal },
    precision: {
      included: rational(includedIntersection, includedReturned),
      excluded: rational(excludedIntersection, excludedReturned),
    },
    recall: {
      included: rational(includedIntersection, includedOptimal),
      excluded: rational(excludedIntersection, excludedOptimal),
    },
    byModel: rows(byModel, "model", null),
    byEffort: rows(byEffort, "effort", null),
    byAge: rows(byAge, "bucket", AGE_BUCKET_ORDER),
  };
}
