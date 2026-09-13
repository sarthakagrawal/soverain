import { createHash } from "node:crypto";
import { markdownProfile, parseDocument, stripDocument, writtenTags, fullTags, metaTree, type DocumentId, type SequenceId, type RagId, type RenownGraph, type SourceSpan } from "@soverain/renown-core";
import { resourceAddress, parseResourceIdentity, type ResourceIdentity } from "./address.js";
import { freeze, object, uniqueStrings, TrustError } from "./validation.js";

export interface DisclosurePolicy {
  readonly documentRead: boolean;
  /** {<Match direct written rags on content sequences. Metadata rags do not become content tags or permissions; the preview includes any metadata retained on an allowed passage. ^contract ^disclosure-tag-scope>} */
  readonly deniedTags: readonly string[];
  readonly deniedSequences: readonly string[];
  readonly includedRoots: readonly string[] | null;
}
export interface ProjectedPassage {
  readonly id: string;
  readonly sequenceId: SequenceId;
  readonly parent: string | null;
  readonly children: readonly string[];
  readonly source: string;
  readonly text: string;
  readonly span: SourceSpan;
  readonly written: ReturnType<typeof writtenTags>;
  readonly scope: ReturnType<typeof fullTags>;
  readonly annotations: readonly ReturnType<typeof metaTree>[];
}
export interface DocumentProjection {
  readonly schema: "trust-document-projection@1";
  readonly resource: ResourceIdentity;
  readonly edition: string;
  readonly source: string;
  readonly text: string;
  readonly passages: readonly ProjectedPassage[];
}

export const contentDigest = (source: string | Uint8Array): string => createHash("sha256").update(source).digest("hex");
export const OWNER_DISCLOSURE: DisclosurePolicy = freeze({ documentRead: true, deniedTags: [], deniedSequences: [], includedRoots: null });

export function parseDisclosurePolicy(value: unknown): DisclosurePolicy {
  const row = object(value, ["documentRead", "deniedTags", "deniedSequences", "includedRoots"]);
  if (typeof row.documentRead !== "boolean") throw new TrustError("TRUST_DISCLOSURE_INVALID");
  return freeze({ documentRead: row.documentRead, deniedTags: uniqueStrings(row.deniedTags), deniedSequences: uniqueStrings(row.deniedSequences), includedRoots: row.includedRoots === null ? null : uniqueStrings(row.includedRoots) });
}

function parse(source: string, identity: ResourceIdentity) {
  const declaration = source.match(/^#!renown\/([^\r\n]+)/)?.[1];
  if (declaration && !["1.0", "1.1"].includes(declaration)) throw new TrustError("TRUST_RENOWN_VERSION_UNSUPPORTED");
  const result = parseDocument(source, { documentId: resourceAddress(identity) as DocumentId, profile: markdownProfile });
  if (!result.ok) throw new TrustError("TRUST_RENOWN_INVALID", JSON.stringify(result.diagnostics));
  return result;
}

function contentRows(graph: RenownGraph) {
  return [...graph.sequences.values()].filter(row => row.span !== null && !row.virtualKind && !graph.ragIds.has(row.id as RagId)).sort((a, b) => a.span!.startByte - b.span!.startByte);
}

/** {<Cut denied source bytes before reparsing. All exposed spans, parent text, scope rags, and inspector data derive only from the disclosed edition. Private ancestor metadata is never copied into a projection. ^invariant ^disclosure>} */
export function projectDocument(source: string, identity: ResourceIdentity, policies: readonly DisclosurePolicy[]): DocumentProjection {
  const resource = parseResourceIdentity(identity);
  if (!policies.length) throw new TrustError("TRUST_DISCLOSURE_REQUIRED");
  const chain = policies.map(parseDisclosurePolicy);
  if (chain.some(policy => !policy.documentRead)) throw new TrustError("TRUST_DENIED");
  const original = parse(source, resource);
  const rows = contentRows(original.graph);
  const known = new Set(rows.map(row => row.id as string));
  for (const policy of chain) if ([...policy.deniedSequences, ...(policy.includedRoots ?? [])].some(id => !known.has(id))) throw new TrustError("TRUST_DISCLOSURE_STALE");
  const denied = new Set<string>();
  for (const row of rows) {
    const names = writtenTags(original.graph, row.id).map(tag => tag.name as string);
    if ((row.sequence[0] !== null && denied.has(row.sequence[0])) || chain.some(policy => policy.deniedSequences.includes(row.id) || names.some(tag => policy.deniedTags.includes(tag)))) denied.add(row.id);
  }
  const included = chain.filter(policy => policy.includedRoots !== null).map(policy => new Set(policy.includedRoots!));
  const eligible = (id: SequenceId | null): boolean => {
    if (id === null || !known.has(id) || denied.has(id)) return false;
    return included.every(roots => {
      let cursor: string | null = id;
      while (cursor !== null && known.has(cursor)) {
        if (roots.has(cursor)) return true;
        cursor = original.graph.sequences.get(cursor as SequenceId)!.sequence[0];
      }
      return false;
    });
  };
  const bytes = Buffer.from(source);
  const removals = rows.filter(row => denied.has(row.id) && (row.sequence[0] === null || !denied.has(row.sequence[0]))).map(row => row.span!);
  const sliceWithoutDenied = (start: number, end: number): string => {
    let cursor = start;
    const parts: Buffer[] = [];
    for (const span of removals) {
      if (span.startByte < start || span.endByte > end) continue;
      parts.push(bytes.subarray(cursor, span.startByte)); cursor = span.endByte;
    }
    parts.push(bytes.subarray(cursor, end));
    return Buffer.concat(parts).toString("utf8");
  };
  let disclosed: string;
  if (included.length) {
    const roots = rows.filter(row => eligible(row.id) && !eligible(row.sequence[0]));
    const header = source.match(/^#!renown\/[^\r\n]+/)?.[0] ?? "#!renown/1.1";
    disclosed = `${header}\n${roots.map(row => sliceWithoutDenied(row.span!.startByte, row.span!.endByte)).join("\n")}\n`;
  } else disclosed = sliceWithoutDenied(0, bytes.length);
  const projected = parse(disclosed, resource);
  const projectedRows = contentRows(projected.graph);
  const exposed = Buffer.from(disclosed);
  const idBySequence = new Map(projectedRows.map(row => [row.id, `passage-${row.span!.startByte}-${row.span!.endByte}`]));
  const children = new Map<string | null, string[]>();
  for (const row of projectedRows) {
    const siblings = children.get(row.sequence[0]) ?? [];
    siblings.push(idBySequence.get(row.id)!); children.set(row.sequence[0], siblings);
  }
  const stripped = stripDocument(disclosed, { documentId: resourceAddress(resource) as DocumentId, profile: markdownProfile });
  if (!stripped.ok) throw new TrustError("TRUST_RENOWN_PROJECTION_INVALID");
  const passages = projectedRows.map(row => {
    const written = writtenTags(projected.graph, row.id);
    return { id: idBySequence.get(row.id)!, sequenceId: row.id, parent: row.sequence[0] === null ? null : idBySequence.get(row.sequence[0]) ?? null, children: children.get(row.id) ?? [], source: exposed.subarray(row.span!.startByte, row.span!.endByte).toString("utf8"), text: row.sequence[1], span: row.span!, written, scope: fullTags(projected.graph, row.id), annotations: written.map(tag => metaTree(projected.graph, tag.occurrence)) };
  });
  return freeze({ schema: "trust-document-projection@1", resource, edition: contentDigest(disclosed), source: disclosed, text: stripped.output, passages });
}
