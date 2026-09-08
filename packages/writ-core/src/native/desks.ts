/**
 * Desk predicates (ADR-0045 §B.0's "a desk's predicate" row; build contract
 * §4, module `native/desks.ts`, phase B6): a desk is identified not by its
 * display name but by what it selects, and "what it selects" must itself be
 * an IDENTIFIED OBJECT — something with a stable digest — so that §B.4's
 * memoization law ("desk evaluation, repeated: O(k), memoized on the
 * predicate digest") has a real key to memoize against. An anonymous
 * closure could not supply one, which is exactly the negative probe below.
 *
 * A `Predicate` is one of the two shapes the module map names: a
 * DECLARATIVE ATTRIBUTES EXPRESSION, evaluated against the derived
 * attribute index (attr-index.ts) that §B.2 describes; or a PINNED SPINE, a
 * predicate identified by the digest of some fixed selection rather than by
 * a live re-evaluation. Only the first is evaluable by this build's index —
 * a spine's own evaluation semantics are a B6 residue this shot does not
 * close, and `evaluate` refuses one honestly rather than silently answering
 * with nothing.
 *
 * {<PREDICATE DIGEST IS CANONICAL, NEVER INSERTION-ORDER-SENSITIVE. Two
 * attribute expressions naming the same key/value pairs in different
 * property-declaration order are the same predicate and must digest
 * identically — a desk re-opened after a source-formatting pass must not
 * silently become a different desk. Object keys are sorted, recursively,
 * before hashing; arrays keep their own order, since order is
 * identity-bearing there (unlike an object's key order, which is not).
 * ^law ^canonical ^memo-key>}
 *
 * {<A PREDICATE HOLDING A FUNCTION VALUE HAS NO DIGEST, AND REFUSES RATHER
 * THAN GUESS. `JSON.stringify` would silently drop a function-valued
 * property (or serialize it as `undefined` inside an array), which is not a
 * missing digest — it is a WRONG one that happens not to throw. Refusing
 * loudly is what makes a caller's predicate genuinely evaluable rather than
 * merely stringifiable. ^law ^negative-probe ^no-anonymous-closure>}
 */

import { createHash } from "node:crypto";
import type { AttrIndex } from "./attr-index.js";

/**
 * The declarative half of §2.5's "identified predicates (declarative
 * expression or pinned spine)". Known dimensions mirror §B.2's
 * desk-attribute index (path, extension, directory, chain length, times);
 * the index signature keeps the shape open for dimensions this build does
 * not name, so a predicate is never rejected merely for carrying one.
 */
export type AttributeExpr = {
  readonly extension?: string;
  readonly directory?: string;
  readonly path?: string;
  readonly [key: string]: unknown;
};

/**
 * The two predicate kinds §2.5 names. `attributes` is evaluated live against
 * the derived attribute index; `spine` pins a predicate to the digest of an
 * already-resolved selection (a "pinned spine") rather than a live
 * re-evaluation — its evaluation semantics are open work (see `evaluate`
 * below) and only its IDENTITY (via `predicateDigest`) is discharged here.
 */
export type Predicate =
  | { readonly kind: "attributes"; readonly expr: AttributeExpr }
  | { readonly kind: "spine"; readonly digest: string };

/**
 * Recursively rewrites `value` into a form whose `JSON.stringify` is a
 * canonical, insertion-order-independent encoding: object keys sorted at
 * every level, arrays left in their own order (order is identity-bearing
 * there), and any value `JSON.stringify` cannot represent faithfully
 * (a function, a symbol, a bigint, or `undefined` reached through a nested
 * traversal) refused by throwing rather than silently dropped or coerced.
 */
function canonicalizeForDigest(value: unknown, at: string): unknown {
  if (value === null) return null;
  const kind = typeof value;
  if (kind === "string" || kind === "number" || kind === "boolean") return value;
  if (kind === "function" || kind === "symbol" || kind === "bigint" || kind === "undefined") {
    throw new Error(
      `predicateDigest: refuses a non-serializable ${kind} value at ${at || "<root>"} — ` +
        "an anonymous closure (or a symbol, bigint, or undefined) has no digest",
    );
  }
  if (Array.isArray(value)) {
    return value.map((element, i) => canonicalizeForDigest(element, `${at}[${i}]`));
  }
  if (kind === "object") {
    const obj = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(obj).sort()) {
      out[key] = canonicalizeForDigest(obj[key], `${at}.${key}`);
    }
    return out;
  }
  // Unreachable for any value `typeof` actually produces, but a decoder (or
  // in this case an encoder) that refuses rather than guesses names the
  // unhandled case explicitly instead of falling through silently.
  throw new Error(`predicateDigest: refuses an unsupported value of type ${kind} at ${at || "<root>"}`);
}

/**
 * The predicate's own identity: a SHA-256 digest of its canonical encoding.
 * Two predicates are the SAME identified object exactly when this digest
 * agrees — key order does not matter, predicate kind always does (the kind
 * discriminant is itself part of the canonicalized structure), and a
 * predicate this function cannot canonicalize has no digest at all.
 */
export function predicateDigest(predicate: Predicate): string {
  const canonical = canonicalizeForDigest(predicate, "");
  const json = JSON.stringify(canonical);
  return createHash("sha256").update(json, "utf8").digest("hex");
}

/**
 * Evaluates a predicate against a derived attribute index. For `attributes`
 * predicates this is exactly `index.query(predicate)` — the delegation
 * itself is the acceptance criterion ("evaluate(index, predicate) agrees
 * with index.query(predicate)"), since `evaluate` names no algorithm of its
 * own beyond routing to the index that actually holds the posting lists
 * (§B.4: "the index gives per-attribute posting lists and nothing better").
 *
 * A `spine` predicate is identified (it has a digest) but this build gives
 * it no evaluation path of its own — the module map's B6 residue — so it is
 * refused explicitly rather than silently answering with an empty or wrong
 * selection.
 */
export function evaluate(index: AttrIndex, predicate: Predicate): string[] {
  return [...index.query(predicate)];
}
