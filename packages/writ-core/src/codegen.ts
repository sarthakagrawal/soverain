/**
 * The desk store and the generated `writ/desks` module.
 *
 * Contract: specs/contracts/m4-interfaces.md §4 — the JSON store is the source
 * of truth and the TypeScript module is a typed *view* of it, regenerable at
 * will; canonical store bytes (2-space pretty JSON, schema key order, desks
 * sorted by name, `in.values` as kernel-ordered arrays, LF, trailing newline);
 * the pinned, byte-deterministic module template whose regeneration is
 * idempotent — plus §7 (WR007) and §8.1 (no frozen module golden: idempotence
 * and the m4 demo's typecheck stand in for one).
 *
 * Two rules govern everything below. Rules are never trusted from disk: every
 * one re-enters through the kernel's `parseRule`, so a store carrying an
 * unknown op, a function, or a bad glob is refused rather than half-read (§4
 * pin 1). And nothing here is authority: an entry is a name, a rule and its
 * guidance, and the module it generates calls `desk`, never anything that
 * grants (§0).
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parseRule, type Rule } from "@soverain/soverain-kernel";
import type { DeskDefinition } from "./desk.js";
import { WritError, type Library, type WrIssue } from "./git.js";

// ─── §4 pinned paths and shapes ──────────────────────────────────────────────

/** Repo-relative, writ-tracked; the source of truth. */
export const DESK_STORE_PATH: "writ/desks.json" = "writ/desks.json";

/** Repo-relative, writ-tracked, generated; never hand-edited. */
export const DESKS_MODULE_PATH: "writ/desks.ts" = "writ/desks.ts";

const SCHEMA_VERSION = "writ/desks@1" as const;

export interface DeskStoreEntry {
  readonly name: string;
  readonly rule: Rule;
  readonly guidance: string;
}

/** `desks` is sorted by name — every constructor here maintains that. */
export interface DeskStore {
  readonly schemaVersion: "writ/desks@1";
  readonly desks: readonly DeskStoreEntry[];
}

export type DeskStoreOutcome =
  | { readonly ok: true; readonly store: DeskStore }
  | { readonly ok: false; readonly errors: readonly WrIssue[] };

function issue(path: readonly (string | number)[], message: string): WrIssue {
  return Object.freeze({ code: "WR007" as const, path: Object.freeze([...path]), message });
}

/** Lexicographic by Unicode code point, matching the kernel's canonical order. */
function compareCodePoints(a: string, b: string): number {
  const left = Array.from(a);
  const right = Array.from(b);
  const shared = Math.min(left.length, right.length);
  for (let i = 0; i < shared; i += 1) {
    const x = left[i]!.codePointAt(0)!;
    const y = right[i]!.codePointAt(0)!;
    if (x !== y) return x < y ? -1 : 1;
  }
  if (left.length === right.length) return 0;
  return left.length < right.length ? -1 : 1;
}

function byName(entries: readonly DeskStoreEntry[]): readonly DeskStoreEntry[] {
  return Object.freeze([...entries].sort((a, b) => compareCodePoints(a.name, b.name)));
}

const EMPTY_STORE: DeskStore = Object.freeze({
  schemaVersion: SCHEMA_VERSION,
  desks: Object.freeze([] as readonly DeskStoreEntry[]),
});

// ─── §4 pin 2 — canonical JSON ───────────────────────────────────────────────

type JsonValue = string | number | boolean | null | readonly JsonValue[] | { readonly [key: string]: JsonValue };

/** kernel §3.3 rule 6: null first, then strings by code point. */
function orderedMembers(values: ReadonlySet<string | null>): readonly JsonValue[] {
  const members = [...values];
  const strings = members.filter((member): member is string => member !== null).sort(compareCodePoints);
  return members.some((member) => member === null) ? [null, ...strings] : strings;
}

/**
 * A rule as canonical data: keys sorted by code point, sets rendered as sorted
 * arrays. `JSON.stringify` preserves insertion order, so building the object in
 * sorted order is what pins the bytes.
 */
function canonical(value: unknown): JsonValue {
  if (value instanceof Set) return orderedMembers(value as ReadonlySet<string | null>);
  if (Array.isArray(value)) return value.map(canonical);
  if (value !== null && typeof value === "object") {
    const source = value as Record<string, unknown>;
    const out: Record<string, JsonValue> = {};
    for (const key of Object.keys(source).sort(compareCodePoints)) out[key] = canonical(source[key]);
    return out;
  }
  return value as JsonValue;
}

/**
 * The store as canonical data. Unlike a rule's, the *store's* own keys are in
 * schema order rather than sorted: `schemaVersion` before `desks`, and each
 * entry `name`, `rule`, `guidance` (§4 pin 2).
 */
function storeValue(store: DeskStore): JsonValue {
  return {
    schemaVersion: SCHEMA_VERSION,
    desks: byName(store.desks).map((entry) => ({
      name: entry.name,
      rule: canonical(entry.rule),
      guidance: entry.guidance,
    })),
  };
}

/** 2-space pretty JSON, LF, trailing newline — byte-identical for equal stores. */
function storeBytes(store: DeskStore): string {
  return `${JSON.stringify(storeValue(store), null, 2)}\n`;
}

// ─── §4.1 read ───────────────────────────────────────────────────────────────

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function readEntry(raw: unknown, index: number, errors: WrIssue[]): DeskStoreEntry | undefined {
  const at = (key: string): readonly (string | number)[] => ["desks", index, key];
  if (!isPlainObject(raw)) {
    errors.push(issue(["desks", index], "desk store entry is not an object"));
    return undefined;
  }
  const name = raw["name"];
  const guidance = raw["guidance"];
  if (!nonEmptyString(name)) errors.push(issue(at("name"), "desk store entry has no name"));
  if (!nonEmptyString(guidance)) errors.push(issue(at("guidance"), "desk store entry has no guidance"));

  // §4 pin 1: the kernel, not this module, decides what a rule is.
  const outcome = parseRule(raw["rule"]);
  if (!outcome.ok) {
    for (const rejected of outcome.errors) {
      errors.push(issue([...at("rule"), ...rejected.path], `rule rejected by kernel (${rejected.code}): ${rejected.message}`));
    }
  }
  if (!nonEmptyString(name) || !nonEmptyString(guidance) || !outcome.ok) return undefined;
  return Object.freeze({ name, rule: outcome.rule, guidance });
}

/**
 * A missing store file is the empty store, not an error — a library simply has
 * no desks yet. Anything present but unreadable as a store is WR007 (§7).
 */
export function readDeskStore(library: Library): DeskStoreOutcome {
  const path = join(library.root, DESK_STORE_PATH);

  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (thrown) {
    if ((thrown as NodeJS.ErrnoException | null)?.code === "ENOENT") return { ok: true, store: EMPTY_STORE };
    const detail = thrown instanceof Error ? thrown.message : String(thrown);
    return { ok: false, errors: [issue([], `cannot read ${DESK_STORE_PATH}: ${detail}`)] };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (thrown) {
    const detail = thrown instanceof Error ? thrown.message : String(thrown);
    return { ok: false, errors: [issue([], `${DESK_STORE_PATH} is not valid JSON: ${detail}`)] };
  }

  if (!isPlainObject(parsed)) {
    return { ok: false, errors: [issue([], `${DESK_STORE_PATH} is not a desk store object`)] };
  }
  if (parsed["schemaVersion"] !== SCHEMA_VERSION) {
    return {
      ok: false,
      errors: [issue(["schemaVersion"], `expected ${JSON.stringify(SCHEMA_VERSION)}, got ${JSON.stringify(parsed["schemaVersion"])}`)],
    };
  }
  const rawDesks = parsed["desks"];
  if (!Array.isArray(rawDesks)) {
    return { ok: false, errors: [issue(["desks"], "desks must be an array")] };
  }

  const errors: WrIssue[] = [];
  const entries: DeskStoreEntry[] = [];
  const seen = new Set<string>();
  rawDesks.forEach((raw: unknown, index: number) => {
    const entry = readEntry(raw, index, errors);
    if (entry === undefined) return;
    if (seen.has(entry.name)) {
      errors.push(issue(["desks", index, "name"], `duplicate desk name ${JSON.stringify(entry.name)}`));
      return;
    }
    seen.add(entry.name);
    entries.push(entry);
  });
  if (errors.length > 0) return { ok: false, errors: Object.freeze(errors) };

  return { ok: true, store: Object.freeze({ schemaVersion: SCHEMA_VERSION, desks: byName(entries) }) };
}

// ─── §4.2 write ──────────────────────────────────────────────────────────────

/**
 * Writes the canonical bytes, creating `writ/` if this is the first desk. The
 * file is left for the caller to track and commit — codegen makes bytes, git
 * effects belong to the runner seam (§0 purity).
 */
export function writeDeskStore(library: Library, store: DeskStore): void {
  const path = join(library.root, DESK_STORE_PATH);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, storeBytes(store), "utf8");
}

// ─── §4 upsert ───────────────────────────────────────────────────────────────

/** A definition reduced to its storable core: the Book's rule and guidance. */
function entryOf(definition: DeskDefinition): DeskStoreEntry {
  const book = definition.book;
  if (book.op !== "atom") {
    throw new WritError("WR004", `desk ${JSON.stringify(definition.name)} is not an atomic Book`);
  }
  return Object.freeze({ name: definition.name, rule: book.value.rule, guidance: book.value.guidance });
}

/** Replaces by name and re-sorts; the argument store is never mutated. */
export function upsertDesk(store: DeskStore, definition: DeskDefinition): DeskStore {
  const entry = entryOf(definition);
  const kept = store.desks.filter((existing) => existing.name !== entry.name);
  return Object.freeze({ schemaVersion: SCHEMA_VERSION, desks: byName([...kept, entry]) });
}

// ─── §4 pin 3 — the generated module ─────────────────────────────────────────

const MODULE_HEADER = "// Generated by @soverain/writ-core (writ/desks@1). Do not edit.";
const MODULE_IMPORT = 'import { desk, type DeskDefinition } from "@soverain/writ-core";';
const MODULE_OPEN = "export const desks: Readonly<Record<string, DeskDefinition>> = {";

/** Keeps a multi-line literal aligned under the entry that carries it. */
function indented(literal: string, indent: string): string {
  return literal
    .split("\n")
    .map((line, index) => (index === 0 ? line : `${indent}${line}`))
    .join("\n");
}

/**
 * The pinned template of §4 pin 3. Deterministic by construction: entries in
 * name order, rule literals in the kernel's canonical shape reformatted at
 * 2-space indent, every string through `JSON.stringify`, LF, trailing newline.
 * Equal stores therefore generate byte-identical modules, which is what makes
 * regeneration a no-op in a clean worktree (§8.1 — no golden is frozen).
 */
export function generateDesksModule(store: DeskStore): string {
  const lines: string[] = [MODULE_HEADER, MODULE_IMPORT, "", MODULE_OPEN];
  for (const entry of byName(store.desks)) {
    const name = JSON.stringify(entry.name);
    const rule = indented(JSON.stringify(canonical(entry.rule), null, 2), "  ");
    lines.push(`  ${name}: desk({ name: ${name}, rule: ${rule}, guidance: ${JSON.stringify(entry.guidance)} }),`);
  }
  lines.push("};");
  return `${lines.join("\n")}\n`;
}
