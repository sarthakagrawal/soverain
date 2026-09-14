import { freeze, houseId, identifier, object, sha256Digest, text, TrustError } from "./validation.js";

export const RESOURCE_KINDS = ["documents", "collections", "lenses", "hues", "scopes", "will"] as const;
export type ResourceKind = (typeof RESOURCE_KINDS)[number];
export interface ResourceIdentity { readonly houseId: string; readonly kind: ResourceKind; readonly id: string; }
export interface ResourceRef extends ResourceIdentity { readonly revision: string; }
export interface MeshAddress {
  readonly schema: "trust-address@1";
  readonly authority: string;
  readonly authorityKind: "local" | "house" | "alias";
  readonly kind: ResourceKind | "library";
  readonly id: string | null;
  readonly revision: string | null;
  readonly lens: string | null;
  readonly hue: string | null;
  readonly view: string | null;
  readonly passage: string | null;
}

function resourceKind(value: unknown): ResourceKind {
  if (!(RESOURCE_KINDS as readonly unknown[]).includes(value)) throw new TrustError("TRUST_RESOURCE_KIND_INVALID");
  return value as ResourceKind;
}

export function parseResourceIdentity(value: unknown): ResourceIdentity {
  const row = object(value, ["houseId", "kind", "id"]);
  return freeze({ houseId: houseId(row.houseId), kind: resourceKind(row.kind), id: identifier(row.id) });
}

export function parseResourceRef(value: unknown): ResourceRef {
  const row = object(value, ["houseId", "kind", "id", "revision"]);
  return freeze({ ...parseResourceIdentity({ houseId: row.houseId, kind: row.kind, id: row.id }), revision: sha256Digest(row.revision) });
}

function selection(value: string, kind: "lenses" | "hues"): string {
  if (!value.startsWith("trust://")) return identifier(value);
  const ref = parseMeshAddress(value);
  if (ref.kind !== kind || ref.authorityKind === "alias" || ref.lens || ref.hue || ref.view || ref.passage) throw new TrustError("TRUST_SELECTION_INVALID");
  return formatMeshAddress(ref);
}

export function parseMeshAddress(input: string): MeshAddress {
  text(input, 8192);
  if (!/^trust:\/\//.test(input) || /[\\\s]/u.test(input)) throw new TrustError("TRUST_ADDRESS_INVALID");
  const rawPath = input.slice(8).split(/[?#]/, 1)[0]!;
  if (/%(?:2e|2f|5c|00|25)/i.test(rawPath)) throw new TrustError("TRUST_PATH_INVALID");
  let uri: URL;
  try { uri = new URL(input); } catch { throw new TrustError("TRUST_ADDRESS_INVALID"); }
  if (uri.username || uri.password || uri.port || !uri.hostname || uri.hostname !== uri.hostname.toLowerCase()) throw new TrustError("TRUST_AUTHORITY_INVALID");
  const authority = uri.hostname;
  const authorityKind = authority === "local" ? "local" : /^h-[a-f0-9]{64}$/.test(authority) ? "house" : "alias";
  if (authorityKind === "alias" && (authority.length > 253 || !authority.split(".").every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) || authority.startsWith("h-"))) throw new TrustError("TRUST_AUTHORITY_INVALID");
  const rawSegments = rawPath.slice(rawPath.indexOf("/") + 1).split("/");
  if (rawSegments.some(segment => segment === "." || segment === "..")) throw new TrustError("TRUST_PATH_INVALID");
  let segments: string[];
  try { segments = uri.pathname.split("/").slice(1).map(decodeURIComponent); } catch { throw new TrustError("TRUST_PATH_INVALID"); }
  let kind: ResourceKind | "library";
  let id: string | null;
  if (segments.length === 1 && segments[0] === "library") { kind = "library"; id = null; }
  else if (segments.length === 2) { kind = resourceKind(segments[0]); id = identifier(segments[1]); }
  else throw new TrustError("TRUST_PATH_INVALID");
  for (const key of uri.searchParams.keys()) if (!["rev", "lens", "hue", "view"].includes(key) || uri.searchParams.getAll(key).length !== 1) throw new TrustError("TRUST_QUERY_INVALID");
  let passage: string | null = null;
  try { passage = uri.hash ? identifier(decodeURIComponent(uri.hash.slice(1))) : null; } catch { throw new TrustError("TRUST_PASSAGE_INVALID"); }
  const revision = uri.searchParams.has("rev") ? sha256Digest(uri.searchParams.get("rev")) : null;
  const lens = uri.searchParams.has("lens") ? selection(uri.searchParams.get("lens")!, "lenses") : null;
  const hue = uri.searchParams.has("hue") ? selection(uri.searchParams.get("hue")!, "hues") : null;
  const view = uri.searchParams.has("view") ? identifier(uri.searchParams.get("view")) : null;
  if (view && !hue) throw new TrustError("TRUST_VIEW_REQUIRES_HUE");
  if (kind === "library" && (revision || passage)) throw new TrustError("TRUST_LIBRARY_EDITION_INVALID");
  if (passage && !revision) throw new TrustError("TRUST_PASSAGE_REQUIRES_EDITION");
  return freeze({ schema: "trust-address@1", authority, authorityKind, kind, id, revision, lens, hue, view, passage });
}

export function formatMeshAddress(value: MeshAddress): string {
  const params = new URLSearchParams();
  if (value.revision) params.set("rev", value.revision);
  if (value.lens) params.set("lens", value.lens);
  if (value.hue) params.set("hue", value.hue);
  if (value.view) params.set("view", value.view);
  const query = params.toString();
  return `trust://${value.authority}/${value.kind}${value.id ? `/${encodeURIComponent(value.id)}` : ""}${query ? `?${query}` : ""}${value.passage ? `#${encodeURIComponent(value.passage)}` : ""}`;
}

export function resourceAddress(resource: ResourceIdentity | ResourceRef): string {
  const revision = "revision" in resource ? sha256Digest(resource.revision) : null;
  const identity = parseResourceIdentity({ houseId: resource.houseId, kind: resource.kind, id: resource.id });
  return formatMeshAddress({ schema: "trust-address@1", authority: identity.houseId, authorityKind: "house", kind: identity.kind, id: identity.id, revision, lens: null, hue: null, view: null, passage: null });
}

export function resourceKey(value: ResourceIdentity): string { return resourceAddress(value).split("?", 1)[0]!; }

/** {<Only an authenticated local catalog may translate file paths to opaque IDs. A wire address never accepts a filesystem path. ^invariant ^mesh-origin>} */
export function portableAddress(address: MeshAddress, identity: ResourceIdentity): string {
  if (address.authorityKind !== "local" || address.kind !== identity.kind || address.id !== identity.id) throw new TrustError("TRUST_LOCAL_MAPPING_INVALID");
  return formatMeshAddress({ ...address, authority: houseId(identity.houseId), authorityKind: "house" });
}
