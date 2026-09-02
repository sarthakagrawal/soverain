import { baseAsciiV1, isRagNameForVersion, type RagName } from "@soverain/renown-core";

export interface AffectEdge {
  readonly from: string;
  readonly to: string;
  readonly relation: "affects" | "narrows" | "contrasts";
  readonly provenance: string;
}

export interface TermRecord {
  readonly name: string;
  readonly sense: string;
  readonly definition: string;
  readonly source: string;
}

export interface ContextHop {
  readonly term: string;
  readonly via: "exact" | "family" | "authored-affects" | "embedding-candidate";
  readonly from: string | null;
  readonly relation: string | null;
  readonly depth: number;
  readonly source: string;
  readonly definition: string;
}

export interface ExpansionPolicy {
  readonly maxDepth: number;
  readonly maxNodes: number;
  readonly maxBytes: number;
}

export const DEFAULT_EXPANSION_POLICY: ExpansionPolicy = Object.freeze({ maxDepth: 4, maxNodes: 64, maxBytes: 96 * 1024 });

export function expandTerms(
  requestedTerms: readonly string[],
  records: readonly TermRecord[],
  edges: readonly AffectEdge[],
  policy: ExpansionPolicy = DEFAULT_EXPANSION_POLICY,
): { readonly hops: readonly ContextHop[]; readonly truncated: boolean; readonly cycles: readonly string[] } {
  const exact = new Map<string, TermRecord[]>();
  const families = new Map<string, TermRecord[]>();
  for (const record of records) {
    if (!isRagNameForVersion(record.name, "renown/1.1")) throw new Error(`invalid Renown 1.1 rag name: ${record.name}`);
    const list = exact.get(record.name) ?? [];
    list.push(record);
    exact.set(record.name, list);
    const family = String(baseAsciiV1(record.name as RagName));
    const members = families.get(family) ?? [];
    members.push(record);
    families.set(family, members);
  }
  const outgoing = new Map<string, AffectEdge[]>();
  for (const edge of edges) {
    const list = outgoing.get(edge.from) ?? [];
    list.push(edge);
    outgoing.set(edge.from, list);
  }
  for (const list of outgoing.values()) list.sort((left, right) => `${left.to}\0${left.relation}`.localeCompare(`${right.to}\0${right.relation}`));

  const queue: { term: string; depth: number; from: string | null; edge: AffectEdge | null }[] = [];
  for (const requested of [...new Set(requestedTerms)].sort()) {
    if (!isRagNameForVersion(requested, "renown/1.1")) continue;
    queue.push({ term: requested, depth: 0, from: null, edge: null });
  }
  const visited = new Set<string>();
  const cycles: string[] = [];
  const hops: ContextHop[] = [];
  let bytes = 0;
  let truncated = false;
  while (queue.length > 0) {
    const current = queue.shift()!;
    const visitKey = current.term;
    if (visited.has(visitKey)) {
      if (current.from !== null) {
        cycles.push(`${current.from}->${current.term}`);
        // A target can already be present because it was requested directly
        // or reached through another authored path. Preserve the relationship
        // receipt anyway: convergence must not erase the fact that one user
        // meaning explicitly affects another.
        for (const record of (exact.get(current.term) ?? []).sort((left, right) => `${left.name}\0${left.sense}`.localeCompare(`${right.name}\0${right.sense}`))) {
          const next: ContextHop = Object.freeze({
            term: record.name,
            via: "authored-affects",
            from: current.from,
            relation: current.edge?.relation ?? null,
            depth: current.depth,
            source: record.source,
            definition: record.definition,
          });
          const size = Buffer.byteLength(JSON.stringify(next));
          if (bytes + size > policy.maxBytes || hops.length >= policy.maxNodes) { truncated = true; break; }
          bytes += size;
          hops.push(next);
        }
      }
      continue;
    }
    if (visited.size >= policy.maxNodes) { truncated = true; break; }
    visited.add(visitKey);
    const exactRecords = exact.get(current.term) ?? [];
    const familyRecords = families.get(String(baseAsciiV1(current.term as RagName))) ?? [];
    const recordsForTerm = exactRecords.length > 0 ? exactRecords : familyRecords;
    for (const record of recordsForTerm.sort((left, right) => `${left.name}\0${left.sense}`.localeCompare(`${right.name}\0${right.sense}`))) {
      const via = current.edge === null ? (record.name === current.term ? "exact" : "family") : "authored-affects";
      const next: ContextHop = Object.freeze({
        term: record.name,
        via,
        from: current.from,
        relation: current.edge?.relation ?? null,
        depth: current.depth,
        source: record.source,
        definition: record.definition,
      });
      const size = Buffer.byteLength(JSON.stringify(next));
      if (bytes + size > policy.maxBytes) { truncated = true; break; }
      bytes += size;
      hops.push(next);
    }
    if (truncated) break;
    if (current.depth >= policy.maxDepth) continue;
    for (const edge of outgoing.get(current.term) ?? []) queue.push({ term: edge.to, depth: current.depth + 1, from: current.term, edge });
  }
  return Object.freeze({ hops: Object.freeze(hops), truncated, cycles: Object.freeze([...new Set(cycles)].sort()) });
}
