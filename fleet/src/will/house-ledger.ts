/**
 * HouseLedger -- the persona sites' engagement as Will value evidence.
 *
 * Contract: ADR-0020 sec. 3 ("The will engine has one word and two
 * channels"). GitLedger is the engineering channel (the repository's own
 * engagements); this is the content channel -- prints published from
 * sarthak.one to the persona sites accrue engagement there, and this module
 * is the reader that ingests it. It is GitLedger's twin: same shape
 * (derive candidates, hand them to an idempotent batch-append, report what
 * happened), same discipline (parse-not-guess -- a malformed line is left
 * on the floor and counted, never repaired by guessing), same hazard
 * (reads only; it never writes an engagement.ndjson, only ingests one).
 *
 * {<Source: one append-only `engagement.ndjson` per site -- sarthak.one
 * plus the six persona sites under wholenest (`~/dev/foxhole/sites/*`;
 * circumpolar.is is their parent and never a housing site, so it has no
 * engagement log of its own). Seven files. Each line is one JSON object,
 * one of three shapes, keyed by the record's accession rather than any
 * site-local slug -- an accession is the one identifier that survives a
 * piece moving between its archive and its housing site:
 *   {"id": "...", "type": "view",    "accession": "TA-YY-C-NNN", "observedAt": "..."}
 *   {"id": "...", "type": "like",    "accession": "TA-YY-C-NNN", "observedAt": "..."}
 *   {"id": "...", "type": "outcome", "accession": "TA-YY-C-NNN", "observedAt": "...",
 *    "kind": <ValueKind other than "like">, "value": {"numerator": "..", "denominator": ".."}, "unit": "..."}
 * `id` is whatever stable id the emitting site already has for the event
 * (a page-view id, a like's user-token+timestamp, an order/RSVP
 * confirmation) -- HouseLedger never invents identity, it only reads the
 * one the site already assigned, the same way GitLedger's identity is
 * always something git already assigned (a commit hash, a decision date).
 * This module does not write engagement.ndjson and does not specify how a
 * site produces it; that is each site's own analytics/commerce surface,
 * separate and not yet built. ^decision ^ndjson-shape>}
 *
 * {<Three lines, three destinations, matching attention.ts's and tide.ts's
 * existing "two tables, not one" split:
 *   - `view` is anonymous. It becomes an AttentionEvent (attention.ts),
 *     never a WillValueEvent -- it cannot write a directed contact-sheet
 *     edge the way a named like can, exactly per attention.ts's own rule.
 *   - `like` is attributed but weakest-weight (ADR-0036). It becomes a
 *     WillValueEvent with `unit: "like"` and `kind: "explicit-acceptance"`
 *     -- the kind is nominal (isLike() and the shadow policy's unitScales
 *     both key off `unit === "like"`, zeroing its allocation regardless of
 *     kind), but the schema still requires a valid ValueKind, and
 *     "explicit-acceptance" is the same weakest binary-acknowledgment kind
 *     GitLedger already uses for its own simplest signal.
 *   - `outcome` is a confirmed, mintable event. Its kind, value, and unit
 *     come from the site verbatim (a sale, a subscription, an RSVP, a tool
 *     download -- ADR-0020's ValueKind additions exist for exactly this
 *     channel); `unit: "like"` is rejected here, since that unit is
 *     reserved for actual likes and nothing downstream should be able to
 *     borrow its zero-allocation treatment by declaring an outcome that way.
 * ^decision ^three-lines-three-destinations>}
 *
 * {<Both value-kind lines (like, outcome) share one WillValueEvent stream
 * per site and are ingested together via GitLedger's own
 * `ingestDerivedEvents` -- there is nothing house-specific about that
 * function, so this module does not duplicate it. Attention events need
 * their own ingestion, `ingestAttentionEvents` below, because they use a
 * different store table and append method (`appendAttention`) with the
 * same idempotency-key / gap-free-emitter-sequence discipline as
 * evidence_events, just against attention_events instead. Each site gets
 * its own emitter names (`house-ledger-value:<site>`,
 * `house-ledger-attention:<site>`) so one site's engagement volume can
 * never perturb another's sequence frontier, mirroring GitLedger's one
 * emitter per source. ^invariant ^per-site-emitters>}
 *
 * {<Hazard: this reader touches only the ledger's append paths
 * (`store.append`, `store.appendAttention`) and the filesystem read of
 * whatever `engagement.ndjson` text it is handed. It never mutates a
 * site's own engagement.ndjson (append-only logs are each site's to grow,
 * not this reader's) and never fabricates an event for a line it cannot
 * parse. ^hazard ^contract>}
 */
import { existsSync, readFileSync } from "node:fs";
import { willDigest } from "./canonical.ts";
import type { ValueKind, WillValueEvent } from "./contracts.ts";
import { validateAttentionEvent, type AttentionEvent } from "./attention.ts";
import { ingestDerivedEvents, type IngestOutcome, type SequencelessEvent } from "./git-ledger.ts";

/** git-ledger's SequencelessEvent<E> is constrained to WillEvidenceEvent (influence | value)
 * events; AttentionEvent is its own, separate shape (attention.ts), so it needs its own alias. */
type SequencelessAttentionEvent = Omit<AttentionEvent, "sequence">;
import type { WillStore } from "./store.ts";

export interface EngagementSource {
  readonly site: string;
  readonly path: string;
  readonly text: string;
}

export interface EngagementSiteConfig {
  readonly site: string;
  readonly path: string;
}

/**
 * Reads each configured site's engagement.ndjson from disk. A missing file
 * reads as an empty log (a site that has published nothing yet, or whose
 * analytics surface isn't wired up), never an error -- exactly how
 * GitLedger treats a repo with no DECISIONS.rn.
 */
export function readEngagementSources(configs: readonly EngagementSiteConfig[]): readonly EngagementSource[] {
  return Object.freeze(
    configs.map(({ site, path }) => ({ site, path, text: existsSync(path) ? readFileSync(path, "utf8") : "" })),
  );
}

const NON_LIKE_VALUE_KINDS = [
  "realized-net-revenue",
  "qualified-usage",
  "explicit-acceptance",
  "verified-reuse",
  "deployment",
  "downstream-citation",
  "subscription",
  "rsvp",
  "tool-download",
  "refund",
  "revert",
  "correction",
] as const satisfies readonly ValueKind[];

interface ParsedLine {
  readonly id: string;
  readonly type: "view" | "like" | "outcome";
  readonly accession: string;
  readonly observedAt: string;
  readonly kind?: ValueKind | undefined;
  readonly value?: { readonly numerator: string; readonly denominator: string } | undefined;
  readonly unit?: string | undefined;
}

function parseLine(raw: string): ParsedLine | undefined {
  let candidate: unknown;
  try {
    candidate = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (typeof candidate !== "object" || candidate === null) return undefined;
  const item = candidate as Record<string, unknown>;
  if (typeof item["id"] !== "string" || item["id"].trim().length === 0) return undefined;
  if (item["type"] !== "view" && item["type"] !== "like" && item["type"] !== "outcome") return undefined;
  if (typeof item["accession"] !== "string" || item["accession"].trim().length === 0) return undefined;
  if (typeof item["observedAt"] !== "string" || Number.isNaN(Date.parse(item["observedAt"]))) return undefined;
  if (item["type"] === "outcome") {
    if (!NON_LIKE_VALUE_KINDS.includes(item["kind"] as ValueKind)) return undefined;
    const value = item["value"] as Record<string, unknown> | undefined;
    if (typeof value !== "object" || value === null || typeof value["numerator"] !== "string" || typeof value["denominator"] !== "string") return undefined;
    if (typeof item["unit"] !== "string" || item["unit"].trim().length === 0 || item["unit"] === "like") return undefined;
  }
  return {
    id: item["id"],
    type: item["type"],
    accession: item["accession"],
    observedAt: item["observedAt"],
    kind: item["kind"] as ValueKind | undefined,
    value: item["value"] as ParsedLine["value"],
    unit: item["unit"] as string | undefined,
  };
}

function workRefFor(site: string, accession: string) {
  return { workId: `house:${site}:${accession}`, revision: 1, digest: willDigest({ site, accession }) };
}

/**
 * {<Idempotency is (site, id): the site's own event id is the one identity
 * house-ledger trusts, so re-ingesting an unchanged log inserts nothing and
 * a site that reuses ndjson across runs (append-only, so it should only
 * ever grow) never double-counts. ^invariant ^site-plus-id-key>}
 */
export interface HouseLedgerSiteCounts {
  readonly site: string;
  readonly views: number;
  readonly likes: number;
  readonly outcomes: number;
  readonly malformedLines: number;
}

export interface HouseLedgerReport {
  readonly sites: readonly HouseLedgerSiteCounts[];
  readonly valueOutcome: IngestOutcome;
  readonly attentionOutcome: IngestOutcome;
}

function deriveSiteEvents(source: EngagementSource, evaluatorPrincipal: string) {
  const lines = source.text.split("\n").map((line) => line.trim()).filter((line) => line.length > 0);
  const attention: SequencelessAttentionEvent[] = [];
  const value: SequencelessEvent<WillValueEvent>[] = [];
  let views = 0;
  let likes = 0;
  let outcomes = 0;
  let malformedLines = 0;

  for (const raw of lines) {
    const parsed = parseLine(raw);
    if (!parsed) {
      malformedLines += 1;
      continue;
    }
    const work = workRefFor(source.site, parsed.accession);
    if (parsed.type === "view") {
      views += 1;
      attention.push({
        schema: "will-attention-event@1",
        evaluatorPrincipal,
        work,
        observedAt: parsed.observedAt,
        emitter: `house-ledger-attention:${source.site}`,
        idempotencyKey: `house-ledger:attention:${source.site}:${parsed.id}`,
      });
    } else if (parsed.type === "like") {
      likes += 1;
      value.push({
        schema: "will-value-event@1",
        eventId: `house-like:${source.site}:${parsed.id}`,
        evaluatorPrincipal,
        work,
        kind: "explicit-acceptance",
        evidenceClass: "observed",
        value: { numerator: "1", denominator: "1" },
        unit: "like",
        sourceReceipt: { scheme: "house-ledger-engagement-line", digest: willDigest({ site: source.site, id: parsed.id }) },
        visibility: { scope: `${source.site}:${parsed.accession}`, sensitivity: "internal" },
        emitter: `house-ledger-value:${source.site}`,
        observedAt: parsed.observedAt,
        idempotencyKey: `house-ledger:like:${source.site}:${parsed.id}`,
      });
    } else {
      outcomes += 1;
      value.push({
        schema: "will-value-event@1",
        eventId: `house-outcome:${source.site}:${parsed.id}`,
        evaluatorPrincipal,
        work,
        kind: parsed.kind!,
        evidenceClass: "observed",
        value: parsed.value!,
        unit: parsed.unit!,
        sourceReceipt: { scheme: "house-ledger-engagement-line", digest: willDigest({ site: source.site, id: parsed.id }) },
        visibility: { scope: `${source.site}:${parsed.accession}`, sensitivity: "internal" },
        emitter: `house-ledger-value:${source.site}`,
        observedAt: parsed.observedAt,
        idempotencyKey: `house-ledger:outcome:${source.site}:${parsed.id}`,
      });
    }
  }

  // Stable chronological order within the site's own emitter, so the
  // gap-free sequence GitLedger's ingestDerivedEvents assigns lands in the
  // order the site actually observed the events, not file order.
  const byObservedAt = <T extends { observedAt: string; idempotencyKey: string }>(items: readonly T[]) =>
    [...items].sort((left, right) => left.observedAt.localeCompare(right.observedAt) || left.idempotencyKey.localeCompare(right.idempotencyKey));

  return {
    attention: Object.freeze(byObservedAt(attention)),
    value: Object.freeze(byObservedAt(value)),
    counts: Object.freeze({ site: source.site, views, likes, outcomes, malformedLines }),
  };
}

/**
 * {<Attention events need their own idempotent batch-append: same
 * first-writer-wins, gap-free-per-emitter discipline as GitLedger's
 * ingestDerivedEvents, but against attention_events (via
 * store.appendAttention) rather than evidence_events. Written here rather
 * than in attention.ts because it is ingestion mechanics, not pool math --
 * the same separation GitLedger keeps between contracts.ts (the event
 * shape) and its own ingestDerivedEvents (how candidates become rows).
 * ^decision ^attention-ingest-lives-here>}
 */
export function ingestAttentionEvents(
  store: WillStore,
  evaluatorPrincipal: string,
  candidates: readonly SequencelessAttentionEvent[],
): IngestOutcome {
  const existing = store.attentionEvents(evaluatorPrincipal);
  const knownKeys = new Set(existing.map((event) => event.idempotencyKey));
  const frontier = new Map<string, number>();
  for (const event of existing) frontier.set(event.emitter, Math.max(frontier.get(event.emitter) ?? 0, event.sequence));
  let inserted = 0;
  let skipped = 0;
  for (const candidate of candidates) {
    if (knownKeys.has(candidate.idempotencyKey)) {
      skipped += 1;
      continue;
    }
    const sequence = (frontier.get(candidate.emitter) ?? 0) + 1;
    frontier.set(candidate.emitter, sequence);
    store.appendAttention(validateAttentionEvent({ ...candidate, sequence }));
    knownKeys.add(candidate.idempotencyKey);
    inserted += 1;
  }
  return Object.freeze({ inserted, skipped });
}

/** The one ingestion entry point -- GitLedger's ingestGitLedger, for the content channel. */
export function ingestHouseLedger(
  sources: readonly EngagementSource[],
  store: WillStore,
  evaluatorPrincipal: string,
): HouseLedgerReport {
  const perSite = sources.map((source) => deriveSiteEvents(source, evaluatorPrincipal));
  const allValue = perSite.flatMap((site) => site.value);
  const allAttention = perSite.flatMap((site) => site.attention);
  const valueOutcome = ingestDerivedEvents(store, allValue);
  const attentionOutcome = ingestAttentionEvents(store, evaluatorPrincipal, allAttention);
  return Object.freeze({
    sites: Object.freeze(perSite.map((site) => site.counts)),
    valueOutcome,
    attentionOutcome,
  });
}
