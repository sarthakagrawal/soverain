/**
 * `@soverain/renown-core` -- exact-mode canonicalization.
 *
 * Contract: specs/contracts/m1-interfaces.md S1.5 (collapse rules, `exactKey`
 * rendering) and S1.9.1 (canonical decimal payloads). Normative:
 * specs/normative/renown-spec-1.0.md S6.4 (the exact selector), S10.2 G4-G5;
 * CONFLICTS.md #3 (exact mode is registry-blind).
 *
 * Exact mode is a *syntactic* equality: it never consults a declaration
 * environment, so two modifiers that a registry could prove co-denoting stay
 * distinct here. This is the documented intensionality of S6.4 -- on an
 * integer-declared tag `[0,1)` is still !== `[0]`.
 *
 * Pure module: no IO of any kind.
 */
import { compareDecimal, type Modifier, type RagName } from "./types.js";

/**
 * The syntax-level collapses of S1.5, applied blind to any registry:
 *
 *   - a closed degenerate interval `[x,x]` -> the scalar `x`;
 *   - a singleton set `{x}` -> the scalar `x`;
 *   - everything else unchanged, openness flags included.
 *
 * Sets arrive sorted and deduplicated from `parseRagLexeme`, so no reordering
 * happens here. Idempotent: every result is a scalar, a non-degenerate
 * interval, or a set of two or more members, none of which collapse further.
 */
export function canonicalizeModifier(m: Modifier): Modifier {
  switch (m.kind) {
    case "scalar":
      return m;

    case "interval":
      // Only a *closed* degenerate interval is scalar sugar; a half-open one
      // denotes nothing and never reaches this module (S3.3 rejects it).
      return m.lowerClosed && m.upperClosed && compareDecimal(m.lower, m.upper) === 0
        ? { kind: "scalar", value: m.lower }
        : m;

    case "set": {
      const only = m.values[0];
      return m.values.length === 1 && only !== undefined
        ? { kind: "scalar", value: only }
        : m;
    }
  }
}

/**
 * The canonical spelling of an already-canonicalized modifier: `[v]`, one of
 * the four interval bracketings, or `{v1,v2,...}`. No spaces anywhere.
 *
 * Injective over canonicalized modifiers -- a scalar payload holds no comma, a
 * surviving interval always writes two, and sets alone wear braces -- which is
 * what lets `exactKey` and `exactEquals` agree exactly.
 */
function renderModifier(m: Modifier): string {
  switch (m.kind) {
    case "scalar":
      return `[${m.value}]`;

    case "interval": {
      const open = m.lowerClosed ? "[" : "(";
      const close = m.upperClosed ? "]" : ")";
      return `${open}${m.lower},${m.upper}${close}`;
    }

    case "set":
      return `{${m.values.join(",")}}`;
  }
}

/**
 * kappa-equality (S6.4): identity of canonical *form*, not of denotation.
 *
 * `null === null` -- two bare tags carry the same key -- while `null !== m` for
 * every modifier. Payloads are canonical decimals, whose exact identity is
 * string equality, so the rendered forms decide it.
 */
export function exactEquals(a: Modifier | null, b: Modifier | null): boolean {
  if (a === null || b === null) return a === b;
  return renderModifier(canonicalizeModifier(a)) === renderModifier(canonicalizeModifier(b));
}

/**
 * The exact-mode hash key: `name` * `name[v]` * `name[l,u]` / `name[l,u)` /
 * `name(l,u]` / `name(l,u)` * `name{v1,v2,...}`.
 *
 * Two keys are equal exactly when `exactEquals` holds of their modifiers, so
 * grouping by this string implements the exact selector directly.
 */
export function exactKey(name: RagName, modifier: Modifier | null): string {
  if (modifier === null) return name;
  return `${name}${renderModifier(canonicalizeModifier(modifier))}`;
}
