/**
 * T1.2 — the golden parse of a memoir record, derived by the shipped parser.
 *
 * {<Contract: plans/PLAN_arc-hue-one-substrate_20260902.rn §P1 T1.2 under
 * [ADR-0048]: "each with a golden parse (sequence tree, written and inherited
 * rags, influence edges, topological order) produced by the shipped parser".
 * done-when: goldens are byte-stable across two runs. ^contract ^t1-2>}
 *
 * {<Nothing here computes a fold or checks an invariant. The influence edges and
 * the topological order are read straight off the parse — the edges are the
 * meta-tree of each `^influence` occurrence, and the order is the `^at` order —
 * so T1.2's goldens do not depend on T1.3's `influenceGraph`, and T1.3 can be
 * checked AGAINST them rather than being the thing that produced them.
 * ^rule ^no-algebra-here ^why>}
 *
 * {<Byte stability has one precondition: the document id must be the
 * corpus-relative path, because a sequence id is spelled
 * `<documentId>#b<start>-<end>` and an absolute path would move the goldens
 * with the checkout. `deriveGolden` takes the id; it never reads one off a
 * filesystem path. ^rule ^stable-bytes>}
 */
import {
  metaTree,
  occurrenceLexeme,
  writtenTags,
  fullTags,
  type Modifier,
  type RagId,
  type RagTree,
  type RenownGraph,
  type SequenceId,
} from "../../packages/renown-core/src/index.ts";

// ─── The golden shape ────────────────────────────────────────────────────────

export interface GoldenSequence {
  readonly id: string;
  readonly parent: string | null;
  readonly value: string;
  readonly rags: readonly string[];
  readonly virtualKind: "corpus" | "document" | null;
}

export interface GoldenPair {
  readonly name: string;
  readonly modifier: string | null;
  readonly occurrence: string;
  readonly source?: string;
}

export interface GoldenInfluenceEdge {
  /** The handle of the declaring sequence. */
  readonly from: string;
  /** The target handle, as written inside the `^influence` meta-tree. */
  readonly to: string;
  /** The share, as the canonical decimal the lexer produced. */
  readonly share: string | null;
  readonly occurrence: string;
}

export interface GoldenNode {
  readonly handle: string;
  readonly sequence: string;
  readonly house: string | null;
  readonly kind: string | null;
  readonly at: string | null;
}

export interface Golden {
  readonly documentId: string;
  readonly grammarVersion: string;
  readonly sequences: readonly GoldenSequence[];
  readonly written: Readonly<Record<string, readonly GoldenPair[]>>;
  readonly inherited: Readonly<Record<string, readonly GoldenPair[]>>;
  readonly nodes: readonly GoldenNode[];
  readonly influenceEdges: readonly GoldenInfluenceEdge[];
  /** Handles in `^at` order, ties broken by the declaring sequence's start byte. */
  readonly topologicalOrder: readonly string[];
}

// ─── Reading the vocabulary off a parse ──────────────────────────────────────

/** The canonical text of a modifier, or `null` for a bare occurrence. */
export function modifierText(modifier: Modifier | null): string | null {
  if (modifier === null) return null;
  switch (modifier.kind) {
    case "scalar":
      return modifier.value;
    case "set":
      return `{${modifier.values.join(",")}}`;
    case "interval":
      return `${modifier.lowerClosed ? "[" : "("}${modifier.lower},${modifier.upper}${modifier.upperClosed ? "]" : ")"}`;
  }
}

/** The single meta-rag name under `^<rag>(<name>)`, or `null`. */
export function soleMetaName(graph: RenownGraph, sequence: SequenceId, rag: string): string | null {
  for (const pair of writtenTags(graph, sequence)) {
    if (pair.name !== rag) continue;
    const tree = metaTree(graph, pair.occurrence);
    const child = tree.children[0];
    if (child !== undefined) return child.name;
  }
  return null;
}

/** The scalar modifier of `^<rag>[..]` written on `sequence`, or `null`. */
export function scalarOf(graph: RenownGraph, sequence: SequenceId, rag: string): string | null {
  for (const pair of writtenTags(graph, sequence)) {
    if (pair.name !== rag) continue;
    return modifierText(pair.modifier);
  }
  return null;
}

export function hasWritten(graph: RenownGraph, sequence: SequenceId, rag: string): boolean {
  return writtenTags(graph, sequence).some((pair) => pair.name === rag);
}

/** Every text sequence of the graph in document order, virtual roots included. */
export function textSequences(graph: RenownGraph): readonly SequenceId[] {
  const ids: SequenceId[] = [];
  for (const id of graph.sequences.keys()) {
    if (!graph.ragIds.has(id as RagId)) ids.push(id);
  }
  return ids;
}

/**
 * The record's nodes: every text sequence carrying a `^handle(<name>)`. A node
 * is a `^mem` or a `^moir`; `kind` is the mem's kind or the literal `moir`.
 */
export function recordNodes(graph: RenownGraph): readonly GoldenNode[] {
  const nodes: GoldenNode[] = [];
  for (const id of textSequences(graph)) {
    const handle = soleMetaName(graph, id, "handle");
    if (handle === null) continue;
    const memKind = soleMetaName(graph, id, "mem");
    nodes.push({
      handle,
      sequence: id,
      house: scopedSoleMetaName(graph, id, "house"),
      kind: memKind ?? (hasWritten(graph, id, "moir") ? "moir" : null),
      at: scopedScalar(graph, id, "at"),
    });
  }
  return nodes;
}

/**
 * {<A `^moir` nested inside a `^mem` belongs to the mem's `^house` and `^at`,
 * and renown's own inheritance does NOT supply that: §3.3's closure is
 * upward — `fullTags` walks a sequence's DESCENDANTS, because the question it
 * answers is "what content is in scope of this tag". So scope here is the
 * nearest ANCESTOR that wrote the rag. Reading it the other way is a silent
 * bug, not a loud one: every nested narrative would land in house `null`.
 * ^rule ^scope-walk ^why>}
 */
export function scopedSoleMetaName(graph: RenownGraph, sequence: SequenceId, rag: string): string | null {
  for (let cursor: SequenceId | null = sequence; cursor !== null; cursor = graph.sequences.get(cursor)?.sequence[0] ?? null) {
    if (graph.ragIds.has(cursor as RagId)) continue;
    const found = soleMetaName(graph, cursor, rag);
    if (found !== null) return found;
  }
  return null;
}

export function scopedScalar(graph: RenownGraph, sequence: SequenceId, rag: string): string | null {
  for (let cursor: SequenceId | null = sequence; cursor !== null; cursor = graph.sequences.get(cursor)?.sequence[0] ?? null) {
    if (graph.ragIds.has(cursor as RagId)) continue;
    const found = scalarOf(graph, cursor, rag);
    if (found !== null) return found;
  }
  return null;
}

/**
 * Every declared influence edge, in document order. The declaring node is the
 * `^handle` of the sequence the `^influence` is WRITTEN on — inheritance is not
 * consulted, because an edge is an act by one sequence, not a property its
 * children acquire.
 */
export function influenceEdges(graph: RenownGraph): readonly GoldenInfluenceEdge[] {
  const edges: GoldenInfluenceEdge[] = [];
  for (const id of textSequences(graph)) {
    const from = soleMetaName(graph, id, "handle");
    for (const pair of writtenTags(graph, id)) {
      if (pair.name !== "influence") continue;
      const tree: RagTree = metaTree(graph, pair.occurrence);
      for (const child of tree.children) {
        edges.push({
          from: from ?? id,
          to: child.name,
          share: modifierText(child.modifier),
          occurrence: child.occurrence,
        });
      }
    }
  }
  return edges;
}

/**
 * The carrier's order: `^at` ascending, ties broken by the declaring sequence's
 * start byte. `^at` is an integer epoch by declaration (RN006 enforces it), so
 * `BigInt` compares it exactly and a node without one sorts last rather than
 * throwing — a missing `^at` is T1.3's diagnostic to raise, not this module's.
 */
export function topologicalOrder(graph: RenownGraph, nodes: readonly GoldenNode[]): readonly string[] {
  const startByte = (id: string): number => graph.sequences.get(id as SequenceId)?.span?.startByte ?? Number.MAX_SAFE_INTEGER;
  return [...nodes]
    .sort((a, b) => {
      if (a.at !== b.at) {
        if (a.at === null) return 1;
        if (b.at === null) return -1;
        const left = BigInt(a.at);
        const right = BigInt(b.at);
        if (left !== right) return left < right ? -1 : 1;
      }
      return startByte(a.sequence) - startByte(b.sequence);
    })
    .map((node) => node.handle);
}

// ─── The golden itself ───────────────────────────────────────────────────────

function pairsOf(graph: RenownGraph, id: SequenceId, inherited: boolean): readonly GoldenPair[] {
  const pairs = inherited ? fullTags(graph, id) : writtenTags(graph, id);
  return pairs.map((pair) => {
    const base: GoldenPair = {
      name: pair.name,
      modifier: modifierText(pair.modifier),
      occurrence: pair.occurrence,
    };
    return "source" in pair ? { ...base, source: (pair as { source: string }).source } : base;
  });
}

export function deriveGolden(graph: RenownGraph, documentId: string): Golden {
  const sequences: GoldenSequence[] = [];
  for (const [id, record] of graph.sequences) {
    sequences.push({
      id,
      parent: record.sequence[0],
      value: record.sequence[1],
      rags: [...record.sequence[2]],
      virtualKind: record.virtualKind,
    });
  }

  const written: Record<string, readonly GoldenPair[]> = {};
  const inherited: Record<string, readonly GoldenPair[]> = {};
  for (const id of textSequences(graph)) {
    const writtenPairs = pairsOf(graph, id, false);
    const inheritedPairs = pairsOf(graph, id, true);
    if (writtenPairs.length > 0) written[id] = writtenPairs;
    if (inheritedPairs.length > 0) inherited[id] = inheritedPairs;
  }

  const nodes = recordNodes(graph);
  return {
    documentId,
    grammarVersion: graph.grammarVersion ?? "renown/1.0",
    sequences,
    written,
    inherited,
    nodes,
    influenceEdges: influenceEdges(graph),
    topologicalOrder: topologicalOrder(graph, nodes),
  };
}

/** The one serialization: two runs of `deriveGolden` must agree byte for byte. */
export function goldenBytes(golden: Golden): string {
  return `${JSON.stringify(golden, null, 2)}\n`;
}

export { metaTree, occurrenceLexeme, writtenTags, fullTags };
