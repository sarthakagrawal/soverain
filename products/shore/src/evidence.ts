/** Deterministic exact-span evidence extraction. Interpretation is never stored as source fact. */
import { extname } from "node:path";
import { openLibrary, readBlobText, systemGitRunner } from "@soverain/writ-core";
import { canonicalJson, digestRecord, sha256, utf8Slice } from "./canonical.js";
import type { CorpusGrant, Coverage, Evidence } from "./contracts.js";
import { validateRecord } from "./contracts.js";
import type { ModelPacket, PacketDocument } from "./corpus.js";
import { ShoreStore } from "./store.js";

export interface ExtractionOptions {
  readonly domain?: string;
  readonly relation?: Evidence["relation"];
  readonly minimumCharacters?: number;
  readonly now: string;
}

function category(path: string): string {
  const extension = extname(path).toLowerCase();
  if ([".md", ".mdx", ".txt", ".rn"].includes(extension)) return "writing";
  if ([".ts", ".tsx", ".js", ".jsx", ".py", ".rs"].includes(extension)) return "code";
  if ([".json", ".jsonl", ".csv", ".tsv"].includes(extension)) return "structured-data";
  return extension === "" ? "text" : extension.slice(1);
}

function dated(text: string): string | null {
  return /\b(20\d{2}-[01]\d-[0-3]\d)\b/.exec(text)?.[1] ?? null;
}

interface SpanCandidate {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

function spans(text: string, minimumCharacters: number): readonly SpanCandidate[] {
  const candidates: SpanCandidate[] = [];
  const expression = /[^\n.!?]+(?:[.!?]+(?=\s|$)|\n|$)/gu;
  for (const match of text.matchAll(expression)) {
    const raw = match[0];
    const leading = /^\s*/u.exec(raw)?.[0].length ?? 0;
    const trailing = /\s*$/u.exec(raw)?.[0].length ?? 0;
    const content = raw.slice(leading, Math.max(leading, raw.length - trailing));
    if (content.length < minimumCharacters) continue;
    const codeUnitStart = (match.index ?? 0) + leading;
    const codeUnitEnd = codeUnitStart + content.length;
    candidates.push(Object.freeze({
      start: Buffer.byteLength(text.slice(0, codeUnitStart), "utf8"),
      end: Buffer.byteLength(text.slice(0, codeUnitEnd), "utf8"),
      text: content,
    }));
  }
  return Object.freeze(candidates);
}

function sourceIdentity(document: PacketDocument, span: SpanCandidate) {
  return {
    root: document.root,
    commit: document.commit,
    blobSha: document.blobSha,
    path: document.path,
    startByte: span.start,
    endByte: span.end,
    quoteDigest: sha256(Buffer.from(document.text, "utf8").subarray(span.start, span.end)),
    eventDate: dated(span.text),
  };
}

export function extractEvidence(packet: ModelPacket, options: ExtractionOptions): readonly Evidence[] {
  const minimum = options.minimumCharacters ?? 32;
  const records: Evidence[] = [];
  for (const document of packet.documents) {
    for (const span of spans(document.text, minimum)) {
      const source = sourceIdentity(document, span);
      const relation = options.relation ?? "supports";
      const domain = options.domain ?? "general";
      const identity = digestRecord({ grantId: packet.grantId, source, relation, domain });
      records.push(validateRecord("shore/evidence@1", {
        schema: "shore/evidence@1",
        evidenceId: `evidence:${identity}`,
        grantId: packet.grantId,
        source,
        sourceCategory: category(document.path),
        domain,
        relation,
        summary: span.text.length <= 180 ? span.text : `${span.text.slice(0, 177)}…`,
        createdAt: options.now,
      }) as Evidence);
    }
  }
  records.sort((left, right) => left.source.root.localeCompare(right.source.root) || left.source.path.localeCompare(right.source.path) || left.source.startByte - right.source.startByte);
  return Object.freeze(records);
}

export function persistEvidence(store: ShoreStore, evidence: readonly Evidence[]): readonly Evidence[] {
  const known = new Map(
    store
      .list<Evidence & Record<string, unknown>>("shore/evidence@1")
      .map((record) => [record.evidenceId, record] as const),
  );
  const pending: (Evidence & Record<string, unknown>)[] = [];
  const resolved: Evidence[] = [];
  for (const record of evidence) {
    const prior = known.get(record.evidenceId);
    if (prior !== undefined) {
      const replay = { ...record, createdAt: prior.createdAt };
      if (canonicalJson(replay) !== canonicalJson(prior)) {
        throw new Error(`evidence identity ${record.evidenceId} changed outside its observation timestamp`);
      }
      resolved.push(prior);
      continue;
    }
    const stored = record as Evidence & Record<string, unknown>;
    known.set(record.evidenceId, stored);
    pending.push(stored);
    resolved.push(record);
  }
  if (pending.length > 0) store.appendMany("shore/evidence@1", pending, "record exact-span evidence");
  return Object.freeze(resolved);
}

export function resolveEvidenceExcerpt(record: Evidence): string {
  const opened = openLibrary(record.source.root, systemGitRunner);
  if (!opened.ok) throw new Error(opened.errors.map((error) => error.message).join("; "));
  const blob = readBlobText(opened.library, record.source.blobSha);
  if (!blob.ok) throw new Error(blob.errors.map((error) => error.message).join("; "));
  const text = blob.text;
  const excerpt = utf8Slice(text, record.source.startByte, record.source.endByte);
  if (sha256(excerpt) !== record.source.quoteDigest) throw new Error(`evidence ${record.evidenceId} no longer joins to its source span`);
  return excerpt;
}

export interface EvidenceSearchHit {
  readonly evidenceId: string;
  readonly domain: string;
  readonly relation: Evidence["relation"];
  readonly sourceCategory: string;
  readonly eventDate: string | null;
  readonly excerpt: string;
}

/** Local exact-span search. The caller must supply records already restricted to one grant. */
export function searchEvidence(records: readonly Evidence[], query: string, limit = 100): readonly EvidenceSearchHit[] {
  const needle = query.trim().toLocaleLowerCase("en-US");
  if (needle.length === 0) return Object.freeze([]);
  if (!Number.isInteger(limit) || limit < 1 || limit > 1_000) throw new Error("evidence search limit must be an integer from 1 through 1000");
  const hits: EvidenceSearchHit[] = [];
  for (const record of [...records].sort((left, right) => left.evidenceId.localeCompare(right.evidenceId))) {
    const excerpt = resolveEvidenceExcerpt(record);
    const haystack = [excerpt, record.domain, record.relation, record.sourceCategory, record.source.eventDate ?? ""].join("\n").toLocaleLowerCase("en-US");
    if (!haystack.includes(needle)) continue;
    hits.push(Object.freeze({
      evidenceId: record.evidenceId,
      domain: record.domain,
      relation: record.relation,
      sourceCategory: record.sourceCategory,
      eventDate: record.source.eventDate,
      excerpt,
    }));
    if (hits.length >= limit) break;
  }
  return Object.freeze(hits);
}

export function evidenceSnapshotDigest(evidence: readonly Evidence[]): string {
  return sha256(canonicalJson(evidence.map((record) => ({ evidenceId: record.evidenceId, source: record.source, relation: record.relation }))));
}

export function coverageFor(grant: CorpusGrant, evidence: readonly Evidence[], excluded: readonly string[] = []): Coverage {
  const periods = [...new Set(evidence.map((record) => record.source.eventDate).filter((value): value is string => value !== null).map((value) => value.slice(0, 7)))].sort();
  const media = [...new Set(evidence.map((record) => record.sourceCategory))].sort();
  const domains = [...new Set(evidence.map((record) => record.domain))].sort();
  const sourceCount = new Set(evidence.map((record) => `${record.source.root}\0${record.source.blobSha}`)).size;
  const band: Coverage["band"] = sourceCount >= 8 && periods.length >= 3 ? "broad" : sourceCount >= 3 ? "partial" : "thin";
  return Object.freeze({
    visibleDesks: Object.freeze(grant.desks.map((entry) => entry.desk).sort()),
    visiblePeriods: Object.freeze(periods),
    visibleMedia: Object.freeze(media),
    visibleDomains: Object.freeze(domains),
    absent: Object.freeze([
      ...(periods.length === 0 ? ["No explicit event dates were visible."] : []),
      ...(media.length <= 1 ? ["Only one source medium was visible."] : []),
    ]),
    excluded: Object.freeze([
      "All Writ desks and writings outside this corpus grant were excluded.",
      ...excluded,
    ].filter((value, index, values) => values.indexOf(value) === index).sort()),
    band,
  }) as unknown as Coverage;
}
