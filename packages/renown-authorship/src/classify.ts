/**
 * The authorship loop's pure classifier — build (b) of ADR-0032.
 *
 * {<Classification consumes the SAME analysis path the editor already trusts —
 * analyzeEditorDocument over @soverain/renown-core — never a second parse of
 * its own. Fenced code stays opaque and meta-rags stay invisible because the
 * canonical parser makes them so; this module adds no text heuristics on top.
 * ^decision ^reuse>}
 *
 * {<Relative imports throughout: this package is deliberately unregistered
 * (its package.json is a ceremony-only protected path), so @soverain/*
 * specifiers do not resolve from here. ^constraint>}
 */
import { analyzeEditorDocument } from "../../renown-lsp/src/analysis.ts";
import { writtenTags, type RagId, type RenownGraph, type SequenceId } from "../../renown-core/src/index.ts";

export interface SignalSpan {
  readonly startByte: number;
  readonly endByte: number;
  readonly startLine: number;
  readonly endLine: number;
}

export interface DemandSignal {
  readonly capability: string;
  readonly kind: "demand" | "narrowing";
  readonly rag: "decision" | "constraint";
  readonly span: SignalSpan;
}

export type UnwatchedReason = "not-renown" | "generated-projection" | "outside-roots";

export type SaveClassification =
  | { readonly watched: false; readonly reason: UnwatchedReason; readonly signals: readonly DemandSignal[] }
  | { readonly watched: true; readonly signals: readonly DemandSignal[] };

export interface SaveDocument {
  readonly path: string;
  readonly text: string;
}

export interface StackKnowledge {
  readonly provided: readonly string[];
  readonly demanded: readonly string[];
}

/**
 * {<The contract's six corpus roots (§2), matched segment-wise so a sibling
 * like `renownish/` never satisfies `renown/` by string prefix, and `fleet/`
 * is watched only through its type-change-proposals subtree. ^decision
 * ^trigger-surface>}
 */
export const AUTHORSHIP_TRIGGER_ROOTS: readonly string[] = [
  "principles",
  "plans",
  "specs",
  "renown",
  "fleet/type-change-proposals",
  "design-questions",
];

/**
 * {<The loop must never read its own output surface: a save under the demand
 * queue is never a trigger, so the loop cannot feed itself. ^constraint>}
 */
const DEMANDS_DIR = "fleet/nativeization/demands";

/**
 * {<The vocabulary that never names a capability: the ADR-0030 starter set,
 * the classification carriage rags themselves, the question vocabulary, and
 * this loop's own provenance rags. ^decision ^rag-driven>}
 */
export const RESERVED_CLASSIFICATION_RAGS: ReadonlySet<string> = new Set([
  "acceptance",
  "assumption",
  "authorship-narrowed",
  "authorship-source",
  "blocked-by",
  "constraint",
  "contract",
  "decision",
  "design-question",
  "draft-from-authorship",
  "evidence",
  "hazard",
  "invariant",
  "open",
  "owner",
  "rationale",
  "reversal",
  "risk",
  "supersedes",
  "why",
]);

function startsWithSegments(pathSegments: readonly string[], rootSegments: readonly string[]): boolean {
  if (pathSegments.length <= rootSegments.length) return false;
  return rootSegments.every((segment, index) => pathSegments[index] === segment);
}

function unwatchedReason(path: string): UnwatchedReason | null {
  if (!path.endsWith(".rn")) return "not-renown";
  const segments = path.split("/");
  if (segments.some((segment) => segment.endsWith(".rnd.parts"))) return "generated-projection";
  if (startsWithSegments(segments, DEMANDS_DIR.split("/"))) return "outside-roots";
  const onSurface = AUTHORSHIP_TRIGGER_ROOTS.some((root) => startsWithSegments(segments, root.split("/")));
  return onSurface ? null : "outside-roots";
}

/**
 * One module at runtime, two type realms: the LSP analysis types its graph
 * against the core package's dist while this package imports src. Bun
 * resolves both to src/index.ts, so the cast is identity at runtime — the
 * same posture analysis.ts itself takes with `as RagId`.
 */
const asCoreGraph = (graph: unknown): RenownGraph => graph as RenownGraph;

const dedupe = (values: readonly string[]): readonly string[] => [...new Set(values)];

/**
 * {<Meta-invisibility, made total: two documents that differ only in
 * meta-position rags are the SAME document to this classifier and yield the
 * identical classification. The canonical identity is the document's bytes
 * with every first-order rag's meta group erased — located through the
 * graph's own occurrence spans, never a text heuristic, so fenced pseudo-rags
 * stay opaque. Classifications are memoized on that identity plus the stack
 * knowledge. ^decision ^rag-driven>}
 */
function metaErasedIdentity(text: string, graph: RenownGraph, occurrences: readonly RagId[]): string {
  const bytes = Buffer.from(text, "utf8");
  const erasures: Array<{ readonly start: number; readonly end: number }> = [];
  for (const occurrence of occurrences) {
    const span = graph.sequences.get(occurrence as unknown as SequenceId)?.span;
    if (span === undefined || span === null) continue;
    if (bytes[span.endByte] !== 0x28) continue;
    let depth = 0;
    let cursor = span.endByte;
    while (cursor < bytes.length) {
      const byte = bytes[cursor];
      if (byte === 0x28) depth += 1;
      else if (byte === 0x29) {
        depth -= 1;
        if (depth === 0) break;
      }
      cursor += 1;
    }
    if (depth === 0 && cursor < bytes.length) erasures.push({ start: span.endByte, end: cursor + 1 });
  }
  erasures.sort((left, right) => left.start - right.start);
  const parts: Buffer[] = [];
  let from = 0;
  for (const range of erasures) {
    if (range.start < from) continue;
    parts.push(bytes.subarray(from, range.start));
    from = range.end;
  }
  parts.push(bytes.subarray(from));
  return Buffer.concat(parts).toString("latin1");
}

const CLASSIFICATION_MEMO_LIMIT = 64;
const classificationMemo = new Map<string, SaveClassification>();

/**
 * {<Classification law (§2), rag-driven and nothing else: a sequence WRITING
 * `^decision` (written carriage — inherited rags never classify, so a nested
 * decision signals once, on the inner span) plus at least one non-reserved
 * first-order rag names that rag as the capability; capability ∈ provided →
 * silent; `^constraint` narrows ONLY an existing demand; `^open`,
 * design-question records, prose without a capability rag, and rags written
 * only in meta position never signal. ^decision ^rag-driven>}
 */
export function classifySave(document: SaveDocument, knowledge: StackKnowledge): SaveClassification {
  const reason = unwatchedReason(document.path);
  if (reason !== null) return { watched: false, reason, signals: [] };

  const analysis = analyzeEditorDocument({
    uri: `file:///${document.path}`,
    path: document.path,
    text: document.text,
  });
  if (!analysis.strict.ok) return { watched: true, signals: [] };

  const graph = asCoreGraph(analysis.strict.graph);
  const signals: DemandSignal[] = [];
  const firstOrderOccurrences: RagId[] = [];
  for (const [id, record] of graph.sequences) {
    if (record.virtualKind !== null || graph.ragIds.has(id as RagId) || record.span === null) continue;
    const pairs = writtenTags(graph, id as SequenceId);
    for (const pair of pairs) firstOrderOccurrences.push(pair.occurrence);
    const written = pairs.map((pair) => pair.name as string);
    if (written.includes("open") || written.includes("design-question")) continue;
    const capabilities = dedupe(written.filter((name) => !RESERVED_CLASSIFICATION_RAGS.has(name)));
    if (capabilities.length === 0) continue;
    const { startByte, endByte, startLine, endLine } = record.span;
    const span: SignalSpan = { startByte, endByte, startLine, endLine };
    if (written.includes("decision")) {
      for (const capability of capabilities) {
        if (knowledge.provided.includes(capability)) continue;
        signals.push({ capability, kind: "demand", rag: "decision", span });
      }
    } else if (written.includes("constraint")) {
      for (const capability of capabilities) {
        if (knowledge.provided.includes(capability)) continue;
        if (!knowledge.demanded.includes(capability)) continue;
        signals.push({ capability, kind: "narrowing", rag: "constraint", span });
      }
    }
  }
  signals.sort((left, right) => left.span.startByte - right.span.startByte);

  const identity = JSON.stringify([
    document.path,
    metaErasedIdentity(document.text, graph, firstOrderOccurrences),
    [...knowledge.provided],
    [...knowledge.demanded],
  ]);
  const memoized = classificationMemo.get(identity);
  if (memoized !== undefined) return memoized;
  const classification: SaveClassification = { watched: true, signals };
  if (classificationMemo.size >= CLASSIFICATION_MEMO_LIMIT) {
    const oldest = classificationMemo.keys().next().value;
    if (oldest !== undefined) classificationMemo.delete(oldest);
  }
  classificationMemo.set(identity, classification);
  return classification;
}
