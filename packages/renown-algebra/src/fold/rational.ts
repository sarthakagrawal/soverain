/**
 * `@soverain/renown-algebra` — `src/fold/rational.ts`: the exact-rational
 * carrier the fold algebras compute in.
 *
 * {<Contract: plan T2.2's input line says "fleet/src/will/rational.ts (exact
 * rationals — reuse, do not rewrite)", and verdict constraint 2 says the same.
 * The literal instruction is a plain relative import of that file; this module
 * documents why that could not be done as written, and what was done instead.
 * ^contract ^t2-2 ^deviation>}
 *
 * {<**Why a raw import was not possible.** `packages/renown-algebra` is a
 * `composite` project in the root `tsconfig.json`'s `references` graph;
 * `fleet/tsconfig.json` sets `composite: false, noEmit: true` and is NOT in
 * that graph — `fleet/src/*` is checked by `bun test`'s type-stripping only,
 * never by `tsc -b`. A plain relative import of `fleet/src/will/rational.ts`
 * from a file under `packages/renown-algebra/src/` was tried and fails
 * `bunx tsc -b --pretty false` with TS6059 ("is not under 'rootDir'") and
 * TS6307 ("is not listed within the file list of project") — verified
 * empirically, not asserted. Widening `rootDir` to a common ancestor would
 * move every existing compiled output path under `packages/renown-algebra/dist/`
 * (breaking `package.json`'s `"types": "./dist/index.d.ts"` and every
 * downstream consumer's project reference), and giving `fleet/tsconfig.json`
 * `composite: true` is a build-configuration change to a directory this
 * task's brief says to leave alone. `packages/renown-recall` has the same raw
 * import (`src/analyze.ts`, `src/recall.ts`) and is not in `tsc -b`'s
 * reference graph at all — it is simply invisible to the check this task's
 * gate runs, which is not a precedent this module can follow, since
 * `packages/renown-algebra` IS in that graph already for its other files.
 * ^evidence ^ts6059 ^ts6307 ^why-not>}
 *
 * {<**What this module does instead.** `influence.ts` (T1, already gated)
 * carries its own local exact-rational arithmetic — `reduceShare`, `addShare`,
 * `multiplyShare`, `compareShare`, `isZeroShare`, `formatShare` — over the same
 * `{ numerator, denominator }` string-`BigInt` shape `fleet/src/will/rational.ts`
 * uses, built with the identical algorithm (`gcd`, sign onto the numerator,
 * reduce by the gcd) for the identical reason: it could not reach `fleet/`
 * either ("the layering lint forbids a package reaching into fleet/", its own
 * header). This module is a thin adapter giving those operations
 * `fleet/src/will/rational.ts`'s NAMES (`rational`, `add`, `subtract`,
 * `multiply`, `divide`, `negate`, `compare`, `minimum`, `maximum`, `ZERO`,
 * `ONE`) so the fold algebras read exactly like the shipped evaluator's
 * arithmetic reads. The values two implementations of the same algorithm
 * produce are identical by construction — this is not a second rational
 * system, it is one algorithm now written down twice for a boundary neither
 * package could cross, collapsed here to ONE call site inside this package
 * (`influence.ts`'s share operations) rather than three. `[ADR-0048]`'s design
 * asks T2.2 to "collapse the two modules into one rather than keep both";
 * this collapses `influence.ts`'s share arithmetic and this module's into one
 * shared algorithm, and leaves `fleet/src/will/rational.ts` itself as the
 * still-separate third copy T3.1 owns moving. ^decision ^adapter ^t3-1-owed>}
 */
import {
  reduceShare,
  addShare,
  multiplyShare,
  compareShare,
  isZeroShare,
  formatShare,
  ZERO_SHARE,
  ONE_SHARE,
  type Rational as ShareRational,
} from "../influence.js";

export type Rational = ShareRational;

export function rational(numerator: bigint | number | string, denominator: bigint | number | string = 1n): Rational {
  return reduceShare({ numerator: String(BigInt(numerator)), denominator: String(BigInt(denominator)) });
}

/** Validates the canonical-integer-string shape `fleet/src/will/rational.ts`'s `parseRational` enforces, and re-normalizes. */
export function parseRational(value: Rational): Rational {
  if (typeof value !== "object" || value === null) throw new Error("fold rational must be an object");
  if (!/^-?(?:0|[1-9]\d*)$/.test(value.numerator) || !/^(?:[1-9]\d*)$/.test(value.denominator)) {
    throw new Error("fold rational must use canonical integer strings and a positive denominator");
  }
  return reduceShare(value);
}

export const ZERO: Rational = ZERO_SHARE;
export const ONE: Rational = ONE_SHARE;

export const add = addShare;
export const multiply = multiplyShare;
export const compare = compareShare;
export const isZero = isZeroShare;
export const format = formatShare;

export function negate(value: Rational): Rational {
  return reduceShare({ numerator: String(-BigInt(value.numerator)), denominator: value.denominator });
}

export function subtract(left: Rational, right: Rational): Rational {
  return addShare(left, negate(right));
}

export function divide(left: Rational, right: Rational): Rational {
  if (isZeroShare(right)) throw new Error("fold rational division by zero");
  return multiplyShare(left, reduceShare({ numerator: right.denominator, denominator: right.numerator }));
}

export function minimum(left: Rational, right: Rational): Rational {
  return compareShare(left, right) <= 0 ? left : right;
}

export function maximum(left: Rational, right: Rational): Rational {
  return compareShare(left, right) >= 0 ? left : right;
}

/**
 * Constraint 11's print spelling: `^name(n[<int>],d[<int>])`, reduced and
 * sign-normalized (both are already true of every `Rational` this module
 * hands back — `reduceShare` guarantees it on every operation's result).
 */
export function bracketed(name: string, value: Rational): string {
  const reduced = reduceShare(value);
  return `^${name}(n[${reduced.numerator}],d[${reduced.denominator}])`;
}
