export interface MeshWillEvaluation {
  readonly schema: "trust-will-view@1";
  readonly resource: string;
  readonly evaluatorHouse: string;
  readonly tide: string;
  readonly asOf: string;
  readonly principle: string;
  readonly principleRevision: string;
  readonly principleDigest: string;
  readonly status: "complete" | "insufficient";
  readonly exactValue: string;
  readonly verification: "canonical-replay";
}
export interface MeshWillAdapter {
  project(resource: string, evaluatorHouse: string, tide: unknown): MeshWillEvaluation;
  order(resources: readonly string[], evaluatorHouse: string, evaluations: readonly MeshWillEvaluation[]): readonly string[];
  close?(): void;
}

/** {<Shape validation does not replay or authenticate an evaluation. Public views are historical data explicitly released by their publisher; local verified views must still be derived from the canonical ledger. ^contract ^will-view>} */
export function parseMeshWillEvaluation(input: unknown): MeshWillEvaluation {
  const row = object(input, ["schema", "resource", "evaluatorHouse", "tide", "asOf", "principle", "principleRevision", "principleDigest", "status", "exactValue", "verification"]);
  const resource = text(row.resource), address = parseMeshAddress(resource);
  const exactValue = text(row.exactValue, 4096);
  if (row.schema !== "trust-will-view@1" || row.verification !== "canonical-replay" || !["complete", "insufficient"].includes(String(row.status)) || address.authorityKind !== "house" || address.kind === "library" || address.revision || address.lens || address.hue || address.view || address.passage || formatMeshAddress(address) !== resource || !/^-?(?:0|[1-9][0-9]*)\/[1-9][0-9]*$/.test(exactValue)) throw new TrustError("TRUST_WILL_VIEW_INVALID");
  return freeze({ schema: "trust-will-view@1", resource, evaluatorHouse: text(row.evaluatorHouse, 512), tide: text(row.tide, 256), asOf: instant(row.asOf), principle: text(row.principle, 512), principleRevision: text(row.principleRevision, 256), principleDigest: sha256Digest(row.principleDigest), status: row.status as "complete" | "insufficient", exactValue, verification: "canonical-replay" });
}
import { parseMeshAddress, formatMeshAddress } from "./address.js";
import { freeze, instant, object, sha256Digest, text, TrustError } from "./validation.js";
