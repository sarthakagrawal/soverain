/**
 * `@soverain/renown-calibrate` — `renown pool` (r2-interfaces §3.2).
 *
 * Only registry-declared `poolPolicies` execute (RC003 otherwise, including a
 * legally-declared `reduction: "none"` policy — declaring it is legal,
 * running it is the refusal). Scope: per declared proposition handle, over
 * the same co-written level-0 join as §3.1.1 (calibrate.ts) restricted to the
 * policy's dimension — scalar occurrences pool, interval/set occurrences are
 * itemized as unpoolable and never averaged. `max` reduces by renown-core's
 * sign-correct `compareDecimal` (never lexicographic); `sum` reduces by exact
 * scaled-`BigInt` addition rendered through renown-core's `canonicalDecimal`
 * (no floats anywhere in a pooled value — §7.6/§7 pin 6). The pooled value
 * always ships alongside the full multiset with
 * provenance and the policy's named independence label; there is no
 * cross-proposition aggregation (extensions §3.4). `run` matches the r1
 * §2.1.2 in-package seam shape `run(argv, env): Promise<number>`.
 *
 * The package's single error class/vocabulary (`RenownCalibrateError`,
 * `RcCode`, `RcIssue`) and the `renown-dataset/1` row shape live in
 * calibrate.ts (m1 §0: one error class per package) — imported, not
 * redeclared.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";

import { canonicalDecimal, compareDecimal, type CanonicalDecimal } from "@soverain/renown-core";
import { loadRegistryEnvironment, type RegistryEnvironment, type RxIssue } from "@soverain/renown-index";

import type { DatasetRows, RcIssue } from "./calibrate.js";

const SCHEMA = "renown-pool/1";

// ─── Dataset rows → the fields pool.ts needs (renown-dataset/1 JSONL form) ──

interface OccRow {
  readonly occId: string;
  readonly docId: string;
  readonly seqId: string | null;
  readonly name: string;
  readonly depth: number;
  readonly modifierKind: string | null;
  readonly lo: string | null;
  readonly dimension: string | null;
  readonly sourceLo: number;
}

function asNullableString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function toOccRow(row: Record<string, unknown>): OccRow {
  return {
    occId: row.occ_id as string,
    docId: row.doc_id as string,
    seqId: asNullableString(row.seq_id),
    name: row.name as string,
    depth: row.depth as number,
    modifierKind: asNullableString(row.modifier_kind),
    lo: asNullableString(row.lo),
    dimension: asNullableString(row.dimension),
    sourceLo: row.source_lo as number,
  };
}

// ─── Exact decimal arithmetic (no floats — §3.2 pin 3, §7 pin 6) ────────────

/** A canonical decimal string scaled to an exact integer at a given fractional exponent. */
function scaleDecimal(value: string): { readonly units: bigint; readonly exponent: number } {
  const negative = value.startsWith("-");
  const unsigned = negative ? value.slice(1) : value;
  const [integer = "0", fraction = ""] = unsigned.split(".");
  return { units: BigInt(`${integer}${fraction}`) * (negative ? -1n : 1n), exponent: fraction.length };
}

/**
 * Exact fixed-point addition: both operands are scaled to integers at their
 * shared fractional exponent, added as signed `BigInt` (exact integer
 * arithmetic — never a float), then rendered through renown-core's
 * `canonicalDecimal` so the sign and the "-0 renders as 0" law (D5) come from
 * the same source of truth as `compareDecimal`. `0.1 + 0.2` is `"0.3"`
 * exactly, `-0.5 + 0.2` is `"-0.3"`, `0.5 + -0.5` is `"0"` — never `"-0"`.
 */
function addDecimalStrings(a: string, b: string): string {
  const left = scaleDecimal(a);
  const right = scaleDecimal(b);
  const exponent = Math.max(left.exponent, right.exponent);
  const total = left.units * 10n ** BigInt(exponent - left.exponent) + right.units * 10n ** BigInt(exponent - right.exponent);
  const negative = total < 0n;
  const digits = (negative ? -total : total).toString().padStart(exponent + 1, "0");
  const integerPart = digits.slice(0, digits.length - exponent);
  const fractionPart = exponent === 0 ? "" : digits.slice(digits.length - exponent);
  const raw = `${negative ? "-" : ""}${integerPart}${fractionPart.length > 0 ? `.${fractionPart}` : ""}`;
  const canonical = canonicalDecimal(raw);
  if (canonical === null) throw new Error(`addDecimalStrings produced a non-canonical decimal: ${raw}`);
  return canonical;
}

// ─── §5 RC003 refusal + the pure pool surface (§3.2) ─────────────────────────

export interface PoolOptions {
  readonly policy: string;
}

export interface PoolValue {
  readonly value: string;
  readonly occurrence: string;
  readonly document: string;
}

export interface PoolUnpoolable {
  readonly occurrence: string;
  readonly document: string;
}

export interface PoolHandleBlock {
  readonly handle: string;
  readonly pooled: string | null;
  readonly values: readonly PoolValue[];
  readonly unpoolable: readonly PoolUnpoolable[];
}

export interface PoolResult {
  readonly policy: string;
  readonly dimension: string;
  readonly reduction: "max" | "sum";
  readonly independence: string;
  readonly handles: readonly PoolHandleBlock[];
}

export type PoolOutcome = { readonly ok: true; readonly result: PoolResult } | { readonly ok: false; readonly errors: readonly RcIssue[] };

function byDocThenSourceLo(a: OccRow, b: OccRow): number {
  return a.docId === b.docId ? a.sourceLo - b.sourceLo : a.docId < b.docId ? -1 : 1;
}

/**
 * Pure join + reduction surface (§3.2). RC003 is enforced here, at the same
 * layer as the reduction itself, matching calibrate.ts's "refusals enforced
 * at this layer too" mandate (extensions §3.4).
 */
export function pool(rows: DatasetRows, environment: RegistryEnvironment, options: PoolOptions): PoolOutcome {
  const policy = environment.poolPolicies.get(options.policy);
  if (policy === undefined) {
    return { ok: false, errors: [{ code: "RC003", message: `--policy '${options.policy}' is not a declared pool policy` }] };
  }
  if (policy.reduction === "none") {
    return {
      ok: false,
      errors: [{ code: "RC003", message: `--policy '${options.policy}' declares reduction 'none' — refusing to run` }],
    };
  }
  const reduction = policy.reduction;

  const occRows = rows.occurrences.map(toOccRow);
  const bySeqLevel0 = new Map<string, OccRow[]>();
  const byNameLevel0 = new Map<string, OccRow[]>();
  for (const row of occRows) {
    if (row.depth === 0 && row.seqId !== null) {
      const seqList = bySeqLevel0.get(row.seqId);
      if (seqList) seqList.push(row);
      else bySeqLevel0.set(row.seqId, [row]);
      const nameList = byNameLevel0.get(row.name);
      if (nameList) nameList.push(row);
      else byNameLevel0.set(row.name, [row]);
    }
  }

  const handles: PoolHandleBlock[] = [];
  for (const handle of [...environment.propositions.keys()].sort()) {
    const handleOccs = byNameLevel0.get(handle) ?? [];
    const seqIds = new Set(handleOccs.map((o) => o.seqId!));

    const valueOccs: OccRow[] = [];
    const unpoolableOccs: OccRow[] = [];
    for (const seqId of seqIds) {
      for (const occ of bySeqLevel0.get(seqId) ?? []) {
        if (occ.dimension !== policy.dimension) continue;
        if (occ.modifierKind === "scalar" && occ.lo !== null) valueOccs.push(occ);
        else unpoolableOccs.push(occ);
      }
    }

    valueOccs.sort(byDocThenSourceLo);
    unpoolableOccs.sort(byDocThenSourceLo);

    const values: PoolValue[] = valueOccs.map((occ) => ({ value: occ.lo!, occurrence: occ.occId, document: occ.docId }));
    const unpoolable: PoolUnpoolable[] = unpoolableOccs.map((occ) => ({ occurrence: occ.occId, document: occ.docId }));

    let pooled: string | null = null;
    if (values.length > 0) {
      pooled =
        reduction === "sum"
          ? values.reduce((acc, v) => addDecimalStrings(acc, v.value), "0")
          : values.reduce(
              (acc, v) => (compareDecimal(v.value as CanonicalDecimal, acc as CanonicalDecimal) > 0 ? v.value : acc),
              values[0]!.value,
            );
    }

    handles.push({ handle, pooled, values, unpoolable });
  }

  return {
    ok: true,
    result: { policy: options.policy, dimension: policy.dimension, reduction, independence: policy.independence, handles },
  };
}

// ─── CLI seam (§3.2; r1 §2.1.2 in-package module shape) ─────────────────────

function readJsonl(path: string): readonly Record<string, unknown>[] {
  return readFileSync(path, "utf8")
    .split("\n")
    .filter((line) => line.length > 0)
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}

type DatasetOutcome = { readonly ok: true; readonly rows: DatasetRows } | { readonly ok: false; readonly errors: readonly RcIssue[] };

/** `--dataset` must contain a `renown-dataset/1` manifest.json plus the JSONL tables, else RC001 (§3.1/§3.2). */
function readDataset(dir: string): DatasetOutcome {
  let manifest: unknown;
  try {
    manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
  } catch {
    return { ok: false, errors: [{ code: "RC001", message: `dataset directory '${dir}' has no readable manifest.json` }] };
  }
  const schema = typeof manifest === "object" && manifest !== null ? (manifest as Record<string, unknown>).schema : undefined;
  if (schema !== "renown-dataset/1") {
    return { ok: false, errors: [{ code: "RC001", message: `dataset directory '${dir}' does not declare schema 'renown-dataset/1'` }] };
  }
  try {
    return {
      ok: true,
      rows: {
        documents: readJsonl(join(dir, "documents.jsonl")),
        sequences: readJsonl(join(dir, "sequences.jsonl")),
        occurrences: readJsonl(join(dir, "occurrences.jsonl")),
        fullPairs: readJsonl(join(dir, "full_pairs.jsonl")),
      },
    };
  } catch (error) {
    return {
      ok: false,
      errors: [{ code: "RC001", message: `dataset directory '${dir}' is missing a renown-dataset/1 JSONL table: ${(error as Error).message}` }],
    };
  }
}

function emitFailure(errors: readonly RcIssue[], json: boolean): number {
  if (json) process.stdout.write(`${JSON.stringify({ ok: false, schema: SCHEMA, errors })}\n`);
  else for (const item of errors) process.stderr.write(`renown pool: ${item.code}: ${item.message}\n`);
  return 2;
}

function printText(result: PoolResult): void {
  process.stdout.write(
    `renown pool: ${result.policy} (${result.dimension}, ${result.reduction}) — ${result.handles.length} handles\n`,
  );
}

/** `renown pool --policy <name> [--dataset <dir>] [--root <path>] [--json]` */
export async function run(argv: readonly string[], env: Readonly<Record<string, string | undefined>>): Promise<number> {
  let parsed: ReturnType<typeof parseArgs>;
  try {
    parsed = parseArgs({
      args: [...argv],
      options: {
        policy: { type: "string" },
        dataset: { type: "string" },
        root: { type: "string" },
        json: { type: "boolean" },
      },
      allowPositionals: false,
      strict: true,
    });
  } catch (error) {
    process.stderr.write(`renown pool: ${(error as Error).message}\n`);
    return 2;
  }

  const flags = parsed.values;
  const json = flags.json === true;
  if (typeof flags.policy !== "string") {
    process.stderr.write("renown pool: --policy is required\n");
    return 2;
  }

  const root = typeof flags.root === "string" ? flags.root : process.cwd();
  const datasetDir = typeof flags.dataset === "string" ? flags.dataset : join(root, ".renown", "dataset");

  const datasetOutcome = readDataset(datasetDir);
  if (!datasetOutcome.ok) return emitFailure(datasetOutcome.errors, json);

  const environmentOutcome = loadRegistryEnvironment(root, env);
  if (!environmentOutcome.ok) {
    return emitFailure(
      [
        {
          code: "RC002",
          message: `registry environment invalid: ${environmentOutcome.errors.map((e: RxIssue) => `${e.code} ${e.path}: ${e.message}`).join("; ")}`,
        },
      ],
      json,
    );
  }

  const outcome = pool(datasetOutcome.rows, environmentOutcome.environment, { policy: flags.policy });
  if (!outcome.ok) return emitFailure(outcome.errors, json);

  const envelope = { ok: true as const, schema: SCHEMA, ...outcome.result };
  if (json) process.stdout.write(`${JSON.stringify(envelope)}\n`);
  else printText(outcome.result);
  return 0;
}
