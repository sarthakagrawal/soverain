/**
 * `@soverain/renown-identity` — `.renown/lock.json` (`renown-lock/1`): the
 * single source of definition's durable, commit-worthy record.
 *
 * Contract: specs/contracts/r2-interfaces.md §2.1 (`.renown/lock.json` —
 * `renown-lock/1`, FROZEN at R2 close: canonical single-line sorted-key
 * LF-terminated bytes, no timestamps — `lock.json` is a pure function of
 * (card bytes, effective environment), so `refresh` is idempotent and the
 * file is git-diff-quiet; handles = every entity + proposition declaration in
 * the effective environment; a declared handle with no card file gets the
 * pinned null row), §7.2 (byte-idempotent refresh), §5 (RI004 malformed
 * lockfile).
 *
 * Landed as its own module so `src/cards.ts`'s existing card-reading surface
 * (subtask 1) stays untouched; `cards.ts` re-exports this module's surface
 * because r2 §2.1 pins `computeLock`/`encodeLock`/`parseLock`/`readLockFile`/
 * `writeLockFile` on that module's public surface.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { type } from "arktype";
import type { RegistryEnvironment } from "@soverain/renown-index";
import type { CardOutcome } from "./cards.ts";

// ─── §2.1 the frozen shape ────────────────────────────────────────────────────

export interface LockClass {
  readonly label: string;
  readonly members: readonly string[];
}

export interface LockHandleEntry {
  readonly card: string | null;
  readonly cardSha256: string | null;
  readonly activeVersion: string | null;
  readonly versions: number;
  readonly classes: readonly LockClass[];
  readonly frozen: boolean;
}

export interface LockFile {
  readonly schema: "renown-lock/1";
  readonly registryDigest: string;
  readonly handles: Readonly<Record<string, LockHandleEntry>>;
}

export type LockOutcome =
  | { readonly ok: true; readonly lock: LockFile }
  | { readonly ok: false; readonly code: "RI004"; readonly message: string };

const NULL_ROW: LockHandleEntry = {
  card: null,
  cardSha256: null,
  activeVersion: null,
  versions: 0,
  classes: [],
  frozen: false,
};

// ─── computeLock (pure) ───────────────────────────────────────────────────────

function outcomeHandle(outcome: CardOutcome): string | null {
  if (outcome.ok) return outcome.card.handle;
  return outcome.findings[0]?.handle ?? null;
}

/**
 * `computeLock` is a pure function of (card outcomes, effective environment):
 * no clock, no filesystem, no randomness — §2.1's "timestamp-free pure
 * function of cards + environment" pin.
 */
export function computeLock(cards: readonly CardOutcome[], environment: RegistryEnvironment): LockFile {
  const byHandle = new Map<string, CardOutcome>();
  for (const outcome of cards) {
    const handle = outcomeHandle(outcome);
    if (handle !== null) byHandle.set(handle, outcome);
  }

  const declared: { readonly handle: string; readonly card: string | null }[] = [
    ...[...environment.entities.values()].map((entity) => ({ handle: entity.handle as string, card: entity.card as string | null })),
    ...[...environment.propositions.values()].map((proposition) => ({
      handle: proposition.handle as string,
      card: proposition.card,
    })),
  ];

  const handles: Record<string, LockHandleEntry> = {};
  for (const { handle, card } of declared) {
    if (card === null) {
      handles[handle] = NULL_ROW;
      continue;
    }
    const outcome = byHandle.get(handle);
    if (outcome === undefined || !outcome.ok) {
      handles[handle] = { ...NULL_ROW, card };
      continue;
    }
    const entity = outcome.card;
    handles[handle] = {
      card,
      cardSha256: entity.sha256,
      activeVersion: entity.frozen ? null : (entity.versions.find((version) => version.active)?.atom ?? null),
      versions: entity.versions.length,
      classes: entity.classes,
      frozen: entity.frozen,
    };
  }

  return { schema: "renown-lock/1", registryDigest: environment.digest, handles };
}

// ─── canonical encoding (§2.1, §7.2) ─────────────────────────────────────────

/** Recursively sorts object keys so the encoding is canonical at every level, not only the top. */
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

/** Canonical bytes: sorted keys at every level, a single LF-terminated line, no timestamps (§2.1). */
export function encodeLock(lock: LockFile): string {
  return `${JSON.stringify(canonicalize(lock))}\n`;
}

// ─── parsing (§2.1, RI004) ────────────────────────────────────────────────────

const lockClassSchema = type({
  label: "string",
  members: "string[]",
  "+": "reject",
});

const lockHandleSchema = type({
  card: "string|null",
  cardSha256: "string|null",
  activeVersion: "string|null",
  versions: "number",
  classes: lockClassSchema.array(),
  frozen: "boolean",
  "+": "reject",
});

const lockFileSchema = type({
  schema: "'renown-lock/1'",
  registryDigest: "string",
  handles: type({ "[string]": lockHandleSchema }),
  "+": "reject",
});

/** Parses and validates canonical `renown-lock/1` bytes; malformed input is RI004, never thrown. */
export function parseLock(text: string): LockOutcome {
  let json: unknown;
  try {
    json = JSON.parse(text) as unknown;
  } catch (thrown) {
    return { ok: false, code: "RI004", message: `lockfile is not JSON: ${(thrown as Error).message}` };
  }

  const validated = lockFileSchema(json);
  if (validated instanceof type.errors) {
    return { ok: false, code: "RI004", message: `invalid lockfile: ${validated.map((error) => error.message).join("; ")}` };
  }

  const handles: Record<string, LockHandleEntry> = {};
  for (const [handle, entry] of Object.entries(validated.handles)) {
    handles[handle] = {
      card: entry.card,
      cardSha256: entry.cardSha256,
      activeVersion: entry.activeVersion,
      versions: entry.versions,
      classes: entry.classes.map((klass) => ({ label: klass.label, members: [...klass.members] })),
      frozen: entry.frozen,
    };
  }

  return { ok: true, lock: { schema: "renown-lock/1", registryDigest: validated.registryDigest, handles } };
}

// ─── IO (§2.1) ────────────────────────────────────────────────────────────────

function lockPath(corpusRoot: string): string {
  return join(corpusRoot, ".renown", "lock.json");
}

/** `null` when `.renown/lock.json` is absent; otherwise the parsed outcome (RI004 on malformed bytes). */
export function readLockFile(corpusRoot: string): LockOutcome | null {
  const path = lockPath(corpusRoot);
  if (!existsSync(path)) return null;
  return parseLock(readFileSync(path, "utf8"));
}

/** Writes canonical bytes to `.renown/lock.json`, creating `.renown/` if absent. */
export function writeLockFile(corpusRoot: string, lock: LockFile): void {
  const path = lockPath(corpusRoot);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, encodeLock(lock), "utf8");
}
