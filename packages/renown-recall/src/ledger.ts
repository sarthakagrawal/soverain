/**
 * `@soverain/renown-recall` — increment 2: the optimal-set ledger.
 *
 * Contract: specs/contracts/rag-provenance-interfaces.rn §3 (ledger); the
 * committed red suite `test/provenance.test.ts` pins the design [ADR-0031].
 *
 * {<`recordAnalysis` rides an explicit seam — never ambient on every recall —
 * so existing callers of `recall` stay untouched. It appends one record to
 * `<corpusRoot>/.renown/analysis/optimal-sets.jsonl` by default, and returns
 * the record it wrote, byte-equal to the appended line. ^decision ^seam>}
 *
 * {<Per-member status is DERIVED from the meta-tree at judgement time, over
 * every occurrence that CONTRIBUTED to the hit (queryScope's own
 * contributions, not merely rags written on the hit itself — an inherited
 * writing's meta-tree lives on the sequence it was actually written on): a
 * member is provisional exactly when every contributing occurrence carries
 * `^provisional`. model/effort come from that occurrence's `^model-*`/
 * `^effort-*` meta-rags; `adopted` from the adoption log's first
 * (path, lexeme) match, else null. ^decision ^status-semantics>}
 *
 * {<The judgement is an INPUT: a call without one records `optimal: null`
 * with a caller-supplied non-empty reason and a null judge; a call with
 * neither throws and appends nothing. ^constraint ^honesty>}
 */
import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";

import {
  inspectOccurrence,
  parseSelector,
  queryScope,
  type ScopeMatch,
} from "../../renown-index/src/query.ts";
import type { IndexHandle } from "../../renown-index/src/schema.ts";
import type { RecallEnvelope, RecallHit } from "./recall.ts";
import { readAdoptionLog, type AdoptionEntry } from "./adopt.ts";

// ─── The pinned shapes (contract §3) ─────────────────────────────────────────

export interface EstablishedMember {
  readonly sequenceId: string;
  readonly provisional: false;
}

export interface ProvisionalMember {
  readonly sequenceId: string;
  readonly provisional: true;
  readonly model: string;
  readonly effort: string;
  readonly adopted: string | null;
}

export type LedgerMember = EstablishedMember | ProvisionalMember;

export type LedgerJudge =
  | { readonly kind: "human"; readonly id: string }
  | { readonly kind: "model"; readonly model: string; readonly effort: string };

export interface LedgerRecord {
  readonly query: string;
  readonly corpusDigest: string;
  readonly returned: readonly LedgerMember[];
  readonly optimal: readonly LedgerMember[] | null;
  readonly judge: LedgerJudge | null;
  readonly reason: string | null;
  readonly timestamp: string;
}

export type LedgerJudgement =
  | { readonly optimal: readonly string[]; readonly judge: LedgerJudge }
  | { readonly optimal: null; readonly reason: string };

export interface RecordAnalysisInput {
  readonly envelope: RecallEnvelope;
  readonly judgement: LedgerJudgement;
  readonly timestamp: string;
  readonly ledgerPath?: string;
}

const LEDGER_RELATIVE = ".renown/analysis/optimal-sets.jsonl";

// ─── Member derivation (the meta-tree, at judgement time) ───────────────────

interface Contributor {
  readonly ragId: string;
  readonly name: string;
  readonly path: string;
  readonly startByte: number;
}

/** Every distinct occurrence that contributed to `hit`, across every resolved rag. */
function contributorsFor(handle: IndexHandle, corpusRoot: string, hit: RecallHit): readonly Contributor[] {
  const seen = new Map<string, Contributor>();
  for (const why of hit.why) {
    const parsed = parseSelector(why.rag);
    if (!parsed.ok) continue;
    const outcome = queryScope(handle, corpusRoot, parsed.selector);
    if (!outcome.ok) continue;
    for (const match of outcome.matches as readonly ScopeMatch[]) {
      if (match.sequenceId !== hit.sequenceId) continue;
      for (const contribution of match.contributions) {
        const occurrence = contribution.occurrence;
        if (!seen.has(occurrence.ragId)) {
          seen.set(occurrence.ragId, {
            ragId: occurrence.ragId,
            name: occurrence.name,
            path: occurrence.span.path,
            startByte: occurrence.span.startByte,
          });
        }
      }
    }
  }
  return [...seen.values()].sort(
    (a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : a.startByte - b.startByte),
  );
}

/** The names written directly in one occurrence's meta-tree (no recursion). */
function metaNames(handle: IndexHandle, corpusRoot: string, ragId: string): readonly string[] {
  const outcome = inspectOccurrence(handle, corpusRoot, ragId);
  if (!outcome.ok) return [];
  const tree = outcome.matches[0];
  if (tree === undefined) return [];
  return tree.children.map((child) => child.occurrence.name);
}

const MODEL_PREFIX = "model-";
const EFFORT_PREFIX = "effort-";

function deriveMember(
  handle: IndexHandle,
  corpusRoot: string,
  hit: RecallHit,
  adoptions: readonly AdoptionEntry[],
): LedgerMember {
  const contributors = contributorsFor(handle, corpusRoot, hit);

  let model: string | undefined;
  let effort: string | undefined;
  let adoptedPath: string | undefined;
  let adoptedLexeme: string | undefined;
  let allProvisional = contributors.length > 0;

  for (const contributor of contributors) {
    const names = metaNames(handle, corpusRoot, contributor.ragId);
    if (!names.includes("provisional")) {
      allProvisional = false;
      continue;
    }
    if (model === undefined) {
      const modelName = names.find((name) => name.startsWith(MODEL_PREFIX));
      const effortName = names.find((name) => name.startsWith(EFFORT_PREFIX));
      if (modelName !== undefined) model = modelName.slice(MODEL_PREFIX.length);
      if (effortName !== undefined) effort = effortName.slice(EFFORT_PREFIX.length);
      adoptedPath = contributor.path;
      adoptedLexeme = contributor.name;
    }
  }

  if (!allProvisional || model === undefined || effort === undefined) {
    return { sequenceId: hit.sequenceId, provisional: false };
  }

  const adoption = adoptions.find((entry) => entry.path === adoptedPath && entry.lexeme === adoptedLexeme);
  return {
    sequenceId: hit.sequenceId,
    provisional: true,
    model,
    effort,
    adopted: adoption?.adopted ?? null,
  };
}

// ─── The corpus digest (recipe-free: identical iff document bytes match) ────

function lookupCorpusId(handle: IndexHandle, root: string): number {
  const row = handle.db.prepare("SELECT corpus_id FROM corpora WHERE root = ?").get(root);
  if (row === undefined) throw new Error(`corpus root is not indexed: ${root}`);
  return Number(row["corpus_id"]);
}

function corpusDigest(handle: IndexHandle, corpusId: number): string {
  const hash = createHash("sha256");
  const rows = handle.db
    .prepare("SELECT path, content_sha256 FROM documents WHERE corpus_id = ? ORDER BY path")
    .all(corpusId);
  for (const row of rows) {
    hash.update(String(row["path"]));
    hash.update("\0");
    hash.update(String(row["content_sha256"]));
    hash.update("\0");
  }
  return hash.digest("hex");
}

// ─── Judgement validation (an input, never fabricated — §3, honesty) ────────

interface ValidatedJudgement {
  readonly optimal: readonly string[] | null;
  readonly judge: LedgerJudge | null;
  readonly reason: string | null;
}

/**
 * Reads the caller's judgement defensively rather than trusting the compile-
 * time union: a caller can hand a runtime shape the type does not admit (the
 * suite deliberately does), and that must fail loudly rather than silently
 * fabricate a judgement or an empty optimal set.
 */
function validateJudgement(judgement: LedgerJudgement): ValidatedJudgement {
  const raw = judgement as { readonly optimal: readonly string[] | null; readonly judge?: unknown; readonly reason?: unknown };
  if (raw.optimal === null) {
    if (typeof raw.reason !== "string" || raw.reason.length === 0) {
      throw new Error("recordAnalysis: an unjudged run requires a non-empty `reason`");
    }
    return { optimal: null, judge: null, reason: raw.reason };
  }
  if (raw.judge === undefined || raw.judge === null || typeof raw.judge !== "object") {
    throw new Error("recordAnalysis: a judged run requires a `judge`");
  }
  return { optimal: raw.optimal, judge: raw.judge as LedgerJudge, reason: null };
}

// ─── recordAnalysis (contract §3) ────────────────────────────────────────────

export function recordAnalysis(
  handle: IndexHandle,
  corpusRoot: string,
  input: RecordAnalysisInput,
): LedgerRecord {
  const validated = validateJudgement(input.judgement);
  const root = realpathSync(corpusRoot);
  const corpusId = lookupCorpusId(handle, root);
  const adoptions = readAdoptionLog(root);

  const membersById = new Map<string, LedgerMember>();
  const returned: LedgerMember[] = [];
  for (const hit of input.envelope.hits) {
    const member = deriveMember(handle, root, hit, adoptions);
    membersById.set(hit.sequenceId, member);
    returned.push(member);
  }

  const optimal: readonly LedgerMember[] | null =
    validated.optimal === null
      ? null
      : validated.optimal.map((sequenceId) => {
          const member = membersById.get(sequenceId);
          if (member === undefined) {
            throw new Error(`recordAnalysis: optimal sequenceId ${sequenceId} is not in the returned set`);
          }
          return member;
        });

  const record: LedgerRecord = {
    query: input.envelope.query.text,
    corpusDigest: corpusDigest(handle, corpusId),
    returned,
    optimal,
    judge: validated.judge,
    reason: validated.reason,
    timestamp: input.timestamp,
  };

  const ledgerPath = input.ledgerPath ?? join(root, LEDGER_RELATIVE);
  mkdirSync(dirname(ledgerPath), { recursive: true });
  appendFileSync(ledgerPath, `${JSON.stringify(record)}\n`);

  return record;
}
