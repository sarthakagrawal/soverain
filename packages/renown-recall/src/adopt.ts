/**
 * `@soverain/renown-recall` — increment 2: the provisional adoption writer.
 *
 * Contract: specs/contracts/rag-provenance-interfaces.rn §1 (adoption
 * writer); the committed red suite `test/provenance.test.ts` pins the design
 * [ADR-0031].
 *
 * {<Every gap proposal of a run is written onto its proposed spans, span-exact
 * and append-only: one space, then
 * `^<lexeme>(ai-authored,model-<slug>,effort-<slug>,provisional,policy-machine-adoption)`,
 * inserted immediately before the carrying sequence's closing `>}` — a plain
 * byte splice at `span.endByte - 2`, since the grammar's close delimiter is
 * always the two ASCII bytes `>}`. ^decision ^emission>}
 *
 * {<Attribution is fail-closed: the adopting process's declared identity is
 * the env triple `SOVERAIN_MODEL`, `SOVERAIN_EFFORT`, `SOVERAIN_ADOPTED_AT`,
 * read from the `env` ARGUMENT only. A caller that never resolves an identity
 * never calls the writer, so a missing declaration writes nothing. ^decision
 * ^fail-closed>}
 *
 * {<Idempotence falls out of gap detection rather than living here: once a
 * term is written, recall's own resolution ladder finds it and the term stops
 * gapping, so a second `--adopt` run over an unchanged gap set is handed an
 * empty gap list and writes nothing. ^invariant ^idempotent>}
 */
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import type { RecallGap } from "./recall.ts";

// ─── Declared identity (contract §1, fail-closed) ────────────────────────────

export interface AdoptIdentity {
  readonly model: string;
  readonly effort: string;
  readonly adoptedAt: string;
}

export type IdentityOutcome =
  | { readonly ok: true; readonly identity: AdoptIdentity }
  | { readonly ok: false; readonly missing: string };

/** §0 purity: the identity is read from the `env` argument, never `process.env`. */
export function resolveIdentity(
  env: Readonly<Record<string, string | undefined>>,
): IdentityOutcome {
  const model = env["SOVERAIN_MODEL"];
  if (model === undefined || model.length === 0) return { ok: false, missing: "SOVERAIN_MODEL" };
  const effort = env["SOVERAIN_EFFORT"];
  if (effort === undefined || effort.length === 0) return { ok: false, missing: "SOVERAIN_EFFORT" };
  const adoptedAt = env["SOVERAIN_ADOPTED_AT"];
  if (adoptedAt === undefined || adoptedAt.length === 0) {
    return { ok: false, missing: "SOVERAIN_ADOPTED_AT" };
  }
  return { ok: true, identity: { model, effort, adoptedAt } };
}

// ─── The adoption log (contract §1, durable adoption instant) ───────────────

export interface AdoptionEntry {
  readonly path: string;
  readonly lexeme: string;
  readonly model: string;
  readonly effort: string;
  readonly adopted: string;
}

const ADOPTIONS_LOG_RELATIVE = ".renown/analysis/adoptions.jsonl";

/** Reads `.renown/analysis/adoptions.jsonl`; empty when it does not exist yet. */
export function readAdoptionLog(corpusRoot: string): readonly AdoptionEntry[] {
  let content: string;
  try {
    content = readFileSync(join(corpusRoot, ADOPTIONS_LOG_RELATIVE), "utf8");
  } catch {
    return [];
  }
  return content
    .split("\n")
    .filter((line) => line.length > 0)
    .map((line) => JSON.parse(line) as AdoptionEntry);
}

// ─── The writer (contract §1) ────────────────────────────────────────────────

interface PendingInsertion {
  readonly path: string;
  readonly startByte: number;
  readonly endByte: number;
  readonly lexeme: string;
}

function byPathThenStart(a: PendingInsertion, b: PendingInsertion): number {
  return a.path < b.path ? -1 : a.path > b.path ? 1 : a.startByte - b.startByte;
}

/**
 * Writes every gap proposal onto its proposed spans and appends one adoption
 * log entry per instance, in (path, span start) order. Returns the entries
 * written — empty, with nothing touched on disk, when `gaps` proposes
 * nothing (the idempotent no-op case; see the header).
 */
export function adoptGaps(
  corpusRoot: string,
  gaps: readonly RecallGap[],
  identity: AdoptIdentity,
): readonly AdoptionEntry[] {
  const insertions: PendingInsertion[] = [];
  for (const gap of gaps) {
    for (const span of gap.spans) {
      insertions.push({ path: span.path, startByte: span.startByte, endByte: span.endByte, lexeme: gap.lexeme });
    }
  }
  if (insertions.length === 0) return [];
  insertions.sort(byPathThenStart);

  const byPath = new Map<string, PendingInsertion[]>();
  for (const insertion of insertions) {
    const held = byPath.get(insertion.path);
    if (held === undefined) byPath.set(insertion.path, [insertion]);
    else held.push(insertion);
  }

  for (const [path, list] of byPath) {
    const absolute = join(corpusRoot, path);
    let buffer = readFileSync(absolute);
    // Apply from the tail of the document backwards so an earlier insertion's
    // byte offsets stay valid while a later one (in document order) is spliced.
    const descending = [...list].sort((a, b) => b.endByte - a.endByte);
    for (const insertion of descending) {
      const annotation = Buffer.from(
        ` ^${insertion.lexeme}(ai-authored,model-${identity.model},effort-${identity.effort},provisional,policy-machine-adoption)`,
        "utf8",
      );
      const insertAt = insertion.endByte - 2; // immediately before the closing `>}`
      buffer = Buffer.concat([buffer.subarray(0, insertAt), annotation, buffer.subarray(insertAt)]);
    }
    writeFileSync(absolute, buffer);
  }

  const entries: AdoptionEntry[] = insertions.map((insertion) => ({
    path: insertion.path,
    lexeme: insertion.lexeme,
    model: identity.model,
    effort: identity.effort,
    adopted: identity.adoptedAt,
  }));

  const logPath = join(corpusRoot, ADOPTIONS_LOG_RELATIVE);
  mkdirSync(dirname(logPath), { recursive: true });
  const lines = entries.map((entry) =>
    JSON.stringify({
      path: entry.path,
      lexeme: entry.lexeme,
      model: entry.model,
      effort: entry.effort,
      adopted: entry.adopted,
    }),
  );
  appendFileSync(logPath, `${lines.join("\n")}\n`);

  return entries;
}
