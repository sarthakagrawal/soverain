/**
 * {<A number is only comparable with another number produced by the same method,
 * so every channel report is stamped with a `MethodIdentity` whose digest is
 * taken over the method's own DEFINITION: the channel, the version, the name of
 * the formula, and every parameter that can move the result — the axis set and
 * its weights, the embedding manifest and its model, the observation policy.
 * Change a weight and the digest changes; a consumer that compares two reports
 * with different digests is comparing two different measures.
 * ^module ^method-identity ^stamped>}
 *
 * {<What the digest does NOT cover, said plainly because the alternative is a
 * false sense of coverage: it covers the DECLARED definition, not the compiled
 * bytes that implement it. A code change that alters the numbers without
 * altering the declaration produces the same digest. That hole is closed by a
 * different instrument — the per-channel mutation guards, which replace each
 * metric with a constant, with the mean, with the maximum and with its own
 * inverse and require the suite to go red — and by the pinned-digest tests here,
 * which turn any edit to a declaration into a deliberate act.
 * ^limitation ^covered-elsewhere ^honest>}
 */
import { createHash } from "node:crypto";
import type { Channel, MethodIdentity } from "@soverain/harkness-protocol/spread";

/**
 * {<Everything that determines a number, in one serializable record. `algorithm`
 * names the formula in prose a reader can contest; `parameters` carries the
 * contestable constants. ^definition>}
 */
export interface MethodDefinition {
  readonly channel: Channel;
  readonly version: string;
  readonly algorithm: string;
  readonly parameters: unknown;
}

/** {<Key-sorted JSON, so two equal definitions digest equally whatever order they were built in. ^function ^canonical>} */
export function canonicalJson(value: unknown): string {
  if (value === null) return "null";
  if (typeof value === "bigint") return JSON.stringify(`${value.toString()}n`);
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new RangeError(`a non-finite number cannot be canonicalized: ${String(value)}`);
    return JSON.stringify(value);
  }
  if (typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
  }
  throw new TypeError(`a ${typeof value} cannot be part of a method definition`);
}

export function sha256Hex(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

/** {<The stamp. `digest` is sha256 over the canonical definition and matches the protocol's `/^[0-9a-f]{64}$/`. ^function>} */
export function methodIdentity(definition: MethodDefinition): MethodIdentity {
  return {
    channel: definition.channel,
    version: definition.version,
    digest: sha256Hex(canonicalJson(definition)),
  };
}

/** {<Two numbers are comparable only when all three fields agree. ^function ^never-silently>} */
export function comparableIdentity(left: MethodIdentity, right: MethodIdentity): boolean {
  return left.channel === right.channel && left.version === right.version && left.digest === right.digest;
}
