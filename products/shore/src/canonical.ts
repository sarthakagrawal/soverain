import { createHash, randomBytes } from "node:crypto";

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value) as unknown;
  return prototype === Object.prototype || prototype === null;
}

export function canonicalJson(value: unknown): string {
  const encode = (candidate: unknown): string => {
    if (candidate === null || typeof candidate === "string" || typeof candidate === "boolean" || typeof candidate === "number") {
      if (typeof candidate === "number" && !Number.isFinite(candidate)) throw new TypeError("canonical JSON rejects non-finite numbers");
      return JSON.stringify(candidate);
    }
    if (Array.isArray(candidate)) return `[${candidate.map(encode).join(",")}]`;
    if (!isPlainObject(candidate)) throw new TypeError("canonical JSON accepts plain JSON values only");
    return `{${Object.keys(candidate)
      .sort((left, right) => (left < right ? -1 : left > right ? 1 : 0))
      .map((key) => `${JSON.stringify(key)}:${encode(candidate[key])}`)
      .join(",")}}`;
  };
  return encode(value);
}

export function sha256(value: string | Uint8Array): string {
  return createHash("sha256").update(value).digest("hex");
}

export function digestRecord(value: unknown): string {
  return sha256(canonicalJson(value));
}

export function seededUnit(seed: string, ordinal: number): number {
  const hex = sha256(`${seed}:${ordinal}`).slice(0, 13);
  return Number.parseInt(hex, 16) / 0x1_0000_0000_0000;
}

export function secureSeed(): string {
  return randomBytes(16).toString("hex");
}

export function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
    for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

export function utf8Slice(text: string, startByte: number, endByte: number): string {
  return Buffer.from(text, "utf8").subarray(startByte, endByte).toString("utf8");
}
