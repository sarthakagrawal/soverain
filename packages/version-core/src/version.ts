import { type, type Type } from "arktype";
import { blake3Hex } from "./blake3.js";

declare const versionIdBrand: unique symbol;
declare const contentIdBrand: unique symbol;
declare const ruleIdBrand: unique symbol;
declare const deskIdBrand: unique symbol;

export type VersionId = string & { readonly [versionIdBrand]: true };
export type ContentId = string & { readonly [contentIdBrand]: true };
export type RuleId = string & { readonly [ruleIdBrand]: true };
export type DeskId = VersionId & { readonly [deskIdBrand]: true };

export type Version = readonly [
  antecedent: VersionId | null,
  value: ContentId | RuleId,
  members: readonly VersionId[],
];

export type Desk = Version & readonly [
  antecedent: DeskId | null,
  value: RuleId,
  members: readonly VersionId[],
];

export type Writing = Version & readonly [
  antecedent: VersionId | null,
  value: ContentId,
  members: readonly [],
];

export interface VersionReader {
  getVersion(id: VersionId): Version | null;
}

export interface HeadReader extends VersionReader {
  head(rule: RuleId): DeskId | null;
}

export interface VersionDelta {
  readonly from: VersionId;
  readonly to: VersionId;
  readonly antecedent: VersionId | null;
  readonly value: ContentId | RuleId;
  readonly added: readonly VersionId[];
  readonly removed: readonly VersionId[];
}

const digest = type("string")
  .narrow((value, context) => /^[0-9a-f]{64}$/.test(value) || context.reject({ expected: "a 64-character lowercase hexadecimal BLAKE3 digest", actual: value }));

export const versionId: Type<VersionId> = digest.as<VersionId>();
export const contentId: Type<ContentId> = digest.as<ContentId>();
export const ruleId: Type<RuleId> = digest.as<RuleId>();
export const deskId: Type<DeskId> = digest.as<DeskId>();

export const version: Type<Version> = type([
  versionId.or(type("null")),
  digest,
  versionId.array(),
]).as<Version>();

export const deskVersion: Type<Desk> = type([
  deskId.or(type("null")),
  ruleId,
  versionId.array(),
]).as<Desk>();

export const writingVersion: Type<Writing> = type([
  versionId.or(type("null")),
  contentId,
  type([]),
]).as<Writing>();

function compareIds(left: VersionId, right: VersionId): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function canonicalMembers(members: readonly VersionId[]): readonly VersionId[] {
  return Object.freeze([...new Set(members)].sort(compareIds));
}

const VERSION_CANONICAL_PREFIX = new TextEncoder().encode("soverain/version@1\0");
const DIGEST_BYTE_LENGTH = 32;
const VERSION_FIXED_BYTE_LENGTH = VERSION_CANONICAL_PREFIX.length + 1 + DIGEST_BYTE_LENGTH + DIGEST_BYTE_LENGTH + 4;
const HEX = "0123456789abcdef";

function encodeDigest(value: string): Uint8Array {
  assertCanonicalDigest(value);
  const result = new Uint8Array(DIGEST_BYTE_LENGTH);
  for (let index = 0; index < result.length; index += 1) {
    result[index] = Number.parseInt(value.slice(index * 2, index * 2 + 2), 16);
  }
  return result;
}

function decodeDigest(bytes: Uint8Array, offset: number): string {
  let result = "";
  for (let index = offset; index < offset + DIGEST_BYTE_LENGTH; index += 1) {
    const byte = bytes[index] as number;
    result += `${HEX[byte >>> 4]}${HEX[byte & 0x0f]}`;
  }
  return result;
}

function assertCanonicalDigest(value: string): void {
  if (!/^[0-9a-f]{64}$/.test(value)) {
    throw new TypeError("version digest must be a 64-character lowercase hexadecimal value");
  }
}

export function canonicalVersion(value: Version): Version {
  const checked = version(value);
  if (checked instanceof type.errors) throw new TypeError(checked.summary);
  return Object.freeze([
    checked[0],
    checked[1] as ContentId | RuleId,
    canonicalMembers(checked[2]),
  ] as const);
}

export function encodeVersionCanonical(value: Version): Uint8Array {
  const normalized = canonicalVersion(value);
  if (normalized[2].length > 0xffff_ffff) throw new RangeError("version has too many members to encode");
  const result = new Uint8Array(VERSION_FIXED_BYTE_LENGTH + normalized[2].length * DIGEST_BYTE_LENGTH);
  let offset = 0;
  result.set(VERSION_CANONICAL_PREFIX, offset);
  offset += VERSION_CANONICAL_PREFIX.length;
  result[offset] = normalized[0] === null ? 0 : 1;
  offset += 1;
  if (normalized[0] !== null) result.set(encodeDigest(normalized[0]), offset);
  offset += DIGEST_BYTE_LENGTH;
  result.set(encodeDigest(normalized[1]), offset);
  offset += DIGEST_BYTE_LENGTH;
  new DataView(result.buffer, result.byteOffset + offset, 4).setUint32(0, normalized[2].length, false);
  offset += 4;
  for (const member of normalized[2]) {
    result.set(encodeDigest(member), offset);
    offset += DIGEST_BYTE_LENGTH;
  }
  return result;
}

export function decodeVersionCanonical(bytes: Uint8Array): Version {
  if (bytes.length < VERSION_FIXED_BYTE_LENGTH) {
    throw new TypeError("invalid canonical version encoding length");
  }
  for (let index = 0; index < VERSION_CANONICAL_PREFIX.length; index += 1) {
    if (bytes[index] !== VERSION_CANONICAL_PREFIX[index]) {
      throw new TypeError("invalid canonical version domain prefix");
    }
  }
  let offset = VERSION_CANONICAL_PREFIX.length;
  const antecedentFlag = bytes[offset] as number;
  if (antecedentFlag !== 0 && antecedentFlag !== 1) {
    throw new TypeError("invalid canonical version antecedent flag");
  }
  offset += 1;
  const antecedentOffset = offset;
  let antecedent: VersionId | null;
  if (antecedentFlag === 0) {
    for (let index = 0; index < DIGEST_BYTE_LENGTH; index += 1) {
      if (bytes[offset + index] !== 0) {
        throw new TypeError("nonzero canonical version null antecedent payload");
      }
    }
    antecedent = null;
  } else {
    antecedent = decodeDigest(bytes, antecedentOffset) as VersionId;
  }
  offset += DIGEST_BYTE_LENGTH;
  const value = decodeDigest(bytes, offset) as ContentId | RuleId;
  offset += DIGEST_BYTE_LENGTH;
  const memberCount = new DataView(bytes.buffer, bytes.byteOffset + offset, 4).getUint32(0, false);
  offset += 4;
  const expectedLength = VERSION_FIXED_BYTE_LENGTH + memberCount * DIGEST_BYTE_LENGTH;
  if (bytes.length !== expectedLength) {
    throw new TypeError("invalid canonical version encoding length");
  }
  const members: VersionId[] = [];
  let previous: VersionId | null = null;
  for (let index = 0; index < memberCount; index += 1) {
    const member = decodeDigest(bytes, offset) as VersionId;
    if (previous !== null && member <= previous) {
      throw new TypeError(member === previous
        ? "duplicate canonical version member"
        : "noncanonical version member order");
    }
    members.push(member);
    previous = member;
    offset += DIGEST_BYTE_LENGTH;
  }
  return canonicalVersion([antecedent, value, members]);
}

export function contentIdOf(bytes: Uint8Array): ContentId {
  return blake3Hex(bytes) as ContentId;
}

export function versionIdOf(value: Version): VersionId {
  return blake3Hex(encodeVersionCanonical(value)) as VersionId;
}

export function ruleIdOf(canonicalRule: string | Uint8Array): RuleId {
  const bytes = typeof canonicalRule === "string" ? new TextEncoder().encode(canonicalRule) : canonicalRule;
  return blake3Hex(bytes) as RuleId;
}

export function writing(antecedent: VersionId | null, bytes: Uint8Array): { readonly id: VersionId; readonly contentId: ContentId; readonly version: Writing } {
  const value = contentIdOf(bytes);
  const candidate = Object.freeze([antecedent, value, Object.freeze([])] as const) as Writing;
  return Object.freeze({ id: versionIdOf(candidate), contentId: value, version: candidate });
}

export function desk(
  antecedent: DeskId | null,
  value: RuleId,
  members: readonly VersionId[],
): { readonly id: DeskId; readonly version: Desk } {
  const candidate = canonicalVersion([antecedent, value, members]) as Desk;
  return Object.freeze({ id: versionIdOf(candidate) as DeskId, version: candidate });
}

function resolved(reader: VersionReader, id: VersionId): Version {
  const value = reader.getVersion(id);
  if (value === null) throw new Error(`unresolved version ${id}`);
  if (versionIdOf(value) !== id) throw new Error(`version ${id} does not match its content identity`);
  return value;
}

export function was(reader: VersionReader, id: VersionId, limit = Number.POSITIVE_INFINITY): readonly VersionId[] {
  if (!(limit === Number.POSITIVE_INFINITY || (Number.isInteger(limit) && limit >= 0))) {
    throw new RangeError("version history limit must be a non-negative integer or Infinity");
  }
  const result: VersionId[] = [];
  const seen = new Set<VersionId>();
  let current: VersionId | null = id;
  while (current !== null && result.length < limit) {
    if (seen.has(current)) throw new Error(`cyclic antecedent at ${current}`);
    seen.add(current);
    result.push(current);
    current = resolved(reader, current)[0];
  }
  return Object.freeze(result);
}

export function isAncestor(reader: VersionReader, ancestor: VersionId, descendant: VersionId): boolean {
  return was(reader, descendant).includes(ancestor);
}

export function heads(reader: VersionReader, candidates: readonly VersionId[]): readonly VersionId[] {
  const unique = [...new Set(candidates)];
  return Object.freeze(unique
    .filter((candidate) => !unique.some((other) => other !== candidate && isAncestor(reader, candidate, other)))
    .sort(compareIds));
}

export function head(reader: HeadReader, rule: RuleId): DeskId | null {
  const id = reader.head(rule);
  if (id === null) return null;
  resolved(reader, id);
  return id;
}

export function between(reader: VersionReader, from: VersionId, to: VersionId): VersionDelta {
  const before = resolved(reader, from);
  const after = resolved(reader, to);
  if (!isAncestor(reader, from, to)) throw new Error(`${from} is not an antecedent of ${to}`);
  const beforeMembers = new Set(before[2]);
  const afterMembers = new Set(after[2]);
  return Object.freeze({
    from,
    to,
    antecedent: after[0],
    value: after[1],
    added: Object.freeze(after[2].filter((id) => !beforeMembers.has(id))),
    removed: Object.freeze(before[2].filter((id) => !afterMembers.has(id))),
  });
}

export function apply(base: Version, delta: VersionDelta): Version {
  if (versionIdOf(base) !== delta.from) throw new Error("delta does not apply to the supplied base version");
  const members = new Set(base[2]);
  for (const id of delta.removed) members.delete(id);
  for (const id of delta.added) members.add(id);
  const result = canonicalVersion([delta.antecedent, delta.value, [...members]]);
  if (versionIdOf(result) !== delta.to) throw new Error("delta does not reconstruct its target version");
  return result;
}

export function versionEqual(left: Version, right: Version): boolean {
  return versionIdOf(left) === versionIdOf(right);
}

export interface VersionInvariantReport {
  readonly ok: boolean;
  readonly errors: readonly string[];
}

export function checkVersionInvariants(reader: VersionReader, roots: readonly VersionId[]): VersionInvariantReport {
  const errors: string[] = [];
  const visited = new Set<VersionId>();
  const active = new Set<VersionId>();

  const visit = (id: VersionId): void => {
    if (active.has(id)) {
      errors.push(`cyclic antecedent at ${id}`);
      return;
    }
    if (visited.has(id)) return;
    active.add(id);
    const candidate = reader.getVersion(id);
    if (candidate === null) {
      errors.push(`unresolved version ${id}`);
    } else {
      if (versionIdOf(candidate) !== id) errors.push(`identity mismatch at ${id}`);
      const antecedent = candidate[0];
      if (antecedent !== null) visit(antecedent);
      for (const member of candidate[2]) {
        if (reader.getVersion(member) === null) errors.push(`unresolved member ${member} from ${id}`);
      }
      try {
        const encoded = encodeVersionCanonical(candidate);
        if (versionIdOf(decodeVersionCanonical(encoded)) !== id) errors.push(`canonical round trip failed at ${id}`);
      } catch (cause) {
        errors.push(`canonical round trip failed at ${id}: ${cause instanceof Error ? cause.message : String(cause)}`);
      }
    }
    active.delete(id);
    visited.add(id);
  };

  for (const root of roots) visit(root);
  return Object.freeze({ ok: errors.length === 0, errors: Object.freeze(errors) });
}

export function checkDeskInvariants(reader: VersionReader, roots: readonly DeskId[]): VersionInvariantReport {
  const errors = [...checkVersionInvariants(reader, roots).errors];
  const visited = new Set<DeskId>();
  const visit = (id: DeskId): void => {
    if (visited.has(id)) return;
    visited.add(id);
    const candidate = reader.getVersion(id);
    if (candidate === null) return;
    const checked = deskVersion(candidate);
    if (checked instanceof type.errors) {
      errors.push(`invalid desk version ${id}: ${checked.summary}`);
      return;
    }
    const antecedent = checked[0];
    if (antecedent === null) return;
    const previous = reader.getVersion(antecedent);
    if (previous === null) return;
    const previousDesk = deskVersion(previous);
    if (previousDesk instanceof type.errors || previousDesk[1] !== checked[1]) {
      errors.push(`desk antecedent ${antecedent} is not on desk ${checked[1]}`);
      return;
    }
    visit(antecedent);
  };
  for (const root of roots) visit(root);
  return Object.freeze({ ok: errors.length === 0, errors: Object.freeze(errors) });
}

export function checkWritingInvariants(reader: VersionReader, roots: readonly VersionId[]): VersionInvariantReport {
  const errors = [...checkVersionInvariants(reader, roots).errors];
  for (const id of roots) {
    const candidate = reader.getVersion(id);
    if (candidate === null) continue;
    const checked = writingVersion(candidate);
    if (checked instanceof type.errors) errors.push(`invalid writing version ${id}: ${checked.summary}`);
  }
  return Object.freeze({ ok: errors.length === 0, errors: Object.freeze(errors) });
}
