/**
 * `@soverain/soverain-ir` — the Definition record, its seven nominal sorts, and
 * the eight named operations.
 *
 * Contract: specs/contracts/m1-interfaces.md §3.1 (signatures + kind/intension
 * admissibility). Normative: specs/normative/definition-protocol-1.0.md §1
 * (the record), §2 (the sorts), §3 (the ops). ADR-0005 (ir depends on kernel;
 * integer-string formats; package-local brands).
 *
 * `Rule` and `FormExpr` arrive as type-only imports, so this module carries no
 * runtime dependency on the kernel. Pure module: no IO of any kind.
 */
import type { Rule, FormExpr } from "@soverain/soverain-kernel";

// ─── The seven sorts (definition-protocol-1.0 §2) ────────────────────────────

export type DefinitionKind =
  | "desk"
  | "scope"
  | "rag-declaration"
  | "spectacle"
  | "sprint"
  | "process"
  | "setup";

const KIND_TUPLE = [
  "desk",
  "scope",
  "rag-declaration",
  "spectacle",
  "sprint",
  "process",
  "setup",
] as const satisfies readonly DefinitionKind[];

export const KIND_VALUES: readonly DefinitionKind[] = KIND_TUPLE;

// ─── Brands (renown-types-1.0 §2 pattern; package-local, never shared) ───────

declare const definitionIdBrand: unique symbol;
declare const namespaceIdBrand: unique symbol;
declare const revisionIdBrand: unique symbol;
declare const intStringBrand: unique symbol;
declare const sha256HexBrand: unique symbol;
declare const isoUtcBrand: unique symbol;

/** 1–256 characters, no whitespace and no control characters. */
export type DefinitionId = string & { readonly [definitionIdBrand]: true };
/** Same constraint as `DefinitionId`. */
export type NamespaceId = string & { readonly [namespaceIdBrand]: true };
/** `/^(0|[1-9][0-9]*)$/`, monotone per definition id. */
export type RevisionId = string & { readonly [revisionIdBrand]: true };
/** `/^(0|[1-9][0-9]*)$/` — no JSON numbers appear anywhere in the record. */
export type IntString = string & { readonly [intStringBrand]: true };
/** `/^[0-9a-f]{64}$/`. */
export type Sha256Hex = string & { readonly [sha256HexBrand]: true };
/** `YYYY-MM-DDTHH:MM:SSZ` exactly. */
export type IsoUtcTimestamp = string & { readonly [isoUtcBrand]: true };

// ─── Record components (definition-protocol-1.0 §1) ──────────────────────────

/** Closed set; extending it is a contract change (new ADR). */
export type EffectTag =
  | "fs-read"
  | "fs-write"
  | "spawn"
  | "net"
  | "clock"
  | "env";

/**
 * Composition preserves clause identity — guidance is never concatenated, and
 * authored clause order is significant (§3.3 rule 5).
 */
export interface GuidanceClause {
  readonly clauseId: string;
  readonly source: string;
  readonly priority: IntString;
  readonly text: string;
}

export interface DefinitionRef {
  readonly id: DefinitionId;
  readonly revision: RevisionId;
  readonly digest: Sha256Hex;
}

export interface RenownSourceRef {
  readonly documentId: string;
  readonly startByte: IntString;
  readonly endByte: IntString;
}

export interface Provenance {
  readonly author: string;
  readonly tool: string;
  readonly source: RenownSourceRef | null;
  readonly createdAt: IsoUtcTimestamp;
}

/** The five canonical p-* fields, as revision-bound refs (§2). */
export interface ProcessBody {
  readonly goal: DefinitionRef;
  readonly substrate: DefinitionRef;
  readonly criteria: DefinitionRef;
  readonly method: DefinitionRef;
  readonly scope: DefinitionRef;
}

export type ClosedExpr =
  | { readonly expr: "rule"; readonly rule: Rule }
  | { readonly expr: "form"; readonly form: FormExpr }
  | { readonly expr: "process"; readonly process: ProcessBody };

/**
 * Kind/intension admissibility, validated at decode (IR007): `desk`, `scope`,
 * `rag-declaration`, `spectacle`, `sprint` → `expr: "form"`; `process` →
 * `expr: "process"`; `setup` → `expr: "rule" | "form"`.
 *
 * Kernel brands are not represented in IR: `kind` is the sort marker, and
 * prohibition 2 of definition-protocol-1.0 §5 is satisfied by the envelope
 * rather than by a brand field.
 */
export interface Definition<K extends DefinitionKind = DefinitionKind> {
  readonly id: DefinitionId;
  readonly namespace: NamespaceId;
  readonly kind: K;
  readonly intension: ClosedExpr;
  readonly guidance: readonly GuidanceClause[];
  readonly revision: RevisionId;
  readonly provenance: Provenance;
  readonly schemaVersion: "soverain/definition@1";
  readonly sourceDigest: Sha256Hex;
  readonly compilerVersion: string;
  readonly importGraph: readonly DefinitionRef[];
  readonly requiredEffects: readonly EffectTag[];
}

// ─── The eight named ops (definition-protocol-1.0 §3) ────────────────────────

export type IrOpName =
  | "meet"
  | "join"
  | "difference"
  | "restrict_resources"
  | "annotates"
  | "govern"
  | "then"
  | "worklist_of";

const IR_OP_TUPLE = [
  "meet",
  "join",
  "difference",
  "restrict_resources",
  "annotates",
  "govern",
  "then",
  "worklist_of",
] as const satisfies readonly IrOpName[];

/** Names only — the semantics land with the consuming packages (M3+). */
export const IR_OP_NAMES: readonly IrOpName[] = IR_OP_TUPLE;

// ─── Vocabulary completeness (compile-time only; erases entirely) ────────────

type Assert<T extends true> = T;

type _AllKindsListed = Assert<
  [Exclude<DefinitionKind, (typeof KIND_TUPLE)[number]>] extends [never]
    ? true
    : false
>;

type _AllOpsListed = Assert<
  [Exclude<IrOpName, (typeof IR_OP_TUPLE)[number]>] extends [never]
    ? true
    : false
>;
