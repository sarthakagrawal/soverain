/**
 * `@soverain/dialectic-core` — `experiment.ts`: exact tests for the
 * falsification gate (ADR-0050 §4). Every probability is a rational with
 * BigInt numerator and denominator; nothing here is a float until the caller
 * asks for a decimal rendering, so a p-value compared to alpha is an exact
 * comparison of two rationals and not a rounding accident.
 *
 * {<Fisher's exact test, two-sided by the standard rule: sum the hypergeometric
 * probabilities of every table with the same margins whose probability is at
 * most the observed table's. Exact ties count. The binomial upper tail is
 * P(X >= k | n, p0) with p0 a rational (0.05 is 1/20). These two are the whole
 * of what X1 and X2 pre-registered; a permutation test is the third named
 * test and is a caller-supplied statistic over an exhaustive or seeded
 * enumeration, so it lives with the caller. ^definition ^exact ^why>}
 *
 * {<Alpha is a parameter. `decide` takes it as a rational string ("0.15") and
 * returns FALSIFIED when p < alpha, SURVIVES otherwise, UNDERPOWERED when a
 * min-n the caller declared is not met — an honest third state, since a
 * survival on four observations is not evidence for the incumbent. ^decision
 * ^alpha-is-a-parameter>}
 */

export interface Rational {
  readonly num: bigint;
  readonly den: bigint;
}

function gcd(a: bigint, b: bigint): bigint {
  let x = a < 0n ? -a : a;
  let y = b < 0n ? -b : b;
  while (y !== 0n) [x, y] = [y, x % y];
  return x;
}

export function rational(num: bigint, den: bigint): Rational {
  if (den === 0n) throw new RangeError("zero denominator");
  if (den < 0n) [num, den] = [-num, -den];
  const g = gcd(num, den);
  return g === 0n ? { num: 0n, den: 1n } : { num: num / g, den: den / g };
}

export function add(a: Rational, b: Rational): Rational {
  return rational(a.num * b.den + b.num * a.den, a.den * b.den);
}

export function mul(a: Rational, b: Rational): Rational {
  return rational(a.num * b.num, a.den * b.den);
}

/** a <= b, exactly. */
export function lessOrEqual(a: Rational, b: Rational): boolean {
  return a.num * b.den <= b.num * a.den;
}

/** a < b, exactly. */
export function less(a: Rational, b: Rational): boolean {
  return a.num * b.den < b.num * a.den;
}

/** Parses a finite decimal such as "0.15" or "1/20" into a rational. */
export function parseRational(text: string): Rational {
  const slash = text.indexOf("/");
  if (slash !== -1) return rational(BigInt(text.slice(0, slash).trim()), BigInt(text.slice(slash + 1).trim()));
  const match = /^(-?)(\d+)(?:\.(\d+))?$/u.exec(text.trim());
  if (match === null) throw new RangeError(`not a finite decimal or a fraction: ${text}`);
  const sign = match[1] === "-" ? -1n : 1n;
  const whole = match[2]!;
  const frac = match[3] ?? "";
  return rational(sign * BigInt(whole + frac), 10n ** BigInt(frac.length));
}

/** A decimal rendering to `places` digits, truncated, for reports; never for decisions. */
export function toDecimal(r: Rational, places = 6): string {
  const scale = 10n ** BigInt(places);
  const scaled = (r.num * scale) / r.den;
  const negative = scaled < 0n;
  const digits = (negative ? -scaled : scaled).toString().padStart(places + 1, "0");
  const whole = digits.slice(0, digits.length - places);
  const frac = digits.slice(digits.length - places);
  return `${negative ? "-" : ""}${whole}.${frac}`;
}

export function choose(n: bigint, k: bigint): bigint {
  if (k < 0n || k > n) return 0n;
  let result = 1n;
  const m = k < n - k ? k : n - k;
  for (let i = 1n; i <= m; i += 1n) result = (result * (n - m + i)) / i;
  return result;
}

export interface FisherResult {
  readonly table: readonly [number, number, number, number];
  readonly p: Rational;
  readonly observedProbability: Rational;
  readonly tablesSummed: number;
}

/**
 * Two-sided Fisher exact test on [[a, b], [c, d]] — rows are arms, columns
 * are outcomes (e.g. complied / did not).
 */
export function fisherExact(a: number, b: number, c: number, d: number): FisherResult {
  const A = BigInt(a), B = BigInt(b), C = BigInt(c), D = BigInt(d);
  const r1 = A + B, r2 = C + D, c1 = A + C, n = r1 + r2;
  const total = choose(n, c1);
  const probabilityOf = (x: bigint): Rational => rational(choose(r1, x) * choose(r2, c1 - x), total);
  const observed = probabilityOf(A);
  let sum: Rational = { num: 0n, den: 1n };
  let counted = 0;
  const lo = c1 > r2 ? c1 - r2 : 0n;
  const hi = c1 < r1 ? c1 : r1;
  for (let x = lo; x <= hi; x += 1n) {
    const p = probabilityOf(x);
    if (lessOrEqual(p, observed)) {
      sum = add(sum, p);
      counted += 1;
    }
  }
  return { table: [a, b, c, d], p: sum, observedProbability: observed, tablesSummed: counted };
}

export interface BinomialResult {
  readonly k: number;
  readonly n: number;
  readonly p0: Rational;
  /** P(X >= k | n, p0). */
  readonly p: Rational;
}

export function binomialUpperTail(k: number, n: number, p0: Rational): BinomialResult {
  const N = BigInt(n);
  const q0 = rational(p0.den - p0.num, p0.den);
  let sum: Rational = { num: 0n, den: 1n };
  for (let x = BigInt(k); x <= N; x += 1n) {
    // C(n,x) p0^x q0^(n-x)
    let term: Rational = rational(choose(N, x), 1n);
    term = mul(term, rational(p0.num ** x, p0.den ** x));
    term = mul(term, rational(q0.num ** (N - x), q0.den ** (N - x)));
    sum = add(sum, term);
  }
  return { k, n, p0, p: sum };
}

export type Decision = "FALSIFIED" | "SURVIVES" | "UNDERPOWERED";

export function decide(p: Rational, alpha: Rational, n: number, minN: number): Decision {
  if (n < minN) return "UNDERPOWERED";
  return less(p, alpha) ? "FALSIFIED" : "SURVIVES";
}
