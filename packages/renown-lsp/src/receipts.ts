/**
 * `@soverain/renown-lsp` — receipt recording on completion-accept
 * (specs/contracts/r3-interfaces.md §1.3).
 *
 * Serve resolution (`resolveActiveDefinition`, §1.3.2 — the same rule as
 * §3.3.1's MCP restatement): the lock's `activeVersion` wins over the card's
 * active version whenever the lock is present, ok, and names one for the
 * handle; frozen or card-less handles are unresolvable (`null`).
 *
 * `appendReceipt`/`parseReceiptLine` implement r2 §2.7's frozen
 * `renown-receipt/1` shape with writer strictness: unknown fields reject,
 * `handle` must be rag-name grammar, `contextSha256` lowercase-hex-64,
 * `servedAt` ISO-8601 UTC. Validation happens strictly before any byte is
 * written (RL004 on failure, nothing written) — mirrors
 * `renown-mcp/src/identity-tools.ts`'s `mcp`-channel counterpart, generalized
 * over `record.channel` for file placement (R3's per-channel JSONL choice,
 * §1.3.1).
 */
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { type } from "arktype";

import { isRagNameForVersion, type RagName } from "@soverain/renown-core";

import { RenownLspError, type ServerState } from "./server.js";

// ─── §1.3.2 serve resolution ──────────────────────────────────────────────────

export interface ResolvedDefinition {
  readonly version: string;
  readonly text: string;
  readonly card: string;
}

/** The lock's `activeVersion` wins over the card's whenever the lock is present and names one; frozen/card-less → null. */
export function resolveActiveDefinition(state: ServerState, handle: RagName): ResolvedDefinition | null {
  const outcome = state.cards.get(handle);
  if (outcome === undefined || !outcome.ok) return null;
  const card = outcome.card;
  if (card.frozen) return null;

  const lock = state.lock;
  const lockActiveAtom = lock !== null && lock.ok ? (lock.lock.handles[handle]?.activeVersion ?? null) : null;
  const atom = lockActiveAtom ?? (card.versions.find((v) => v.active)?.atom ?? null);
  if (atom === null) return null;

  const version = card.versions.find((v) => v.atom === atom);
  if (version === undefined) return null;
  return { version: version.atom, text: version.text, card: card.path };
}

// ─── r2 §2.7 the frozen `renown-receipt/1` shape (writer strictness) ─────────

const ISO_UTC_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
const SHA256_HEX_PATTERN = /^[0-9a-f]{64}$/;

const isoUtcSchema = type("string").narrow(
  (value, ctx) => ISO_UTC_PATTERN.test(value) || ctx.reject({ expected: "an ISO-8601 UTC timestamp", actual: value }),
);
const sha256HexSchema = type("string").narrow(
  (value, ctx) => SHA256_HEX_PATTERN.test(value) || ctx.reject({ expected: "a lowercase-hex-64 sha256", actual: value }),
);
const receiptHandleSchema = type("string").narrow(
  (value, ctx) =>
    isRagNameForVersion(value, "renown/1.1") ||
    ctx.reject({ expected: "a Renown 1.1 rag name", actual: value }),
);
const receiptSpanSchema = type({ "+": "reject", startByte: "number", endByte: "number" });

export interface ReceiptSpan {
  readonly startByte: number;
  readonly endByte: number;
}

export interface ReceiptRecord {
  readonly schema: "renown-receipt/1";
  readonly servedAt: string;
  readonly channel: "lsp" | "mcp";
  readonly writer: string;
  readonly handle: string;
  readonly defVersion: string;
  readonly contextSha256: string;
  readonly document: string | null;
  readonly span: ReceiptSpan | null;
}

const RECEIPT_SCHEMA = type({
  "+": "reject",
  schema: "'renown-receipt/1'",
  servedAt: isoUtcSchema,
  channel: "'lsp'|'mcp'",
  writer: "string",
  handle: receiptHandleSchema,
  defVersion: "string",
  contextSha256: sha256HexSchema,
  document: "string | null",
  span: receiptSpanSchema.or(type("null")),
});

/** Recursively sorts object keys so the encoding is canonical at every level (r2 §2.1/§2.7 precedent). */
function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value !== null && typeof value === "object") {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      sorted[key] = canonicalize((value as Record<string, unknown>)[key]);
    }
    return sorted;
  }
  return value;
}

/**
 * Validates `record` against the frozen r2 §2.7 shape before any byte lands
 * (invalid → `RenownLspError` `RL004`, nothing written), then appends one
 * canonical line (sorted keys, single line, trailing `\n`) to
 * `<corpusRoot>/.renown/receipts/<record.channel>.jsonl`, creating the
 * directory on first write.
 */
export function appendReceipt(corpusRoot: string, record: unknown): void {
  const validated = RECEIPT_SCHEMA(record);
  if (validated instanceof type.errors) {
    throw new RenownLspError("RL004", `receipt failed pre-write validation: ${validated.summary}`);
  }
  const receipt = validated as unknown as ReceiptRecord;
  const dir = join(corpusRoot, ".renown", "receipts");
  mkdirSync(dir, { recursive: true });
  appendFileSync(join(dir, `${receipt.channel}.jsonl`), `${JSON.stringify(canonicalize(receipt))}\n`, "utf8");
}

export type ReceiptParseOutcome =
  | { readonly ok: true; readonly record: ReceiptRecord }
  | { readonly ok: false; readonly message: string };

/** The node-smoke op: parses one JSONL line against the r2 §2.7 shape; malformed JSON and schema violations are both non-ok, never thrown. */
export function parseReceiptLine(line: string): ReceiptParseOutcome {
  let json: unknown;
  try {
    json = JSON.parse(line) as unknown;
  } catch (thrown) {
    return { ok: false, message: `not JSON: ${(thrown as Error).message}` };
  }
  const validated = RECEIPT_SCHEMA(json);
  if (validated instanceof type.errors) {
    return { ok: false, message: validated.summary };
  }
  return { ok: true, record: validated as unknown as ReceiptRecord };
}
