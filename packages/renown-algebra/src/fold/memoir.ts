/**
 * `@soverain/renown-algebra` — `src/fold/memoir.ts`: the memoir (Hue)
 * algebra — the containment catamorphism, reading a finished ledger.
 *
 * {<Contract: `design-questions/one-substrate-fold.rn` §3, verdict
 * constraint 10, plan T2.2 under [ADR-0048]. `meaning(s) = value(s) ⊕
 * Σ meaning(children) ⊕ Σ meaning(rags)` (`will-transmission-proposal.rn` §2)
 * — `⊕` builds the tree; it never sums a child's will into its parent
 * (`will.rn` §What flows: value moves "along declared influence edges
 * ONLY"). The ranking key at every node is `w(node)` alone, read from the
 * finished ledger fold — `memoirGiven(tide)`, A6 of the design verdict.
 * ^contract ^t2-2 ^containment>}
 *
 * {<**Layering (open-F5, constraint 14).** This module takes desk membership
 * as an argument rather than resolving a writ desk head itself — `memoir(record,
 * { at, members })` — so it stays pure and importsn nothing from `writ-core`,
 * exactly as `influence.ts` is "Pure module: no IO, no database, no
 * registry." The caller (a future `hue-core`) resolves `members` from writ
 * before calling in. ^decision ^layering ^open-f5>}
 */
import { metaTree, writtenTags, type RenownGraph, type SequenceId } from "@soverain/renown-core";
import { influenceGraph, type InfluenceGraph, type InfluenceNode } from "../influence.js";
import { bracketed, compare, type Rational } from "./rational.js";
import type { TideRecord } from "./ledger.js";

export interface MemoirNode {
  readonly handle: string;
  readonly kind: string; // the mem kind, or "moir"
  readonly at: string | null;
  readonly author: string | null;
  readonly house: string | null;
  readonly will: Rational;
  readonly children: readonly MemoirNode[]; // nested moirs (reflections), ranked
}

export interface MemoirPrint {
  readonly schema: "renown-algebra/memoir-fold@1";
  readonly atTide: string | null;
  /** Top level: the moirs whose containment parent is a `^mem`, ranked. */
  readonly roots: readonly MemoirNode[];
}

export interface MemoirProjection {
  /** `tide` projection: keep `^mem` nodes with `^at <= at`; `null` = `novel` (unfiltered). */
  readonly at?: string | null;
  /** `now` projection: keep only `^mem` nodes whose handle is a member; `undefined` = `novel`/whole record. */
  readonly members?: ReadonlySet<string>;
  /** Keep only the subtree rooted at this handle (mem or moir). */
  readonly about?: string;
  /** Truncate the top-level roots list after ranking. */
  readonly limit?: number;
}

function soleMeta(graph: RenownGraph, sequence: SequenceId, rag: string): string | null {
  for (const pair of writtenTags(graph, sequence)) {
    if (pair.name !== rag) continue;
    return metaTree(graph, pair.occurrence).children[0]?.name ?? null;
  }
  return null;
}

function containmentParent(graph: RenownGraph, built: InfluenceGraph, sequenceToHandle: ReadonlyMap<SequenceId, string>, node: InfluenceNode): string | null {
  let cursor: SequenceId | null = graph.sequences.get(node.sequence)?.sequence[0] ?? null;
  while (cursor !== null) {
    const handle = sequenceToHandle.get(cursor);
    if (handle !== undefined) return handle;
    cursor = graph.sequences.get(cursor)?.sequence[0] ?? null;
  }
  return null;
}

/** The pinned gauge (design §2's ties paragraph): `(at, startByte)` — a function of the record's own bytes, since a writ VersionId is not available to a pure fold. */
function gaugeKey(node: InfluenceNode): readonly [bigint, number] {
  const at = node.at === null ? 0n : BigInt(node.at);
  return [at, node.span?.startByte ?? Number.MAX_SAFE_INTEGER];
}

function rankSiblings(nodes: readonly MemoirNode[], byHandle: ReadonlyMap<string, InfluenceNode>): readonly MemoirNode[] {
  return [...nodes].sort((a, b) => {
    const willCompare = -compare(a.will, b.will); // descending
    if (willCompare !== 0) return willCompare;
    const nodeA = byHandle.get(a.handle);
    const nodeB = byHandle.get(b.handle);
    if (nodeA === undefined || nodeB === undefined) return 0;
    const [atA, byteA] = gaugeKey(nodeA);
    const [atB, byteB] = gaugeKey(nodeB);
    if (atA !== atB) return atA < atB ? -1 : 1;
    return byteA - byteB;
  });
}

/**
 * `memoir(record, projection, tide)` — plan T2.2's `memoir(record, atTide)`,
 * widened to the design's `{ at, members }` shape (open-F5) plus `about` and
 * `limit` (§3's "must be built to make the README true" paragraph). `tide` is
 * the finished ledger fold this reads will from (`memoirGiven(tide)`, A6) —
 * required, since the memoir algebra never computes its own will.
 */
export function memoir(graph: RenownGraph, projection: MemoirProjection, tide: TideRecord): MemoirPrint {
  const built = influenceGraph(graph);
  const sequenceToHandle = new Map<SequenceId, string>();
  for (const [handle, node] of built.nodes) sequenceToHandle.set(node.sequence, handle);

  const willOf = (handle: string): Rational => tide.nodes.get(handle)?.will ?? { numerator: "0", denominator: "1" };

  // Which `^mem` nodes survive the tide/now projection.
  const survivingMems = new Set<string>();
  for (const handle of built.handles) {
    const node = built.nodes.get(handle)!;
    if (node.kind === "moir" || node.kind === null) continue;
    if (projection.at !== undefined && projection.at !== null) {
      if (node.at === null || BigInt(node.at) > BigInt(projection.at)) continue;
    }
    if (projection.members !== undefined && !projection.members.has(handle)) continue;
    survivingMems.add(handle);
  }

  // Build every moir's own MemoirNode (leaf, no children yet).
  const byHandle = built.nodes;
  const moirNode = (handle: string): MemoirNode => {
    const node = byHandle.get(handle)!;
    return {
      handle,
      kind: "moir",
      at: node.at,
      author: soleMeta(graph, node.sequence, "author"),
      house: node.house,
      will: willOf(handle),
      children: [],
    };
  };

  // children[parent] = every moir whose containment parent is `parent`.
  const childrenOf = new Map<string, string[]>();
  for (const handle of built.handles) {
    const node = built.nodes.get(handle)!;
    if (node.kind !== "moir") continue;
    const parent = containmentParent(graph, built, sequenceToHandle, node);
    if (parent === null) continue;
    const list = childrenOf.get(parent) ?? [];
    list.push(handle);
    childrenOf.set(parent, list);
  }

  const built1: Map<string, MemoirNode> = new Map();
  function buildTree(handle: string): MemoirNode {
    const cached = built1.get(handle);
    if (cached) return cached;
    const base = moirNode(handle);
    const kids = (childrenOf.get(handle) ?? []).map(buildTree);
    const node: MemoirNode = { ...base, children: rankSiblings(kids, byHandle) };
    built1.set(handle, node);
    return node;
  }

  // Roots: moirs whose containment parent is a surviving `^mem`.
  const roots: MemoirNode[] = [];
  for (const [parent, kids] of childrenOf) {
    const parentNode = built.nodes.get(parent);
    if (parentNode === undefined || parentNode.kind === "moir" || parentNode.kind === null) continue;
    if (!survivingMems.has(parent)) continue;
    for (const kid of kids) roots.push(buildTree(kid));
  }
  let ranked = rankSiblings(roots, byHandle);

  if (projection.about !== undefined) {
    const aboutHandle = projection.about;
    const isUnderAbout = (n: MemoirNode): boolean => {
      if (n.handle === aboutHandle) return true;
      return n.children.some(isUnderAbout);
    };
    // The `about` handle may itself be a mem (its whole subtree of roots) or a moir (one root's own subtree).
    const parentIsAbout = (childrenOf.get(aboutHandle) ?? []).length > 0 && (built.nodes.get(aboutHandle)?.kind !== "moir");
    ranked = parentIsAbout
      ? rankSiblings((childrenOf.get(aboutHandle) ?? []).map(buildTree), byHandle)
      : ranked.filter(isUnderAbout);
  }

  if (projection.limit !== undefined) ranked = ranked.slice(0, projection.limit);

  return { schema: "renown-algebra/memoir-fold@1", atTide: projection.at ?? null, roots: ranked };
}

/** Flattens the print, roots and every reflection beneath them, in ranked order — useful for `recall.narratives()`-shaped callers. */
export function flatten(print: MemoirPrint): readonly MemoirNode[] {
  const out: MemoirNode[] = [];
  const walk = (nodes: readonly MemoirNode[]): void => {
    for (const node of nodes) {
      out.push(node);
      walk(node.children);
    }
  };
  walk(print.roots);
  return out;
}

/** `relevance(narrative)` — the README defect the design names: a moir's own decayed will, exported. */
export function relevance(node: MemoirNode): Rational {
  return node.will;
}

/**
 * {<Renders a `MemoirPrint` as a `soverain/memoir@1` renown document.
 * `^will` is `bracketed` per constraint 11; `^ordering` marks a node whose
 * position among its siblings was decided by the gauge rather than by a
 * distinct will (T5: a value never reads the gauge, only a rank does) —
 * detected here by comparing each node's will against its immediate
 * predecessor's, which is exact because siblings are already sorted
 * descending by will. `^shadow` is not repeated here: it is the LEDGER
 * print's mark (`printTide`), and a memoir's numbers are read off a tide
 * that already carries it. ^decision ^print ^constraint-11 ^ordering
 * ^partial>}
 */
export function printMemoir(print: MemoirPrint): string {
  const lines: string[] = ["#!renown/1.1", "# memoir print", "", `{<record: memoir`, `schema: soverain/memoir@1`, `atTide[${print.atTide ?? "novel"}]`, `^memoir>}`, ""];
  const walk = (nodes: readonly MemoirNode[], depth: number): void => {
    nodes.forEach((node, index) => {
      const tied = index > 0 && compare(node.will, nodes[index - 1]!.will) === 0;
      const indent = "  ".repeat(depth);
      lines.push(
        `${indent}{<moir ${node.handle}. handle(${node.handle}) ${bracketed("will", node.will)}` +
          `${node.author !== null ? ` author(${node.author})` : ""}${node.house !== null ? ` house(${node.house})` : ""}` +
          `${node.at !== null ? ` at[${node.at}]` : ""}${tied ? " ^ordering" : ""}>}`,
      );
      walk(node.children, depth + 1);
    });
  };
  walk(print.roots, 0);
  return `${lines.join("\n")}\n`;
}
