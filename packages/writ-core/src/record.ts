import {
  desk as versionDesk,
  ruleIdOf,
  writing,
  type ContentId,
  type DeskId,
  type RuleId,
  type VersionId,
} from "@soverain/version-core";
import type { Shelf } from "./shelf.js";
import { canonicalJson } from "./json.js";

const RECORD_RULE_BYTES = new TextEncoder().encode('{"kind":"writ-record","version":1}');
export const RECORD_RULE_ID = ruleIdOf(RECORD_RULE_BYTES);

export interface RecordEntry<T = unknown> {
  readonly versionId: VersionId;
  readonly value: T;
}

function recordVersionIds(shelf: Shelf): readonly VersionId[] {
  const head = shelf.head(RECORD_RULE_ID);
  if (head === null) return Object.freeze([]);
  const reverse: VersionId[] = [];
  let cursor: VersionId | null = head;
  while (cursor !== null) {
    const current = shelf.getVersion(cursor);
    if (current === null) throw new Error(`record desk ${cursor} is unresolved`);
    if (current[1] !== RECORD_RULE_ID) throw new Error(`record desk ${cursor} has rule ${current[1]}`);
    const prior = current[0] === null ? null : shelf.getVersion(current[0]);
    if (current[0] !== null && prior === null) throw new Error(`record antecedent ${current[0]} is unresolved`);
    const priorMembers = new Set(prior?.[2] ?? []);
    const additions = current[2].filter((member) => !priorMembers.has(member));
    const currentMembers = new Set(current[2]);
    const removals = (prior?.[2] ?? []).filter((member) => !currentMembers.has(member));
    if (additions.length !== 1 || removals.length !== 0) {
      throw new Error(`record desk ${cursor} must add exactly one member and remove none`);
    }
    reverse.push(additions[0]!);
    cursor = current[0];
  }
  return Object.freeze(reverse.reverse());
}

function ensureRecordRule(shelf: Shelf): RuleId {
  const stored = shelf.putBytes(RECORD_RULE_BYTES);
  if ((stored as unknown as RuleId) !== RECORD_RULE_ID) throw new Error("record rule identity mismatch");
  return RECORD_RULE_ID;
}

export function appendRecord<T>(shelf: Shelf, value: T): RecordEntry<T> {
  const rule = ensureRecordRule(shelf);
  const bytes = new TextEncoder().encode(canonicalJson(value));
  shelf.putBytes(bytes);

  for (let attempt = 0; attempt < 16; attempt += 1) {
    const current = shelf.head(rule);
    const members = current === null ? [] : shelf.getVersion(current)?.[2];
    if (members === undefined) throw new Error(`record head ${current} is unresolved`);
    const priorRecord = recordVersionIds(shelf).at(-1) ?? null;
    const made = writing(priorRecord, bytes);
    shelf.putVersion(made.version);
    const next = versionDesk(current, rule, [...members, made.id]);
    shelf.putVersion(next.version);
    if (shelf.advance(rule, current, next.id)) return Object.freeze({ versionId: made.id, value });
  }
  throw new Error("record desk remained contended after 16 CAS attempts");
}

export function readRecords<T = unknown>(shelf: Shelf): readonly RecordEntry<T>[] {
  const result: RecordEntry<T>[] = [];
  for (const id of recordVersionIds(shelf)) {
    const version = shelf.getVersion(id);
    if (version === null) throw new Error(`record member ${id} is unresolved`);
    const bytes = shelf.getBytes(version[1] as ContentId);
    if (bytes === null) throw new Error(`record bytes ${version[1]} are unresolved`);
    result.push(Object.freeze({ versionId: id, value: JSON.parse(new TextDecoder().decode(bytes)) as T }));
  }
  return Object.freeze(result);
}

export function recordHead(shelf: Shelf): DeskId | null {
  return shelf.head(RECORD_RULE_ID);
}
