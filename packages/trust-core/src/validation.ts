export class TrustError extends Error {
  constructor(readonly code: string, message: string = code) { super(message); this.name = "TrustError"; }
}

export function object(value: unknown, required: readonly string[], optional: readonly string[] = []): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) throw new TrustError("TRUST_OBJECT_REQUIRED");
  const row = value as Record<string, unknown>;
  if (required.some(key => !Object.hasOwn(row, key)) || Object.keys(row).some(key => !required.includes(key) && !optional.includes(key))) throw new TrustError("TRUST_FIELDS_INVALID");
  return row;
}

export function text(value: unknown, maximum = 8192): string {
  if (typeof value !== "string" || !value.length || value.length > maximum || /[\u0000-\u001f\u007f]/u.test(value)) throw new TrustError("TRUST_TEXT_INVALID");
  return value;
}

export function identifier(value: unknown): string {
  const result = text(value, 128);
  if (!/^[A-Za-z0-9][A-Za-z0-9._~-]*$/.test(result) || result === "." || result === "..") throw new TrustError("TRUST_ID_INVALID");
  return result;
}

export function houseId(value: unknown): string {
  const result = text(value, 66);
  if (!/^h-[a-f0-9]{64}$/.test(result)) throw new TrustError("TRUST_HOUSE_INVALID");
  return result;
}

export function sha256Digest(value: unknown): string {
  if (typeof value !== "string" || !/^[a-f0-9]{64}$/.test(value)) throw new TrustError("TRUST_DIGEST_INVALID");
  return value;
}

export function instant(value: unknown): string {
  const result = text(value, 30);
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(result) || !Number.isFinite(Date.parse(result))) throw new TrustError("TRUST_TIME_INVALID");
  if (new Date(result).toISOString() !== (result.includes(".") ? result : result.replace("Z", ".000Z"))) throw new TrustError("TRUST_TIME_INVALID");
  return result;
}

export function uniqueStrings(value: unknown, validate: (item: unknown) => string = text, maximum = 1024): readonly string[] {
  if (!Array.isArray(value) || value.length > maximum) throw new TrustError("TRUST_LIST_INVALID");
  const values = value.map(item => validate(item));
  if (new Set(values).size !== values.length) throw new TrustError("TRUST_LIST_DUPLICATE");
  return Object.freeze(values);
}

export function freeze<T>(value: T): T {
  if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}

export function canonicalJson(value: unknown): string {
  const visit = (entry: unknown, depth: number): unknown => {
    if (depth > 64) throw new TrustError("TRUST_VALUE_TOO_DEEP");
    if (entry === null || typeof entry === "boolean" || typeof entry === "string") return entry;
    if (typeof entry === "number" && Number.isSafeInteger(entry)) return entry;
    if (Array.isArray(entry)) return entry.map(child => visit(child, depth + 1));
    if (entry && typeof entry === "object" && [Object.prototype, null].includes(Object.getPrototypeOf(entry))) return Object.fromEntries(Object.keys(entry).sort().map(key => [key, visit((entry as Record<string, unknown>)[key], depth + 1)]));
    throw new TrustError("TRUST_CANONICAL_VALUE_INVALID");
  };
  return JSON.stringify(visit(value, 0));
}
