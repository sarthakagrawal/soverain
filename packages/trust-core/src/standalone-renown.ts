import { markdownProfile, parseDocument, parseRagLexeme, type DocumentId } from "@soverain/renown-core";
import { canonical, demand, hash } from "./protocol-codec.js";
import type { ProtectedOccurrence, ReleaseFile, RenownClaims } from "./protocol-release.js";
import { projectDocument, type DisclosurePolicy } from "./projection.js";

export const PROVENANCE_DEFINITION = "#!renown/1.1\n{<A protected provenance occurrence binds the signed release issuer, the exact file digest, and the exact containing claim sequence. It establishes attributable origin, not factual truth, unique personhood, or access authority. ^definition ^provenance>}\n";
export const PROVENANCE_DEFINITION_DIGEST = hash(PROVENANCE_DEFINITION);
function occurrences(source: string, files: readonly ReleaseFile[], definitions: ReadonlyMap<string, string>): ProtectedOccurrence[] {
  const result = parseDocument(source, { documentId: "trust-claims" as DocumentId, profile: markdownProfile }); demand(result.ok, "TRUST_RENOWN_PARSE");
  const bytes = Buffer.from(source), out: ProtectedOccurrence[] = [];
  for (const row of result.graph.sequences.values()) {
    if (!row.span || row.virtualKind || result.graph.ragIds.has(row.id as never)) continue;
    const target = row.sequence[1].match(/(?:^|\n)file-id:[ \t]*([a-zA-Z0-9._-]+)(?:\n|$)/)?.[1] ?? (files.length === 1 ? files[0]!.id : null);
    for (const id of row.sequence[2]) {
      const rag = result.graph.sequences.get(id), parsed = rag ? parseRagLexeme(rag.sequence[1], result.graph.grammarVersion) : null;
      if (!rag?.span || !parsed || !definitions.has(parsed.name)) continue;
      demand(target && files.some(file => file.id === target), "TRUST_CLAIM_FILE");
      out.push({ rag: parsed.name, start: rag.span.startByte, end: rag.span.endByte, sequenceDigest: hash(bytes.subarray(row.span.startByte, row.span.endByte)), definitionDigest: definitions.get(parsed.name)!, file: target });
    }
  }
  return out;
}
/** {<The canonical Renown parser identifies the exact occurrence and containing sequence; text matching never establishes a protected rag. Unknown definition digests retain cryptographic evidence but are not reported semantically verified. ^contract ^protected-rag ^protocol-boundary>} */
export function attachRenownClaims(source: string, files: readonly ReleaseFile[]): RenownClaims {
  const protectedRags = occurrences(source, files, new Map([["provenance", PROVENANCE_DEFINITION_DIGEST]]));
  demand(protectedRags.length > 0, "TRUST_PROVENANCE_REQUIRED");
  return { profile: "renown/1.1", source, definitions: [{ digest: PROVENANCE_DEFINITION_DIGEST, source: PROVENANCE_DEFINITION }], protected: protectedRags };
}
export function automaticClaims(files: readonly ReleaseFile[]): RenownClaims {
  const source = `#!renown/1.1\n${files.map(file => `{<file-id: ${file.id}\ncontent-sha256: ${file.digest}\nThis machine-produced record binds the selected file to this signed release. ^provenance ^derived>}`).join("\n")}\n`;
  return attachRenownClaims(source, files);
}
export function verifyRenownClaims(claims: RenownClaims, files: readonly ReleaseFile[]): boolean {
  demand(claims.profile === "renown/1.1", "TRUST_CLAIMS_PROFILE");
  const definitions = new Map<string, string>();
  for (const occurrence of claims.protected) { const existing = definitions.get(occurrence.rag); demand(!existing || existing === occurrence.definitionDigest, "TRUST_AMBIGUOUS_DEFINITION"); definitions.set(occurrence.rag, occurrence.definitionDigest); }
  const recomputed = occurrences(claims.source, files, definitions);
  demand(canonical(recomputed) === canonical(claims.protected), "TRUST_OCCURRENCE_SCOPE");
  return [...definitions].every(([rag, digest]) => rag === "provenance" && digest === PROVENANCE_DEFINITION_DIGEST) && claims.protected.length > 0;
}
export function discloseRenown(source: string, owner: string, id: string, policies: readonly DisclosurePolicy[]): string {
  return projectDocument(source, { houseId: owner, kind: "documents", id }, policies).source;
}
