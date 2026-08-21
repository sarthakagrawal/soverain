/**
 * The audit record shape, its hostile-input boundary, and the in-memory sink.
 * Persistence itself lives in harkness-run (`SqliteAuditStore`, §2.3).
 *
 * Contract: specs/contracts/m3-interfaces.rn §1.4 (binding, ADR-0006) — the
 * `AuditKind` union, the `AuditRecord` that binds the authority-model §6
 * minimum, `validateAuditRecord` as the arktype boundary, `memorySink` for
 * tests and core demos, and the append-only rule: `AuditSink` has exactly one
 * method and no update/delete surface exists anywhere in M3; §4 for the HK
 * codes.
 * Normative: authority-model-1.0 §6 (every grounding and every decision appends
 * a record binding `{policyDigest, workspaceIdentity, groundingRevision,
 * canonicalResourceDecision, enforcement, timestamp, principalContext}`; audit
 * is append-only); harkness-grounding-1.0 amendment 2 (the triple binding —
 * policy digest, workspace identity, grounding revision — travels on every
 * record in both enforcement modes, plus the `enforcement` stamp itself).
 *
 * Pure module: no IO of any kind (§0 purity). Nothing here opens a file, reads
 * a clock, or knows where records eventually land — `timestamp` arrives already
 * read from the injected `Clock`, and the sink is an injected seam.
 *
 * ArkType appears only at `validateAuditRecord`, the one hostile-input boundary
 * in this file; `memorySink` is a plain typed store over already-shaped data.
 */
import { type } from "arktype";

import type { AuditSink } from "./ground.js";
import type { EnforcementMode, HkIssue, PrincipalContext } from "./types.js";

// --- §1.4 the declared surface ----------------------------------------------

export type AuditKind = "grounding" | "grounding-denied" | "decision" | "spawn" | "spawn-denied";

/**
 * The authority-model §6 minimum binding. Every field is required: a record
 * that cannot name the policy, the workspace and the revision it was decided
 * under is not an audit record, it is a rumour — so the boundary below rejects
 * it rather than storing a partially bound row.
 */
export interface AuditRecord {
  readonly kind: AuditKind;
  /** From the injected `Clock`; this module never reads a real one. */
  readonly timestamp: string;
  readonly policyDigest: string;
  readonly workspaceIdentity: string;
  readonly groundingRevision: string;
  /**
   * `"<operation> <canonicalResource|-> <allow|deny> <reason>"`; for the
   * grounding kinds, `"ground - <ok|deny> <detail>"`.
   */
  readonly canonicalResourceDecision: string;
  readonly enforcement: EnforcementMode;
  readonly shadowed: boolean;
  readonly principalContext: PrincipalContext;
}

export type AuditOutcome =
  | { readonly ok: true; readonly record: AuditRecord }
  | { readonly ok: false; readonly errors: readonly HkIssue[] };

// --- the hostile-input boundary ---------------------------------------------

/**
 * The record schema, field for field with the §1.4 declaration. Every string
 * field is an unconstrained `string` on purpose: `ground()` stamps `""` for
 * `policyDigest` when compilation itself failed and `"-"`/`"0"` for the
 * workspace and revision it never got to authenticate, and a denial record that
 * the boundary refused would be exactly the audit gap fail-closed forbids. The
 * two closed vocabularies — `kind` and `enforcement` — are the fields where a
 * wrong value would silently mislabel authority, so those are pinned.
 */
const auditRecordSchema = type({
  kind: "'grounding' | 'grounding-denied' | 'decision' | 'spawn' | 'spawn-denied'",
  timestamp: "string",
  policyDigest: "string",
  workspaceIdentity: "string",
  groundingRevision: "string",
  canonicalResourceDecision: "string",
  enforcement: "'advisory' | 'native'",
  shadowed: "boolean",
  principalContext: {
    principal: "string",
    tool: "string",
  },
});

/**
 * HK002 is the core-class invalid-input code, and this is core's second arktype
 * boundary after `parseScopeTemplate` (§1.2) — a malformed record is the same
 * failure in kind: this is not a well-formed value. HK101 is deliberately not
 * used here; it is the run-side store's code for *storage* failures (§2.3), and
 * a record refused before any storage was touched is not one.
 */
function issue(path: readonly PropertyKey[], message: string): HkIssue {
  return Object.freeze({
    code: "HK002" as const,
    path: Object.freeze(path.map((segment) => (typeof segment === "symbol" ? segment.toString() : segment))),
    message,
  });
}

/**
 * The one place an unvalidated record enters. Returns an outcome rather than
 * throwing, because the caller is a boundary and not a programmer (§0 error
 * style): harkness-run's `SqliteAuditStore.append` is what turns a rejection
 * into a refusal to store.
 */
export function validateAuditRecord(value: unknown): AuditOutcome {
  const out = auditRecordSchema(value);
  if (out instanceof type.errors) {
    return Object.freeze({
      ok: false,
      errors: Object.freeze(out.map((error) => issue(error.path, `invalid audit record: ${error.message}`))),
    } as const);
  }
  const record: AuditRecord = out;
  return Object.freeze({ ok: true, record } as const);
}

// --- the in-memory sink ------------------------------------------------------

/**
 * The append-only sink used by tests and core demos. `append` is the only
 * mutating method — there is no update, delete, remove, clear or truncate here
 * or anywhere else in M3 (authority-model §6) — and `records` hands back a
 * frozen snapshot each read, so the only way the log grows is through `append`,
 * in call order.
 */
export function memorySink(): AuditSink & { readonly records: readonly AuditRecord[] } {
  const log: AuditRecord[] = [];
  return Object.freeze({
    get records(): readonly AuditRecord[] {
      return Object.freeze([...log]);
    },
    append(record: AuditRecord): void {
      log.push(record);
    },
  });
}
