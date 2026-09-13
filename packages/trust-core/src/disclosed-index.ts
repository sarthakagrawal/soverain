import { markdownProfile, parseDocument, type DocumentId } from "@soverain/renown-core";
import { openIndex, indexDocumentInputs, EMPTY_ENVIRONMENT, parseSelector, queryWritten, queryScope } from "@soverain/renown-index";
import { resourceAddress } from "./address.js";
import type { DocumentProjection } from "./projection.js";
import { TrustError } from "./validation.js";

/** {<Only already-authorized projections enter this in-memory canonical index. The public gateway and local catalog use separate instances; filesystem discovery and private-source access are absent from this class. Exact Renown selectors retain canonical written and scope semantics. ^invariant ^disclosed-index>} */
export class DisclosedRenownIndex {
  readonly #handle = openIndex({ db: ":memory:", env: {} });
  constructor(readonly corpusIdentity: string) {}
  replace(projections: readonly DocumentProjection[]): void {
    const byIdentity = new Map(projections.map(projection => [resourceAddress({ ...projection.resource, revision: projection.edition }), projection]));
    const input = [...byIdentity].map(([identity, projection]) => ({ documentId: identity as DocumentId, source: projection.source, parser: { profileName: markdownProfile.name, parse: (source: string, documentId: DocumentId) => parseDocument(source, { documentId, profile: markdownProfile }) } }));
    const result = indexDocumentInputs(this.#handle, this.corpusIdentity, input, EMPTY_ENVIRONMENT);
    if (!result.ok || result.report.failed) throw new TrustError("TRUST_INDEX_INVALID");
  }
  select(selector: string, mode: "written" | "scope" = "written"): ReadonlySet<string> {
    return new Set(this.matchCounts(selector, mode).keys());
  }
  /** {<Relevance counts canonical matching sequences once each. Integer counts are exact, deterministic and attributable to the selected Renown query; they confer no capability and are never pooled with Will. ^contract ^query-relevance>} */
  matchCounts(selector: string, mode: "written" | "scope" = "written"): ReadonlyMap<string, number> {
    const parsed = parseSelector(selector); if (!parsed.ok) throw new TrustError("TRUST_SELECTOR_INVALID");
    const result = mode === "scope" ? queryScope(this.#handle, this.corpusIdentity, parsed.selector, { corpusIdentity: "explicit" }) : queryWritten(this.#handle, this.corpusIdentity, parsed.selector, { corpusIdentity: "explicit" });
    if (!result.ok) throw new TrustError("TRUST_QUERY_INVALID");
    const counts = new Map<string, number>();
    for (const match of result.matches) counts.set(match.span.path, (counts.get(match.span.path) ?? 0) + 1);
    return counts;
  }
  close(): void { this.#handle.close(); }
}

export function passageRelevance(projection: DocumentProjection, query: string, tags: readonly string[] = []): number {
  const needle = query.toLocaleLowerCase();
  if (!needle && !tags.length) return 0;
  const count = projection.passages.filter(passage => (!needle || passage.text.toLocaleLowerCase().includes(needle)) && (!tags.length || passage.written.some(tag => tags.includes(String(tag.name))))).length;
  return count || (needle && !tags.length && projection.text.toLocaleLowerCase().includes(needle) ? 1 : 0);
}
