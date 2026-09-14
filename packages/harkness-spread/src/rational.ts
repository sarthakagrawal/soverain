/**
 * {<Exact arithmetic for the two channels whose numbers are ratios of counts.
 * A weighted Hamming distance is an integer over an integer and a fraction of
 * disagreeing observations is an integer over an integer; both are therefore
 * computed and COMPARED exactly, so a published comparison never turns on a
 * float's last bit. ^module ^exact ^rational>}
 *
 * {<The repository already does this twice — `packages/renown-recall/src/recall.ts`
 * carries Damerau-Levenshtein and IDF weighting in exact rationals so results
 * replay byte for byte, and `renown-core` normalizes scalars as exact rationals.
 * This module is the same discipline, local to this package rather than reaching
 * across a project boundary into `fleet/src/will/rational.ts`, because a package
 * that imports a relative path out of its own rootDir cannot be built as a
 * composite project. ^origin ^why-local>}
 *
 * {<One channel cannot be exact: `ragBag` ends in a cosine over float64
 * accumulators inside `@soverain/renown-embed`. The bridge is
 * `fromFloat`, which is LOSSLESS — every finite float64 IS a dyadic rational —
 * followed by `quantize`, which rounds that exact value to a fixed number of
 * decimal digits. Everything downstream of the quantization is exact, so the
 * float's last bit can move the ninth decimal and nothing else. ^bridge ^lossless>}
 */

export interface Rational {
  readonly numerator: bigint;
  /** {<Always positive; sign lives in the numerator. ^invariant>} */
  readonly denominator: bigint;
}

function gcd(a: bigint, b: bigint): bigint {
  let x = a < 0n ? -a : a;
  let y = b < 0n ? -b : b;
  while (y !== 0n) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x;
}

/** {<Reduced to lowest terms with a positive denominator, so equal values have one representation. ^function ^canonical>} */
export function rational(numerator: bigint | number, denominator: bigint | number = 1n): Rational {
  let n = BigInt(numerator);
  let d = BigInt(denominator);
  if (d === 0n) throw new RangeError("a rational with denominator zero is not a number");
  if (d < 0n) {
    n = -n;
    d = -d;
  }
  if (n === 0n) return { numerator: 0n, denominator: 1n };
  const g = gcd(n, d);
  return { numerator: n / g, denominator: d / g };
}

export const ZERO: Rational = rational(0n);
export const ONE: Rational = rational(1n);

export function compareRational(left: Rational, right: Rational): -1 | 0 | 1 {
  const l = left.numerator * right.denominator;
  const r = right.numerator * left.denominator;
  return l < r ? -1 : l > r ? 1 : 0;
}

export function subtractRational(left: Rational, right: Rational): Rational {
  return rational(
    left.numerator * right.denominator - right.numerator * left.denominator,
    left.denominator * right.denominator,
  );
}

/**
 * {<A finite float64 is exactly a dyadic rational, and this recovers it without
 * loss: peel the sign, walk the value into [1,2) by halving or doubling —
 * operations that are themselves exact in binary — and read the 52 fraction bits
 * off the IEEE754 layout. No decimal string is involved, so no rounding happens
 * here. ^function ^lossless ^ieee754>}
 */
export function fromFloat(value: number): Rational {
  if (!Number.isFinite(value)) throw new RangeError(`not a finite float: ${String(value)}`);
  if (value === 0) return ZERO;
  const buffer = new DataView(new ArrayBuffer(8));
  buffer.setFloat64(0, value);
  const hi = buffer.getUint32(0);
  const lo = buffer.getUint32(4);
  const sign = (hi & 0x80000000) === 0 ? 1n : -1n;
  const exponent = (hi >>> 20) & 0x7ff;
  const fraction = ((BigInt(hi) & 0xfffffn) << 32n) | BigInt(lo);
  // Subnormal: value = fraction * 2^-1074. Normal: value = (2^52 + fraction) * 2^(e-1075).
  const mantissa = exponent === 0 ? fraction : (1n << 52n) | fraction;
  const shift = exponent === 0 ? -1074 : exponent - 1075;
  const magnitude = shift >= 0 ? rational(mantissa << BigInt(shift), 1n) : rational(mantissa, 1n << BigInt(-shift));
  return rational(sign * magnitude.numerator, magnitude.denominator);
}

/**
 * {<Round to `digits` decimal places, half away from zero, exactly. This is the
 * only place a value loses information, and it loses it in a stated, replayable
 * way: the published number is a multiple of 10^-digits and two runs on
 * different machines agree on it as long as they agree to within half of that
 * last digit. ^function ^quantize ^stated-loss>}
 */
export function quantize(value: Rational, digits: number): Rational {
  if (!Number.isInteger(digits) || digits < 0) throw new RangeError("digits must be a non-negative integer");
  const scale = 10n ** BigInt(digits);
  const scaled = value.numerator * scale;
  const d = value.denominator;
  const negative = scaled < 0n;
  const absolute = negative ? -scaled : scaled;
  const floor = absolute / d;
  const remainder = absolute % d;
  const rounded = remainder * 2n >= d ? floor + 1n : floor;
  return rational(negative ? -rounded : rounded, scale);
}

function bitLength(value: bigint): number {
  return value === 0n ? 0 : value.toString(2).length;
}

/** {<Multiply by a power of two in steps a double can hold, so an extreme exponent underflows gradually instead of to zero in one jump. ^function>} */
function scaleByPowerOfTwo(value: number, exponent: number): number {
  let out = value;
  let remaining = exponent;
  while (remaining > 1000) {
    out *= 2 ** 1000;
    remaining -= 1000;
  }
  while (remaining < -1000) {
    out *= 2 ** -1000;
    remaining += 1000;
  }
  return out * 2 ** remaining;
}

/**
 * {<The float a report publishes, after the exact value has already decided
 * everything. `Number(n) / Number(d)` is wrong here — a denominator past 2^1024
 * becomes Infinity and the quotient collapses to zero — so the quotient is taken
 * in bigint at 54 bits and then scaled by a power of two. The last bit can
 * double-round; nothing in this package compares published floats, so it cannot
 * change a verdict. ^function ^float-is-output-only>}
 */
export function toFloat(value: Rational): number {
  if (value.numerator === 0n) return 0;
  const negative = value.numerator < 0n;
  const n = negative ? -value.numerator : value.numerator;
  const d = value.denominator;
  const shift = 54 + bitLength(d) - bitLength(n);
  const quotient = shift >= 0 ? (n << BigInt(shift)) / d : n / (d << BigInt(-shift));
  const magnitude = scaleByPowerOfTwo(Number(quotient), -shift);
  return negative ? -magnitude : magnitude;
}

/** {<`a/b` as a canonical decimal string, for digests and for witnesses that must not drift. ^function>} */
export function toDecimalString(value: Rational, digits: number): string {
  const q = quantize(value, digits);
  const scale = 10n ** BigInt(digits);
  const negative = q.numerator < 0n;
  const scaled = ((negative ? -q.numerator : q.numerator) * scale) / q.denominator;
  const whole = scaled / scale;
  const frac = scaled % scale;
  const sign = negative ? "-" : "";
  if (digits === 0) return `${sign}${whole.toString()}`;
  return `${sign}${whole.toString()}.${frac.toString().padStart(digits, "0")}`;
}

/** {<The published floor, read exactly rather than through a float literal. ^function ^floor>} */
export function floorAsRational(floor: number): Rational {
  return fromFloat(floor);
}

/**
 * {<Whether an exact distance clears an exact floor. The protocol's
 * `channelMet` does this comparison in floats over the published number; this
 * does it over the value the published number was rounded from, and the two are
 * asserted to agree in the suite. ^function ^met>}
 */
export function meetsFloor(distance: Rational, floor: Rational): boolean {
  return compareRational(distance, floor) >= 0;
}
