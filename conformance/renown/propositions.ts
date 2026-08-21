/**
 * `@soverain/conformance` — the renown proposition suite's generators and
 * checkers.
 *
 * Contract: specs/contracts/m1-interfaces.md §5.3 (this module owns the three
 * renown fixture export lines in `conformance/fixtures.ts`; Prop 6 ships at M1
 * only as its degenerate empty-environment instance) and §4.1 (RN001 vs
 * RN008). Normative: specs/normative/renown-spec-1.0.md §10.2 named guarantees
 * — G1 (Prop 1), G2 (Prop 2), G3 (Prop 3), G6 (Prop 5), G8 (Prop 6 degenerate),
 * G7 (Prop 7) — and §13.2 (the contrastive teaching set, carried by the
 * fixture). architecture.rn Discrepancy 3 pins the Prop 6 degeneracy.
 * Source lineage: renown-mathematical-review.rn Props 1–7 (provenance only;
 * behavior is anchored to the spec sections above).
 *
 * Every checker returns `null` when its proposition holds and a
 * human-readable counterexample otherwise, so a failing property test reports
 * *why* rather than just `false`.
 *
 * `@soverain/renown-core` has no `src/index.ts` yet, so the modules are reached
 * by relative path. This module reads no files; the `node:fs` reads sanctioned
 * for conformance live in the test suite.
 */
import fc from "fast-check";
import { parseDocument, type ParseOutcome } from "../../packages/renown-core/src/parse.ts";
import { markdownProfile } from "../../packages/renown-core/src/tokens.ts";
import { fullTags, metaTree, writtenTags, validateGraph } from "../../packages/renown-core/src/graph.ts";
import { exactKey } from "../../packages/renown-core/src/canonical.ts";
import {
  ragNamePattern,
  type DocumentId,
  type Modifier,
  type RagId,
  type RagName,
  type RenownGraph,
  type SequenceId,
} from "../../packages/renown-core/src/types.ts";

// ─── Parsing ─────────────────────────────────────────────────────────────────

const DOCUMENT_ID = "prop.md" as DocumentId;

function parse(source: string): ParseOutcome {
  return parseDocument(source, { documentId: DOCUMENT_ID, profile: markdownProfile });
}

/** The text sequences of a graph — rags and virtual roots excluded (I13). */
interface TextSequence {
  readonly id: SequenceId;
  /** The containing text sequence, or `null` when the parent is virtual. */
  readonly parent: SequenceId | null;
  readonly startByte: number;
  readonly endByte: number;
}

function textSequences(graph: RenownGraph): readonly TextSequence[] {
  const ids = new Set<SequenceId>();
  for (const [id, record] of graph.sequences) {
    if (record.virtualKind !== null || record.span === null) continue;
    if (graph.ragIds.has(id as RagId)) continue;
    ids.add(id);
  }

  const nodes: TextSequence[] = [];
  for (const id of ids) {
    const record = graph.sequences.get(id);
    if (record === undefined || record.span === null) continue;
    const parent = record.sequence[0];
    nodes.push({
      id,
      parent: parent !== null && ids.has(parent) ? parent : null,
      startByte: record.span.startByte,
      endByte: record.span.endByte,
    });
  }
  return nodes.sort((a, b) => a.startByte - b.startByte);
}

function childrenOf(nodes: readonly TextSequence[]): ReadonlyMap<SequenceId, readonly SequenceId[]> {
  const children = new Map<SequenceId, SequenceId[]>();
  for (const node of nodes) {
    if (node.parent === null) continue;
    const siblings = children.get(node.parent);
    if (siblings === undefined) children.set(node.parent, [node.id]);
    else siblings.push(node.id);
  }
  return children;
}

/** The parsed graph, or the diagnostic summary that explains the refusal. */
function graphOf(source: string, label: string): RenownGraph | string {
  const outcome = parse(source);
  if (!outcome.ok) {
    const codes = outcome.diagnostics.map((d) => d.code).join(", ");
    return `${label} does not parse (${codes}): ${JSON.stringify(source)}`;
  }
  return outcome.graph;
}

// ─── Multisets over occurrences ──────────────────────────────────────────────

function occurrenceCounts(occurrences: readonly RagId[]): ReadonlyMap<RagId, number> {
  const counts = new Map<RagId, number>();
  for (const occurrence of occurrences) {
    counts.set(occurrence, (counts.get(occurrence) ?? 0) + 1);
  }
  return counts;
}

function describeCounts(counts: ReadonlyMap<RagId, number>): string {
  return `{${[...counts.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([id, n]) => `${id}×${String(n)}`)
    .join(", ")}}`;
}

/** `null` when the two multisets agree, else the first disagreeing key. */
function firstDifference(
  left: ReadonlyMap<RagId, number>,
  right: ReadonlyMap<RagId, number>,
): RagId | null {
  for (const [id, count] of left) {
    if ((right.get(id) ?? 0) !== count) return id;
  }
  for (const [id, count] of right) {
    if ((left.get(id) ?? 0) !== count) return id;
  }
  return null;
}

// ─── Generators (§5.3) ───────────────────────────────────────────────────────

/**
 * Names that stay atomic under maximal munch next to every modifier spelling
 * below: none ends in a digit run, so `poetic-rhythm5` still lexes as the name
 * `poetic-rhythm` carrying the bare integer `5` (§3.3 rule 1, I9).
 */
const NAMES: readonly string[] = [
  "deadpan",
  "posh",
  "wink",
  "punchline",
  "confidence",
  "evidence",
  "poetic-rhythm",
  "buyers_regret",
];

/**
 * Scalars, all four interval bracketings, sets, and the co-denoting family
 * `5` · `[5]` · `[5,5]` · `{5}` — the bare-integer and closed-singleton sugars
 * of §1.1 plus the singleton-set collapse of §1.5, so κ-equality is exercised
 * on spellings that must agree and on neighbours that must not (`{4,5}` vs
 * `[4,5]`, `[0,1)` vs `[0,1]`).
 */
const MODIFIERS: readonly (string | null)[] = [
  null,
  "5",
  "0",
  "12",
  "[0.7]",
  "[5]",
  "[-1.5]",
  "[5,5]",
  "{5}",
  "[0,1]",
  "[0,1)",
  "(0,1]",
  "(0,1)",
  "[4,5]",
  "{4,5}",
  "{0.5}",
  "{1,2,3}",
];

/** Prose fragments: no active digraph, no caret, no escape, no indentation. */
const WORDS: readonly string[] = [
  "alpha",
  "beta",
  "gamma",
  "a quiet remark",
  "the tale continues",
  "prose",
];

interface MetaNode {
  readonly name: string;
  readonly modifier: string | null;
  readonly children: readonly MetaNode[];
}

type Inline =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "tag"; readonly token: readonly MetaNode[] }
  | { readonly kind: "seq"; readonly items: readonly Inline[] };

const arbName = fc.constantFrom(...NAMES);
const arbModifier = fc.constantFrom(...MODIFIERS);

const arbMetaLeaf: fc.Arbitrary<MetaNode> = fc
  .tuple(arbName, arbModifier)
  .map(([name, modifier]) => ({ name, modifier, children: [] }));

const arbMetaNode: fc.Arbitrary<MetaNode> = fc
  .tuple(arbName, arbModifier, fc.array(arbMetaLeaf, { maxLength: 2 }))
  .map(([name, modifier, children]) => ({ name, modifier, children }));

/** One `^`-token: a comma-separated list of level-0 rags (§3.3 rules 4–5). */
const arbTagToken: fc.Arbitrary<readonly MetaNode[]> = fc.array(arbMetaNode, {
  minLength: 1,
  maxLength: 2,
});

function arbInline(depth: number): fc.Arbitrary<Inline> {
  const text: fc.Arbitrary<Inline> = fc
    .constantFrom(...WORDS)
    .map((value) => ({ kind: "text", text: value }));
  const tag: fc.Arbitrary<Inline> = arbTagToken.map((token) => ({ kind: "tag", token }));
  if (depth <= 0) return fc.oneof(text, tag);

  const nested: fc.Arbitrary<Inline> = fc
    .array(arbInline(depth - 1), { maxLength: 3 })
    .map((items) => ({ kind: "seq", items }));
  return fc.oneof(text, tag, nested);
}

const arbSequenceBlock: fc.Arbitrary<Inline> = fc
  .array(arbInline(2), { minLength: 1, maxLength: 3 })
  .map((items) => ({ kind: "seq", items }));

const arbBlock: fc.Arbitrary<Inline> = fc.oneof(
  fc.constantFrom(...WORDS).map<Inline>((value) => ({ kind: "text", text: value })),
  arbSequenceBlock,
);

/** `keepTrees: false` writes the bare root — name and modifier, no `(…)`. */
function renderMeta(node: MetaNode, keepTrees: boolean): string {
  const head = `${node.name}${node.modifier ?? ""}`;
  if (!keepTrees || node.children.length === 0) return head;
  return `${head}(${node.children.map((child) => renderMeta(child, keepTrees)).join(",")})`;
}

function renderInline(item: Inline, keepTrees: boolean): string {
  switch (item.kind) {
    case "text":
      return item.text;
    case "tag":
      return `^${item.token.map((node) => renderMeta(node, keepTrees)).join(",")}`;
    case "seq":
      return `{<${item.items.map((inner) => renderInline(inner, keepTrees)).join(" ")}>}`;
  }
}

/**
 * Blocks join with a single space and the document ends with one newline, so
 * no line ever carries four spaces of indentation: the generated corpus stays
 * clear of the published divergence set (§1.9.7) and every sample parses.
 */
function renderDocument(blocks: readonly Inline[], keepTrees: boolean): string {
  return `${blocks.map((block) => renderInline(block, keepTrees)).join(" ")}\n`;
}

/**
 * Valid renown documents paired with their meta-tree erasures (G6): `erased`
 * is `source` with every tag tree replaced by its bare root, which is exactly
 * the rewriting Prop 5 asserts leaves written and scope answers alone.
 */
export const arbDocSpec: fc.Arbitrary<{ readonly source: string; readonly erased: string }> =
  fc
    .tuple(
      fc.array(arbBlock, { maxLength: 2 }),
      arbSequenceBlock,
      fc.array(arbBlock, { maxLength: 2 }),
    )
    .map(([before, sequence, after]) => {
      const blocks = [...before, sequence, ...after];
      return { source: renderDocument(blocks, true), erased: renderDocument(blocks, false) };
    });

/**
 * Valid `name+modifier` lexemes — scalars, both interval bracketings, sets,
 * and the bare-integer and closed-singleton sugars (§1.1 modifier semantics).
 */
export const arbModifierLexeme: fc.Arbitrary<string> = fc
  .tuple(
    arbName,
    fc.constantFrom(...MODIFIERS.filter((modifier): modifier is string => modifier !== null)),
  )
  .map(([name, modifier]) => `${name}${modifier}`);

// ─── Prop 1 — G1, canonical scope answers ────────────────────────────────────

/**
 * G1: under full inheritance every selector's matching set is upward-closed in
 * the containment forest, each matching sequence has exactly one maximal
 * matching ancestor, and distinct maximal ancestors have disjoint spans — so
 * scope search has a unique maximal-disjoint answer.
 */
export function checkProp1(source: string): string | null {
  const graph = graphOf(source, "source");
  if (typeof graph === "string") return graph;

  const nodes = textSequences(graph);
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const namesOf = new Map<SequenceId, ReadonlySet<string>>();
  for (const node of nodes) {
    namesOf.set(node.id, new Set(fullTags(graph, node.id).map((pair) => pair.name)));
  }

  const selectors = new Set<string>();
  for (const names of namesOf.values()) for (const name of names) selectors.add(name);

  for (const selector of selectors) {
    const matching = nodes.filter((node) => namesOf.get(node.id)?.has(selector) === true);
    const matchingIds = new Set(matching.map((node) => node.id));

    // Upward closure: a matching sequence's every containing sequence matches.
    for (const node of matching) {
      let parent = node.parent;
      while (parent !== null) {
        if (!matchingIds.has(parent)) {
          return `G1 upward closure fails for \`${selector}\`: \`${node.id}\` matches but its container \`${parent}\` does not`;
        }
        parent = byId.get(parent)?.parent ?? null;
      }
    }

    // Exactly one maximal matching ancestor per matching sequence.
    const maximal = matching.filter(
      (node) => node.parent === null || !matchingIds.has(node.parent),
    );
    const maximalIds = new Set(maximal.map((node) => node.id));
    for (const node of matching) {
      let cursor: TextSequence | undefined = node;
      let seen = 0;
      while (cursor !== undefined) {
        if (maximalIds.has(cursor.id)) seen++;
        cursor = cursor.parent === null ? undefined : byId.get(cursor.parent);
      }
      if (seen !== 1) {
        return `G1 uniqueness fails for \`${selector}\`: \`${node.id}\` has ${String(seen)} maximal matching ancestors, not 1`;
      }
    }

    // Distinct maximal answers occupy disjoint spans (laminarity, I4).
    for (let i = 0; i < maximal.length; i++) {
      for (let j = i + 1; j < maximal.length; j++) {
        const a = maximal[i] as TextSequence;
        const b = maximal[j] as TextSequence;
        if (a.startByte < b.endByte && b.startByte < a.endByte) {
          return `G1 disjointness fails for \`${selector}\`: maximal answers \`${a.id}\` and \`${b.id}\` overlap`;
        }
      }
    }

    // …and together they cover the whole matching set, so the maximal-disjoint
    // answer loses nothing: every match sits under exactly one of them.
    for (const node of matching) {
      const covering = maximal.filter(
        (root) => root.startByte <= node.startByte && node.endByte <= root.endByte,
      );
      if (covering.length !== 1) {
        return `G1 coverage fails for \`${selector}\`: \`${node.id}\` lies under ${String(covering.length)} maximal answers, not 1`;
      }
    }
  }

  return null;
}

// ─── Prop 2 — G2, incremental fold exactness ─────────────────────────────────

/**
 * G2: the on-close recurrence `full(v) = w(v) ⨄ Σ full(child)` equals the
 * multiset sum over all descendant writings — the algorithm is the semantics.
 */
export function checkProp2(source: string): string | null {
  const graph = graphOf(source, "source");
  if (typeof graph === "string") return graph;

  const nodes = textSequences(graph);
  const children = childrenOf(nodes);

  for (const node of nodes) {
    const actual = occurrenceCounts(fullTags(graph, node.id).map((pair) => pair.occurrence));

    const folded: RagId[] = writtenTags(graph, node.id).map((pair) => pair.occurrence);
    for (const child of children.get(node.id) ?? []) {
      for (const pair of fullTags(graph, child)) folded.push(pair.occurrence);
    }
    const expected = occurrenceCounts(folded);

    const differing = firstDifference(actual, expected);
    if (differing !== null) {
      return `G2 fold exactness fails at \`${node.id}\`: full ${describeCounts(actual)} ≠ written ⨄ Σ children ${describeCounts(expected)} (first difference \`${differing}\`)`;
    }
  }

  return null;
}

// ─── Prop 3 — G3, provenance recoverability (Möbius inversion) ───────────────

/**
 * G3: `w(v) = full(v) ∖ ⨄ { full(c) | c a child of v }` — local and full
 * assignments are informationally interdefinable, so provenance is answerable
 * without materializing an inherited/written flag on every cached pair.
 */
export function checkProp3(source: string): string | null {
  const graph = graphOf(source, "source");
  if (typeof graph === "string") return graph;

  const nodes = textSequences(graph);
  const children = childrenOf(nodes);

  for (const node of nodes) {
    const remaining = new Map(occurrenceCounts(fullTags(graph, node.id).map((p) => p.occurrence)));
    for (const child of children.get(node.id) ?? []) {
      for (const pair of fullTags(graph, child)) {
        const left = (remaining.get(pair.occurrence) ?? 0) - 1;
        if (left < 0) {
          return `G3 recovery fails at \`${node.id}\`: child \`${child}\` contributes \`${pair.occurrence}\` more often than full(v) holds it`;
        }
        if (left === 0) remaining.delete(pair.occurrence);
        else remaining.set(pair.occurrence, left);
      }
    }

    const written = occurrenceCounts(writtenTags(graph, node.id).map((pair) => pair.occurrence));
    const differing = firstDifference(remaining, written);
    if (differing !== null) {
      return `G3 recovery fails at \`${node.id}\`: full ∖ ⨄ children ${describeCounts(remaining)} ≠ written ${describeCounts(written)} (first difference \`${differing}\`)`;
    }
  }

  return null;
}

// ─── Prop 5 — G6, meta-tree erasure invariance ───────────────────────────────

/** `name` and its canonical modifier spelling — the answer's observable part. */
function answerKeys(
  pairs: readonly { readonly name: RagName; readonly modifier: Modifier | null }[],
): readonly string[] {
  return pairs.map((pair) => exactKey(pair.name, pair.modifier));
}

/**
 * G6: replacing every tag tree by its bare root leaves written and scope
 * answers unchanged — meta-tags stay in tag space and never enter text
 * inheritance (I8).
 */
export function checkProp5(spec: { readonly source: string; readonly erased: string }): string | null {
  const source = graphOf(spec.source, "source");
  if (typeof source === "string") return source;
  const erased = graphOf(spec.erased, "erased twin");
  if (typeof erased === "string") return erased;

  // The hypothesis first: the twin really is the erasure, i.e. every occurrence
  // it carries is a bare root. Asserting invariance against a twin that still
  // held trees would prove nothing.
  for (const occurrence of erased.ragIds) {
    const tree = metaTree(erased, occurrence);
    if (tree.children.length > 0) {
      return `G6 hypothesis fails: the erased twin still writes a meta-tree on \`${tree.name}\` (\`${occurrence}\`)`;
    }
  }

  const before = textSequences(source);
  const after = textSequences(erased);
  if (before.length !== after.length) {
    return `G6 erasure changes the containment forest: ${String(before.length)} text sequences before, ${String(after.length)} after`;
  }

  for (let index = 0; index < before.length; index++) {
    const left = before[index] as TextSequence;
    const right = after[index] as TextSequence;

    const writtenBefore = answerKeys(writtenTags(source, left.id));
    const writtenAfter = answerKeys(writtenTags(erased, right.id));
    if (writtenBefore.join("|") !== writtenAfter.join("|")) {
      return `G6 fails at text sequence #${String(index)}: written [${writtenBefore.join(", ")}] became [${writtenAfter.join(", ")}]`;
    }

    const fullBefore = answerKeys(fullTags(source, left.id));
    const fullAfter = answerKeys(fullTags(erased, right.id));
    if (fullBefore.join("|") !== fullAfter.join("|")) {
      return `G6 fails at text sequence #${String(index)}: full [${fullBefore.join(", ")}] became [${fullAfter.join(", ")}]`;
    }
  }

  return null;
}

// ─── Prop 6 (degenerate) — G8 with Γ = Γ′ = ∅ ────────────────────────────────

/** A total, order-independent rendering of a graph, for equality by value. */
function graphFingerprint(graph: RenownGraph): string {
  const rows: string[] = [];
  for (const [id, record] of graph.sequences) {
    const [parent, value, rags] = record.sequence;
    const span =
      record.span === null
        ? "-"
        : `${String(record.span.startByte)}:${String(record.span.endByte)}:${String(record.span.startLine)}:${String(record.span.endLine)}`;
    rows.push(
      JSON.stringify([
        id,
        parent,
        value,
        rags,
        span,
        record.virtualKind,
        graph.ragIds.has(id as RagId),
      ]),
    );
  }
  return rows.sort().join("\n");
}

/**
 * G8 at its M1-degenerate instance (architecture.rn Discrepancy 3): with
 * Γ = Γ′ = ∅ the containment `Γ ⊆ Γ′` holds trivially, so the acceptance
 * theorem reduces to "the same corpus is accepted, with the same graph, every
 * time it is compiled". The real monotonicity suite arrives with the M2
 * registry — RN006 cannot fire before it (§4.1).
 */
export function checkProp6Degenerate(source: string): string | null {
  const first = parse(source);
  const second = parse(source);

  if (first.ok !== second.ok) {
    return `G8 degenerate fails: acceptance flipped between two compilations of ${JSON.stringify(source)}`;
  }

  if (!first.ok || !second.ok) {
    const a = first.ok ? [] : first.diagnostics.map((d) => d.code);
    const b = second.ok ? [] : second.diagnostics.map((d) => d.code);
    if (a.join(",") !== b.join(",")) {
      return `G8 degenerate fails: rejection differs between compilations ([${a.join(", ")}] vs [${b.join(", ")}])`;
    }
    return null;
  }

  if (graphFingerprint(first.graph) !== graphFingerprint(second.graph)) {
    return `G8 degenerate fails: two compilations of ${JSON.stringify(source)} yield different graphs`;
  }
  if (first.documentRootId !== second.documentRootId) {
    return `G8 degenerate fails: document root identity is not stable (${first.documentRootId} vs ${second.documentRootId})`;
  }

  const violations = validateGraph(first.graph);
  if (violations.length > 0) {
    return `G8 degenerate fails: an accepted document yields an invalid graph (${violations.map((v) => v.invariant).join(", ")})`;
  }

  return null;
}

// ─── Prop 7 — G7, emission latency (streaming lower bound) ───────────────────

/**
 * G7: scope search cannot decide a candidate before its close. Two valid
 * completions of the same prefix — one writing `name` before the close, one
 * not — must force different scope answers for the sequence that prefix opens.
 */
export function checkProp7(name: string): string | null {
  if (!ragNamePattern.test(name)) {
    return `G7 needs a valid rag name; \`${name}\` is outside the v0.9 atom grammar`;
  }

  const prefix = "{<alpha ";
  const tagged = `${prefix}^${name}>}`;
  const plain = `${prefix}beta>}`;

  const withTag = graphOf(tagged, "tagged completion");
  if (typeof withTag === "string") return withTag;
  const without = graphOf(plain, "untagged completion");
  if (typeof without === "string") return without;

  const outerOf = (graph: RenownGraph): TextSequence | null => textSequences(graph)[0] ?? null;
  const taggedOuter = outerOf(withTag);
  const plainOuter = outerOf(without);
  if (taggedOuter === null || plainOuter === null) {
    return `G7 fails: the prefix ${JSON.stringify(prefix)} opened no text sequence`;
  }

  const taggedNames = fullTags(withTag, taggedOuter.id).map((pair) => pair.name);
  const plainNames = fullTags(without, plainOuter.id).map((pair) => pair.name);

  if (!taggedNames.includes(name as RagName)) {
    return `G7 fails: completion ${JSON.stringify(tagged)} does not answer \`${name}\``;
  }
  if (plainNames.includes(name as RagName)) {
    return `G7 fails: completion ${JSON.stringify(plain)} answers \`${name}\` without writing it`;
  }
  if (!tagged.startsWith(prefix) || !plain.startsWith(prefix)) {
    return `G7 fails: the two completions do not share the prefix ${JSON.stringify(prefix)}`;
  }

  // The other direction of G7: the close is not only necessary, it suffices —
  // written search may emit there, because nothing appended after the close can
  // revise the answer.
  for (const completion of [tagged, plain]) {
    const closed = graphOf(completion, "completion");
    if (typeof closed === "string") return closed;
    const extended = graphOf(`${completion} {<gamma ^punchline>}`, "extended completion");
    if (typeof extended === "string") return extended;

    const outerClosed = textSequences(closed)[0];
    const outerExtended = textSequences(extended)[0];
    if (outerClosed === undefined || outerExtended === undefined) {
      return `G7 fails: ${JSON.stringify(completion)} opened no text sequence`;
    }

    const before = answerKeys(writtenTags(closed, outerClosed.id));
    const after = answerKeys(writtenTags(extended, outerExtended.id));
    if (before.join("|") !== after.join("|")) {
      return `G7 fails: extending ${JSON.stringify(completion)} revised a closed sequence's written answer ([${before.join(", ")}] became [${after.join(", ")}])`;
    }
  }

  return null;
}
