/**
 * WorkAtom universe, the closed Rule DSL, the common definition form, and the
 * five branded kernel forms.
 *
 * Contract: specs/contracts/m1-interfaces.md §2.1 (binding, ADR-0005).
 * Normative: specs/normative/kernel-1.0.md §1 (shared universe), §3 (FormAtom /
 * FormExpr), §5 (the five forms), frozen-header amendments 1 (glob/prefix) and
 * 2 (the five branded forms are the only sanctioned shared kernel);
 * specs/normative/CONFLICTS.md #9 (five distinct nominal sorts).
 *
 * Pure module: no IO of any kind. Brands are package-local and TS-nominal only —
 * they erase in IR (§3 of the contract).
 */

// --- §1 the shared universe -------------------------------------------------

declare const workAtomIdBrand: unique symbol;
declare const processIdBrand: unique symbol;
declare const resourceIdBrand: unique symbol;
declare const operationIdBrand: unique symbol;
declare const methodIdBrand: unique symbol;
declare const contentHashBrand: unique symbol;
declare const labelIdBrand: unique symbol;
declare const artifactIdBrand: unique symbol;
declare const snapshotIdBrand: unique symbol;

export type WorkAtomId = string & { readonly [workAtomIdBrand]: true };
export type ProcessId = string & { readonly [processIdBrand]: true };
export type ResourceId = string & { readonly [resourceIdBrand]: true };
export type OperationId = string & { readonly [operationIdBrand]: true };
export type MethodId = string & { readonly [methodIdBrand]: true };
export type ContentHash = string & { readonly [contentHashBrand]: true };
export type LabelId = string & { readonly [labelIdBrand]: true };
export type ArtifactId = string & { readonly [artifactIdBrand]: true };
export type SnapshotId = string & { readonly [snapshotIdBrand]: true };

/**
 * The smallest frozen record on which all five primitives may make a decision:
 * a capability-qualified resource plus one proposed or observed state
 * transition. The principal is deliberately absent (kernel-1.0 §1).
 */
export interface WorkAtom {
  readonly id: WorkAtomId;
  readonly process: ProcessId;
  readonly resource: ResourceId;
  readonly operation: OperationId;
  readonly method: MethodId;
  readonly before: ContentHash | null;
  readonly after: ContentHash | null;
  readonly labels: ReadonlySet<LabelId>;
  readonly evidence: ReadonlySet<ArtifactId>;
}

/** The finite universe Ωσ at snapshot σ. */
export interface WorkSnapshot {
  readonly id: SnapshotId;
  readonly atoms: readonly WorkAtom[];
}

// --- §2 the common rule language --------------------------------------------

/** WorkAtom fields carrying a single (possibly null) value. */
export type ScalarField =
  | "id"
  | "process"
  | "resource"
  | "operation"
  | "method"
  | "before"
  | "after";

/** WorkAtom fields carrying a set of values. */
export type SetField = "labels" | "evidence";

/**
 * The closed, total, decidable rule DSL (kernel-1.0 §2, extended by
 * frozen-header amendment 1 with `glob` — glob-v1 semantics — and `prefix`).
 */
export type Rule =
  | { readonly op: "always" }
  | { readonly op: "never" }
  | { readonly op: "eq"; readonly field: ScalarField; readonly value: string | null }
  | { readonly op: "in"; readonly field: ScalarField; readonly values: ReadonlySet<string | null> }
  | { readonly op: "has"; readonly field: SetField; readonly value: string }
  | { readonly op: "all"; readonly rules: readonly Rule[] }
  | { readonly op: "any"; readonly rules: readonly Rule[] }
  | { readonly op: "not"; readonly rule: Rule }
  | { readonly op: "glob"; readonly field: ScalarField; readonly pattern: string }
  | { readonly op: "prefix"; readonly field: ScalarField; readonly value: string };

// --- §3 the common definition form ------------------------------------------

declare const compoundNounBrand: unique symbol;

/** A human-meaningful, addressable name for a form. */
export type CompoundNoun = string & { readonly [compoundNounBrand]: true };

/**
 * The v0.9 atom grammar, identical to renown-core's `ragNamePattern`
 * (CONFLICTS #1): lowercase-letter segments joined by `-` or `_`, where every
 * segment after the first is either all letters or all digits. Anchored to the
 * whole string; no flags, so `.test` is stateless.
 */
export const compoundNounPattern: RegExp = /^[a-z]+(?:[-_](?:[a-z]+|[0-9]+))*$/;

/**
 * `noun` names the form, `rule` gives it a deterministic extension, `guidance`
 * explains the intended intension to a human or AI agent. Guidance is not
 * executable authority: it can never add a member to the extension.
 */
export interface FormAtom {
  readonly noun: CompoundNoun;
  readonly rule: Rule;
  readonly guidance: string; // non-empty
}

/** The structured composition tree; prompts are never concatenated. */
export type FormExpr =
  | { readonly op: "atom"; readonly value: FormAtom }
  | { readonly op: "all"; readonly forms: readonly FormExpr[] } // ≥1 operand
  | { readonly op: "any"; readonly forms: readonly FormExpr[] } // ≥1 operand
  | { readonly op: "not"; readonly form: FormExpr };

// --- §5 the five branded forms ----------------------------------------------

declare const formBrand: unique symbol;

export type KernelBrand = "paper" | "book" | "rag" | "note" | "print";

/**
 * The brands are TS-nominal only and erase in IR. They exist so that a Book and
 * a Note cannot be silently interchanged even though the kernel proves them
 * isomorphic (kernel-1.0 §4, CONFLICTS #9).
 */
export type Form<B extends KernelBrand> = FormExpr & { readonly [formBrand]: B };

/** The necessary core of Scope. */
export type Paper = Form<"paper">;
/** The necessary core of Desk. */
export type Book = Form<"book">;
/** The necessary core of a Renown rag (renown-core's `Rag` is the graph tuple). */
export type Rag = Form<"rag">;
/** The necessary core of Spectacle. */
export type Note = Form<"note">;
/** The necessary core of Sprint. */
export type Print = Form<"print">;

// --- errors ------------------------------------------------------------------

export type KrCode = "KR001" | "KR002" | "KR003" | "KR004" | "KR005" | "KR006" | "KR010";

/** Programmer misuse throws; hostile-input boundaries return outcomes (§0). */
export class KernelError extends Error {
  readonly code: KrCode;

  constructor(code: KrCode, message: string) {
    super(message);
    this.name = "KernelError";
    this.code = code;
  }
}

// --- the five constructors ---------------------------------------------------

/**
 * The single runtime shape shared by all five constructors: the brand is a
 * type-level fiction, so `paper(a)` and `note(a)` are deep-equal at runtime.
 */
function atomNode(atom: FormAtom): FormExpr {
  const noun: unknown = atom.noun;
  if (typeof noun !== "string" || !compoundNounPattern.test(noun)) {
    throw new KernelError("KR004", `invalid compound noun: ${JSON.stringify(noun)}`);
  }
  const guidance: unknown = atom.guidance;
  if (typeof guidance !== "string" || guidance.length === 0) {
    throw new KernelError("KR005", `empty guidance for noun: ${noun}`);
  }
  return Object.freeze({ op: "atom", value: atom } as const);
}

export function paper(atom: FormAtom): Paper {
  return atomNode(atom) as Paper;
}

export function book(atom: FormAtom): Book {
  return atomNode(atom) as Book;
}

export function rag(atom: FormAtom): Rag {
  return atomNode(atom) as Rag;
}

export function note(atom: FormAtom): Note {
  return atomNode(atom) as Note;
}

export function print(atom: FormAtom): Print {
  return atomNode(atom) as Print;
}
