/**
 * `@soverain/renown-core` — written and inherited multisets, meta-trees, and
 * the whole-graph invariant checker.
 *
 * Contract: specs/contracts/m1-interfaces.rn §1.4 (`writtenTags`, `fullTags`,
 * `metaTree`, `occurrenceLexeme`, `validateGraph`) with its pins — text-sequence
 * ids only (a `RagId` or an unknown id throws `RangeError`), virtual roots
 * return `[]` (I13), results ordered ascending by the contributing occurrence's
 * `span.startByte`, duplicates preserved (I12), meta-tags never present (I8).
 * Normative: specs/normative/renown-spec-1.0.md §4 (written vs. inherited tags,
 * pair-only inheritance, meta-trees), §6.3 (inspection), §6.7 (worked example),
 * §10.2 G2/G3/G6; specs/normative/renown-types-1.0.md §7 items 1–10 = GI1–GI10.
 *
 * Pure module: no IO of any kind.
 */
import {
  parseRagLexeme,
  rag as ragTuple,
  type Modifier,
  type ParsedRagLexeme,
  type RagId,
  type RagName,
  type RenownGraph,
  type SequenceId,
  type SequenceRecord,
} from "./types.js";

// ─── Public surface (m1-interfaces §1.4) ─────────────────────────────────────

/** One level-0 tag written directly on a sequence. */
export interface WrittenPair {
  readonly name: RagName;
  readonly modifier: Modifier | null;
  readonly occurrence: RagId;
}

/** A written pair seen from an ancestor, tagged with where it was written. */
export interface InheritedPair extends WrittenPair {
  readonly source: SequenceId;
}

export interface RagTree {
  readonly occurrence: RagId;
  readonly name: RagName;
  readonly modifier: Modifier | null;
  /** Direct meta-tags, written order. */
  readonly children: readonly RagTree[];
}

/** renown-types-1.0 §7 items 1–10, in order. */
export type GraphInvariant =
  | "GI1"
  | "GI2"
  | "GI3"
  | "GI4"
  | "GI5"
  | "GI6"
  | "GI7"
  | "GI8"
  | "GI9"
  | "GI10";

export interface GraphViolation {
  readonly invariant: GraphInvariant;
  readonly message: string;
  readonly nodes: readonly SequenceId[];
}

// ─── Node access, with the §1.4 id discipline ────────────────────────────────

function isRag(graph: RenownGraph, id: SequenceId): id is RagId {
  return graph.ragIds.has(id as RagId);
}

/**
 * The multiset accessors take text-sequence ids only: a rag occurrence carries
 * meta-tags, not tags, and an id from another graph is programmer misuse.
 */
function textSequenceRecord(graph: RenownGraph, id: SequenceId): SequenceRecord {
  if (isRag(graph, id)) {
    throw new RangeError(`\`${id}\` is a rag occurrence, not a text sequence`);
  }
  const record = graph.sequences.get(id);
  if (record === undefined) {
    throw new RangeError(`\`${id}\` is not a sequence of this graph`);
  }
  return record;
}

function ragRecord(graph: RenownGraph, id: RagId): SequenceRecord {
  if (!graph.ragIds.has(id)) {
    throw new RangeError(`\`${id}\` is not a rag occurrence of this graph`);
  }
  const record = graph.sequences.get(id);
  if (record === undefined) {
    throw new RangeError(`\`${id}\` has no record in this graph`);
  }
  return record;
}

/**
 * The occurrence's normalized identity. The tuple keeps the as-written lexeme
 * (§1.9.4); parsing it here is where canonicalization happens.
 */
function lexemeOf(graph: RenownGraph, id: RagId): ParsedRagLexeme {
  const parsed = parseRagLexeme(ragRecord(graph, id).sequence[1], graph.grammarVersion ?? "renown/1.0");
  if (parsed === null) {
    throw new RangeError(`\`${id}\` carries an unparseable rag lexeme`);
  }
  return parsed;
}

/** Missing spans sort last; a well-formed graph has none among occurrences. */
function startByteOf(graph: RenownGraph, id: SequenceId): number {
  return graph.sequences.get(id)?.span?.startByte ?? Number.MAX_SAFE_INTEGER;
}

/**
 * Document order. `Array.prototype.sort` is stable, so occurrences that somehow
 * share a start byte keep their written order (I12).
 */
function documentOrder(graph: RenownGraph, ids: readonly RagId[]): readonly RagId[] {
  return [...ids].sort((a, b) => startByteOf(graph, a) - startByteOf(graph, b));
}

/** Text-sequence children, keyed by parent — rags and virtual roots excluded. */
function textChildren(graph: RenownGraph): ReadonlyMap<SequenceId, readonly SequenceId[]> {
  const children = new Map<SequenceId, SequenceId[]>();
  for (const [id, record] of graph.sequences) {
    if (record.virtualKind !== null || isRag(graph, id)) continue;
    const parent = record.sequence[0];
    if (parent === null) continue;
    const siblings = children.get(parent);
    if (siblings === undefined) children.set(parent, [id]);
    else siblings.push(id);
  }
  return children;
}

// ─── Multisets (renown-spec-1.0 §4.2–§4.3) ───────────────────────────────────

/**
 * The level-0 written multiset: exactly the tags in the node's third element,
 * which by GI8 holds only directly written rags — never inherited ones, never
 * meta-tags (I8). Virtual roots write nothing (I13).
 */
export function writtenTags(graph: RenownGraph, id: SequenceId): readonly WrittenPair[] {
  const record = textSequenceRecord(graph, id);
  if (record.virtualKind !== null) return [];

  return documentOrder(graph, record.sequence[2]).map((occurrence) => {
    const { name, modifier } = lexemeOf(graph, occurrence);
    return { name, modifier, occurrence };
  });
}

/**
 * The full multiset: the sum of the written multisets over the containment
 * order ⪯, i.e. the node's own writings plus every descendant text sequence's.
 * Inheritance is pair-wise and lossless — a parent's `wink2` and a child's
 * `wink5` coexist (§4.3) — and duplicates survive as distinct occurrences (I12).
 */
export function fullTags(graph: RenownGraph, id: SequenceId): readonly InheritedPair[] {
  const record = textSequenceRecord(graph, id);
  if (record.virtualKind !== null) return [];

  const children = textChildren(graph);
  const pairs: InheritedPair[] = [];
  const visited = new Set<SequenceId>([id]);
  const frontier: SequenceId[] = [id];

  while (frontier.length > 0) {
    const source = frontier.pop() as SequenceId;
    const node = graph.sequences.get(source);
    if (node === undefined) continue;

    for (const occurrence of node.sequence[2]) {
      const { name, modifier } = lexemeOf(graph, occurrence);
      pairs.push({ name, modifier, occurrence, source });
    }
    for (const child of children.get(source) ?? []) {
      if (visited.has(child)) continue;
      visited.add(child);
      frontier.push(child);
    }
  }

  return pairs.sort(
    (a, b) => startByteOf(graph, a.occurrence) - startByteOf(graph, b.occurrence),
  );
}

// ─── Meta-tree inspection (§6.3) ─────────────────────────────────────────────

function buildTree(graph: RenownGraph, id: RagId, ancestors: Set<SequenceId>): RagTree {
  if (ancestors.has(id)) {
    throw new RangeError(`\`${id}\` occurs inside its own meta-tree`);
  }
  const record = ragRecord(graph, id);
  const { name, modifier } = lexemeOf(graph, id);

  ancestors.add(id);
  const children = documentOrder(graph, record.sequence[2]).map((child) =>
    buildTree(graph, child, ancestors),
  );
  ancestors.delete(id);

  return { occurrence: id, name, modifier, children };
}

/**
 * The occurrence's meta-tree as written — inspection only. No inheritance
 * closure is applied: meta-tags stay on their rag and never enter a text
 * sequence's multiset (I8, GI9).
 */
export function metaTree(graph: RenownGraph, id: RagId): RagTree {
  return buildTree(graph, id, new Set<SequenceId>());
}

/** The occurrence's parsed, canonicalized lexeme. */
export function occurrenceLexeme(graph: RenownGraph, id: RagId): ParsedRagLexeme {
  return lexemeOf(graph, id);
}

// ─── Whole-graph invariants (renown-types-1.0 §7 items 1–10) ─────────────────

interface Bounds {
  readonly startByte: number;
  readonly endByte: number;
}

interface Extent {
  readonly id: SequenceId;
  readonly bounds: Bounds;
}

function boundsOf(record: SequenceRecord): Bounds | null {
  return record.span === null
    ? null
    : { startByte: record.span.startByte, endByte: record.span.endByte };
}

function strictlyContains(outer: Bounds, inner: Bounds): boolean {
  return (
    outer.startByte <= inner.startByte &&
    inner.endByte <= outer.endByte &&
    (outer.startByte < inner.startByte || inner.endByte < outer.endByte)
  );
}

function width(bounds: Bounds): number {
  return bounds.endByte - bounds.startByte;
}

/** The smallest text sequence strictly containing `bounds`, if any. */
function nearestContainer(
  extents: readonly Extent[],
  id: SequenceId,
  bounds: Bounds,
): SequenceId | null {
  let best: Extent | null = null;
  for (const candidate of extents) {
    if (candidate.id === id) continue;
    if (!strictlyContains(candidate.bounds, bounds)) continue;
    if (best === null || width(candidate.bounds) < width(best.bounds)) best = candidate;
  }
  return best === null ? null : best.id;
}

/**
 * The ten relational invariants ArkType's local tuple shapes cannot express.
 * `[]` means valid; every `ok: true` parse validates to `[]` (§1.3).
 */
export function validateGraph(graph: RenownGraph): readonly GraphViolation[] {
  const violations: GraphViolation[] = [];
  const add = (
    invariant: GraphInvariant,
    message: string,
    nodes: readonly SequenceId[],
  ): void => {
    violations.push({ invariant, message, nodes });
  };

  const records = graph.sequences;

  // GI1 — the corpus root exists with a null parent, and is the only such node.
  const corpus = records.get(graph.corpusRootId);
  if (corpus === undefined) {
    add("GI1", "the corpus root is absent from the graph", [graph.corpusRootId]);
  } else if (corpus.sequence[0] !== null) {
    add("GI1", "the corpus root has a non-null parent", [graph.corpusRootId]);
  }
  const strayRoots: SequenceId[] = [];
  for (const [id, record] of records) {
    if (id !== graph.corpusRootId && record.sequence[0] === null) strayRoots.push(id);
  }
  if (strayRoots.length > 0) {
    add("GI1", "only the corpus root may have a null parent", strayRoots);
  }

  // GI2 — every non-null parent and every rag reference resolves.
  for (const [id, record] of records) {
    const parent = record.sequence[0];
    if (parent !== null && !records.has(parent)) {
      add("GI2", `the parent \`${parent}\` resolves to no sequence`, [id, parent]);
    }
    for (const reference of record.sequence[2]) {
      if (!records.has(reference)) {
        add("GI2", `the rag reference \`${reference}\` resolves to no sequence`, [
          id,
          reference,
        ]);
      }
    }
  }

  // GI3 — parent edges are acyclic.
  const settled = new Set<SequenceId>();
  const onPath = new Set<SequenceId>();
  for (const start of records.keys()) {
    if (settled.has(start)) continue;
    const path: SequenceId[] = [];
    let cursor: SequenceId | null = start;
    while (cursor !== null) {
      if (settled.has(cursor)) break;
      if (onPath.has(cursor)) {
        add("GI3", "parent edges form a cycle", path.slice(path.indexOf(cursor)));
        break;
      }
      onPath.add(cursor);
      path.push(cursor);
      const record: SequenceRecord | undefined = records.get(cursor);
      if (record === undefined) break;
      cursor = record.sequence[0];
    }
    for (const node of path) {
      onPath.delete(node);
      settled.add(node);
    }
  }

  // GI4 — every RagId identifies a tuple that passes the `rag` validator.
  for (const id of graph.ragIds) {
    const record = records.get(id);
    if (record === undefined) {
      add("GI4", "the rag id identifies no tuple", [id]);
      continue;
    }
    const validTuple =
      graph.grammarVersion === "renown/1.1"
        ? typeof record.sequence[0] === "string" &&
          parseRagLexeme(record.sequence[1], "renown/1.1") !== null &&
          Array.isArray(record.sequence[2]) &&
          record.sequence[2].every((reference) => typeof reference === "string")
        : ragTuple.allows(record.sequence);
    if (!validTuple) {
      add("GI4", "the rag tuple does not pass the `rag` validator", [id]);
    }
  }

  // GI5 — a listed rag points back at the node that lists it.
  for (const [id, record] of records) {
    for (const reference of record.sequence[2]) {
      const referenced = records.get(reference);
      if (referenced === undefined) continue; // GI2 already reported it.
      if (referenced.sequence[0] !== id) {
        add("GI5", "the rag's back-pointer does not name the node listing it", [
          id,
          reference,
        ]);
      }
    }
  }

  // GI6 — every rag occurs in exactly one target's third element.
  const owners = new Map<SequenceId, SequenceId[]>();
  for (const [id, record] of records) {
    for (const reference of record.sequence[2]) {
      const listed = owners.get(reference);
      if (listed === undefined) owners.set(reference, [id]);
      else listed.push(id);
    }
  }
  for (const id of graph.ragIds) {
    const listedBy = owners.get(id) ?? [];
    if (listedBy.length !== 1) {
      add(
        "GI6",
        `the rag occurs in ${String(listedBy.length)} third elements, not exactly one`,
        [id, ...listedBy],
      );
    }
  }

  // Text sequences: source-backed, non-virtual, not rags.
  const extents: Extent[] = [];
  for (const [id, record] of records) {
    if (record.virtualKind !== null || isRag(graph, id)) continue;
    const bounds = boundsOf(record);
    if (bounds !== null) extents.push({ id, bounds });
  }

  // GI7 — a text sequence's parent is its nearest proper containing text
  // sequence, and its span is strictly contained by that parent's span unless
  // the parent is virtual.
  for (const { id, bounds } of extents) {
    const record = records.get(id) as SequenceRecord;
    const parentId = record.sequence[0];
    if (parentId === null) continue; // GI1 already reported it.
    const parent = records.get(parentId);
    if (parent === undefined) continue; // GI2 already reported it.

    const nearest = nearestContainer(extents, id, bounds);
    if (parent.virtualKind !== null) {
      if (nearest !== null) {
        add("GI7", "a containing text sequence is not the recorded parent", [id, nearest]);
      }
      continue;
    }
    const parentBounds = boundsOf(parent);
    if (parentBounds === null || !strictlyContains(parentBounds, bounds)) {
      add("GI7", "the span is not strictly contained by its parent's span", [id, parentId]);
      continue;
    }
    if (nearest !== parentId) {
      add("GI7", "the parent is not the nearest containing text sequence", [id, parentId]);
    }
  }

  // GI8 — a text sequence's third element holds only rags written directly on
  // it; tags inherited from nested sequences are never inserted into the tuple.
  for (const { id, bounds: ownBounds } of extents) {
    const record = records.get(id) as SequenceRecord;
    for (const reference of record.sequence[2]) {
      if (!records.has(reference)) continue; // GI2 already reported it.
      if (!isRag(graph, reference)) {
        add("GI8", "a non-rag appears in a text sequence's third element", [id, reference]);
        continue;
      }
      const occurrence = records.get(reference) as SequenceRecord;
      const bounds = boundsOf(occurrence);
      if (bounds === null) continue;
      if (!strictlyContains(ownBounds, bounds)) {
        add("GI8", "the listed occurrence lies outside the sequence's span", [id, reference]);
        continue;
      }
      if (nearestContainer(extents, reference, bounds) !== id) {
        add("GI8", "an occurrence written on a nested sequence is listed as written", [
          id,
          reference,
        ]);
      }
    }
  }

  // GI9 — a rag's third element holds only its direct meta-rags, and meta-rags
  // never enter text-sequence inheritance.
  const writtenOnText = new Set<SequenceId>();
  for (const { id } of extents) {
    const record = records.get(id) as SequenceRecord;
    for (const reference of record.sequence[2]) writtenOnText.add(reference);
  }
  for (const id of graph.ragIds) {
    const record = records.get(id);
    if (record === undefined) continue; // GI4 already reported it.
    for (const reference of record.sequence[2]) {
      if (!records.has(reference)) continue; // GI2 already reported it.
      if (!isRag(graph, reference)) {
        add("GI9", "a non-rag appears in a rag's third element", [id, reference]);
        continue;
      }
      if (writtenOnText.has(reference)) {
        add("GI9", "a meta-rag is also written on a text sequence", [id, reference]);
      }
    }
  }

  // GI10 — occurrence order is preserved, repeated rags included.
  for (const [id, record] of records) {
    const references = record.sequence[2];
    const seen = new Set<SequenceId>();
    let previous = Number.NEGATIVE_INFINITY;
    for (const reference of references) {
      if (seen.has(reference)) {
        add("GI10", "the same occurrence is listed twice", [id, reference]);
        break;
      }
      seen.add(reference);
      const listed = records.get(reference);
      if (listed === undefined) continue; // GI2 already reported it.
      const bounds = boundsOf(listed);
      if (bounds === null) continue;
      if (bounds.startByte < previous) {
        add("GI10", "occurrences are not listed in document order", [id, reference]);
        break;
      }
      previous = bounds.startByte;
    }
  }

  return violations;
}
