export interface Rational {
  readonly numerator: string;
  readonly denominator: string;
}

function gcd(left: bigint, right: bigint): bigint {
  let a = left < 0n ? -left : left;
  let b = right < 0n ? -right : right;
  while (b !== 0n) {
    const next = a % b;
    a = b;
    b = next;
  }
  return a;
}

export function rational(numerator: bigint | number | string, denominator: bigint | number | string = 1n): Rational {
  let top = BigInt(numerator);
  let bottom = BigInt(denominator);
  if (bottom === 0n) throw new Error("Goodwill rational denominator cannot be zero");
  if (bottom < 0n) {
    top = -top;
    bottom = -bottom;
  }
  const divisor = gcd(top, bottom);
  return Object.freeze({ numerator: String(top / divisor), denominator: String(bottom / divisor) });
}

export function parseRational(value: Rational): Rational {
  if (typeof value !== "object" || value === null) throw new Error("Goodwill rational must be an object");
  if (!/^-?(?:0|[1-9]\d*)$/.test(value.numerator) || !/^(?:[1-9]\d*)$/.test(value.denominator)) {
    throw new Error("Goodwill rational must use canonical integer strings and a positive denominator");
  }
  const normalized = rational(value.numerator, value.denominator);
  if (normalized.numerator !== value.numerator || normalized.denominator !== value.denominator) {
    throw new Error("Goodwill rational must be reduced and sign-normalized");
  }
  return normalized;
}

export function add(left: Rational, right: Rational): Rational {
  const a = parseRational(left);
  const b = parseRational(right);
  return rational(BigInt(a.numerator) * BigInt(b.denominator) + BigInt(b.numerator) * BigInt(a.denominator), BigInt(a.denominator) * BigInt(b.denominator));
}

export function subtract(left: Rational, right: Rational): Rational {
  return add(left, negate(right));
}

export function multiply(left: Rational, right: Rational): Rational {
  const a = parseRational(left);
  const b = parseRational(right);
  return rational(BigInt(a.numerator) * BigInt(b.numerator), BigInt(a.denominator) * BigInt(b.denominator));
}

export function divide(left: Rational, right: Rational): Rational {
  const b = parseRational(right);
  if (b.numerator === "0") throw new Error("Goodwill rational division by zero");
  return multiply(left, rational(b.denominator, b.numerator));
}

export function negate(value: Rational): Rational {
  const parsed = parseRational(value);
  return rational(-BigInt(parsed.numerator), parsed.denominator);
}

export function compare(left: Rational, right: Rational): -1 | 0 | 1 {
  const a = parseRational(left);
  const b = parseRational(right);
  const difference = BigInt(a.numerator) * BigInt(b.denominator) - BigInt(b.numerator) * BigInt(a.denominator);
  return difference < 0n ? -1 : difference > 0n ? 1 : 0;
}

export function minimum(left: Rational, right: Rational): Rational {
  return compare(left, right) <= 0 ? left : right;
}

export function maximum(left: Rational, right: Rational): Rational {
  return compare(left, right) >= 0 ? left : right;
}

export function rationalToNumber(value: Rational): number {
  const parsed = parseRational(value);
  return Number(parsed.numerator) / Number(parsed.denominator);
}

export const ZERO = rational(0);
export const ONE = rational(1);
