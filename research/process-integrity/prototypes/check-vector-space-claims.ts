/**
 * check-vector-space-claims.ts — a SCOPED prototype lint for exactly one
 * demonstrated failure class, written for experiment T7 of the
 * process-integrity research program
 * (research/process-integrity/theories/T7-tacit-invariants-not-machine-checked.rn).
 *
 * It is NOT wired into `renown check`, `renown index`, any hook, or any CI
 * path, and it must not be. It exists to be run by hand against the historical
 * corpus so T7 can report a measured hit rate, per the theory's
 * "## Proposed fix (if confirmed)" section: "Do not build a general 'math
 * checker'; scope to the one demonstrated failure class and report the hit
 * rate honestly, including false positives/negatives."
 *
 * THE INVARIANT IT ENCODES, in the normative spec's own words
 * (specs/normative/renown-spec-1.0.md §8, "Interpretation layer"):
 *
 *   §8.1  The level-0 names of a sequence form a finite multiset in the free
 *         commutative monoid M(A) on the atomic tag names A; counting gives
 *         bag(v) ∈ ℕ^(A) ⊆ ℝ^(A). "The empty bag is the origin after embedding
 *         in the real coordinate space; each name atom supplies one formal
 *         basis coordinate."  → the space is over NAMES.
 *   §8.2  A caller may choose E : A → ℝ^d and extend it linearly. E is defined
 *         on A — the names — never on modifier values.
 *   §8.3  "A modifier does not automatically become a vector coefficient." A
 *         caller wanting a weighted vector supplies ω : occurrence → ℝ, and
 *         then x(v) = Σ_r ω(r) e_name(r).  → scalars are WEIGHTS.
 *   §8.4  A consumer needing tag-space structure interprets the free tree
 *         algebra T ≅ A × (1 + Mod) × List(T), whose constructors determine a
 *         unique recursive fold.  → nesting generates the INDEX.
 *
 * Composing §8.1 with §8.4 and taking §8.3's ω as the identity on stored
 * decimals is the free real vector space on rag PATHS, with the stored decimal
 * as the coordinate — the construction that
 * proposals/words-are-vector-spaces.rn (branch docs/words-are-vector-spaces,
 * 004e852) arrived at, and the object the two earlier proposals were reaching
 * for and did not assemble.
 *
 * THE FAILURE CLASS. Every wrong turn in that six-week history has one shape:
 * the vector-space question is predicated of a SCALE TYPE (a per-axis reading
 * rule, §5.2) or of a scale's VALUE SET, rather than of the free space the
 * names and the nesting already generate. Once the question is asked of the
 * wrong object, every downstream answer is wrong in a way no consistency lint
 * can see, because nothing in the prose is contradicted — which is exactly
 * T7's prediction P2.
 *
 * Usage:
 *   bun run research/process-integrity/prototypes/check-vector-space-claims.ts <file.rn|file.md>...
 *   bun run research/process-integrity/prototypes/check-vector-space-claims.ts --json <file>...
 *
 * Exit 0 = no findings; exit 1 = findings; exit 2 = usage error.
 */

type Finding = {
  file: string;
  line: number;
  rule: "V1" | "V2" | "V3" | "V4" | "V5" | "V6";
  span: string;
  message: string;
};

/** The seven declared scale types of §5.2, plus `vector-space` as an ask. */
const SCALE_TYPES =
  /\b(nominal-numeric|ordered-identifier|nominal|ordinal|interval|ratio|probability|log-odds|vector-space)\b/i;

/** A vector-space predicate: the question being ASKED of something. */
const VS_PREDICATE =
  /(vector[- ]space|ℝ-vector|real vector space|is a vector space|are vector spaces)/i;

/**
 * A path anchor: the span has located the space where §8.1 and §8.4 put it.
 * A span carrying any of these is asking the right question and is not
 * flagged by V1.
 */
const PATH_ANCHOR =
  /(rag path|rag-path|over paths|on paths|path basis|path-indexed|path index|ℝ\^\(P\)|§ ?8\.4|§ ?8\.1|free commutative monoid|tree algebra|free vector space on|per-axis reading rule|meta-tree path|one dimension per)/i;

/** A frame/commensurability construct offered as what MAKES a vector space. */
const FRAME_TERM = /\bframe\b/i;
const COMMENSURABLE = /(commensurab|componentwise|one unit|one scale type across)/i;

/** §8.2's embedding, and whether the span applies it to values or to names. */
const EMBEDDING_TERM = /(§ ?8\.2|\bE#|\bembedding\b|extends? (uniquely and )?linearly)/i;
const VALUE_TERM = /\b(modifier values?|the numbers|numeric values?|to values)\b/i;
const NAME_TERM = /\b(names?|atoms?|basis symbol)\b/i;

/** A new scale type whose domain is a vector space. */
const RN_DOMAIN = /(ℝ\^?[nⁿ]|ℝⁿ|\bR\^n\b|domain\s*[:=]?\s*ℝ)/;
const SCALE_PROPOSAL = /(scale type|eighth scale|new scale|scale\s*[:=]\s*)/i;

/**
 * A chart (log, logit, a re-expression of stored values) offered as the thing
 * that PRODUCES the space — the "transcendence gap" form of the same category
 * error, one level downstream of V1.
 */
const CHART_TERM = /\b(log|logit|logarithm|transform|chart|re-?expression)\b/i;
const STORABILITY_TERM =
  /(storable|stored value|finite decimal|ℤ\[1\/10\]|modifier value|written back|never be written)/i;

/**
 * MENTION, not USE. A span that is disposing of a claim — withdrawing it,
 * quoting it in a disposition table, or writing the replacement text for it —
 * is talking ABOUT the failure class, not committing it. The corpus already
 * keeps this distinction by hand (reviews/design-exploration-critique.rn: "every
 * rag name it discusses is in backticks so that a document about a vocabulary
 * does not silently become a document written in it"). Suppressed by default;
 * `--no-mention-filter` reports the unsuppressed set.
 */
const MENTION =
  /(withdraw|withdrawn|supersed|refut|REFUTED|UNSUPPORTED|CONFIRMED|corrected|correction|the old §|Replace ["“]|errata|disposition|conclusion kept|re-scoped|reconciled|not the construction|half kept|stands, re-verified|kept, re-placed|this document does to the two earlier|^\|\s*\d+\s*\|)/;

/** Document-level: did the author open the interpretation layer at all? */
const CITES = {
  s81: /§ ?8\.1/,
  s83: /§ ?8\.3/,
  s84: /§ ?8\.4/,
};

/**
 * Spans. A markdown table row is its own span (the frames document's §7.1
 * verdict table is a row-per-scale-type table, and the error is per row); a
 * renown sequence or paragraph is a maximal run of non-blank, non-table lines.
 * This is deliberately crude: the rule must be reproducible by anyone with the
 * file and this source, and must not depend on a parse of a document that may
 * not parse.
 */
function spansOf(text: string): { line: number; text: string }[] {
  const lines = text.split("\n");
  const out: { line: number; text: string }[] = [];
  let buf: string[] = [];
  let start = 1;
  const flush = () => {
    if (buf.length > 0) out.push({ line: start, text: buf.join(" ") });
    buf = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]!;
    const l = raw.trim();
    if (l.startsWith("|")) {
      flush();
      out.push({ line: i + 1, text: l });
      start = i + 2;
      continue;
    }
    if (l === "") {
      flush();
      start = i + 2;
      continue;
    }
    if (buf.length === 0) start = i + 1;
    buf.push(l);
  }
  flush();
  return out;
}

function checkFile(file: string, text: string, mentionFilter: boolean): Finding[] {
  const findings: Finding[] = [];
  const excerpt = (s: string) => (s.length > 140 ? s.slice(0, 137) + "..." : s);

  for (const { line, text: span } of spansOf(text)) {
    if (mentionFilter && MENTION.test(span)) continue;
    // V1 — the vector-space question predicated of a scale type.
    if (SCALE_TYPES.test(span) && VS_PREDICATE.test(span) && !PATH_ANCHOR.test(span)) {
      findings.push({
        file,
        line,
        rule: "V1",
        span: excerpt(span),
        message:
          "a vector-space verdict predicated of a SCALE TYPE. §5.2's scale types are per-axis reading rules; §8.1 puts the space over the NAME atoms and §8.4's tree algebra generates the index. The space is not a property any axis can carry, so no scale type can be, fail to be, or be pushed toward one. Ask instead what space the rag paths generate.",
      });
    }

    // V2 — a commensurable frame offered as the precondition for the space.
    if (FRAME_TERM.test(span) && COMMENSURABLE.test(span) && VS_PREDICATE.test(span)) {
      findings.push({
        file,
        line,
        rule: "V2",
        span: excerpt(span),
        message:
          "a commensurable frame offered as what makes a vector space. §8.1's construction is FREE: distinct names are independent by fiat and the empty bag is the origin, so no commensurability declaration is needed for the space to exist. One scale type across coordinates and one unit are obligations of an INNER PRODUCT, not of a vector space.",
      });
    }

    // V3 — §8.2's embedding applied to modifier values rather than to names.
    if (EMBEDDING_TERM.test(span) && VALUE_TERM.test(span) && !NAME_TERM.test(span)) {
      findings.push({
        file,
        line,
        rule: "V3",
        span: excerpt(span),
        message:
          "§8.2's embedding applied to modifier VALUES. E is defined on A, the atomic names. §8.3 is explicit that 'a modifier does not automatically become a vector coefficient': a stored decimal enters as a weight under a caller-declared ω, never as a basis coordinate.",
      });
    }

    // V4 — a new scale type whose domain is a vector space.
    if (SCALE_PROPOSAL.test(span) && RN_DOMAIN.test(span) && /vector/i.test(span)) {
      findings.push({
        file,
        line,
        rule: "V4",
        span: excerpt(span),
        message:
          "a scale type proposed with a vector-space domain. ℝ^(P) arises from the PATH index of §8.4, not from a scale; the cheaper alternative — decompose into several single-dimension rags — already is the construction.",
      });
    }

    // V6 — the space reached only through a chart on stored values.
    if (
      VS_PREDICATE.test(span) &&
      CHART_TERM.test(span) &&
      STORABILITY_TERM.test(span) &&
      !PATH_ANCHOR.test(span)
    ) {
      findings.push({
        file,
        line,
        rule: "V6",
        span: excerpt(span),
        message:
          "the vector space presented as reachable only through a chart on stored values. §8.1's space needs no chart at all: names are basis coordinates by construction and §8.3 admits the stored decimal as a weight ω. Non-closure of ℤ[1/10] under log or logit is a fact about ONE per-axis reading rule, not a gap between the storable values and the space.",
      });
    }
  }

  // V5 — document level: vector-space claims made without opening §8.
  const predicateHits = (text.match(new RegExp(VS_PREDICATE.source, "gi")) ?? []).length;
  if (predicateHits >= 2) {
    const missing = Object.entries(CITES)
      .filter(([, re]) => !re.test(text))
      .map(([k]) => k.replace("s8", "§8."));
    if (missing.length > 0) {
      findings.push({
        file,
        line: 1,
        rule: "V5",
        span: `${predicateHits} vector-space predicates in this document`,
        message: `the interpretation layer was not opened: this document makes ${predicateHits} vector-space claims about renown and never cites ${missing.join(", ")}. §8.1 is the space, §8.3 is where the numbers enter as weights, §8.4 is where nesting generates the index. §5 alone cannot answer a question about the space.`,
      });
    }
  }

  return findings;
}

const argv = process.argv.slice(2);
const json = argv.includes("--json");
const mentionFilter = !argv.includes("--no-mention-filter");
const files = argv.filter((a) => !a.startsWith("--"));
if (files.length === 0) {
  console.error(
    "usage: bun run research/process-integrity/prototypes/check-vector-space-claims.ts [--json] <file>...",
  );
  process.exit(2);
}

const all: Finding[] = [];
for (const f of files) {
  const text = await Bun.file(f).text();
  all.push(...checkFile(f, text, mentionFilter));
}

if (json) {
  console.log(JSON.stringify({ ok: all.length === 0, findings: all }, null, 2));
} else {
  for (const f of all) {
    console.log(`${f.file}:${f.line}  ${f.rule}  ${f.span}`);
    console.log(`    → ${f.message}\n`);
  }
  console.log(`${all.length} finding(s) in ${files.length} file(s)`);
}
process.exit(all.length === 0 ? 0 : 1);
