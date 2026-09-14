import { signMessage, verifyMessage, publicHouse, type SigningIdentity, type SignedEnvelope } from "./identity.js";
import { formatMeshAddress, parseMeshAddress } from "./address.js";
import { houseId, identifier, instant, object, text, TrustError } from "./validation.js";

export interface AliasBinding { readonly schema: "trust-alias@1"; readonly alias: string; readonly house: string; readonly serial: number; readonly expiresAt: string; readonly publicOrigin: string | null; }
export interface AliasAuthority { readonly namespace: string; readonly signingKey: string; }
export interface AliasDirectoryState { readonly envelopes: readonly SignedEnvelope[]; readonly revoked: readonly string[]; }
function hostname(value: unknown): string {
  const name = text(value, 253);
  if (name !== name.toLowerCase() || !name.split(".").every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) throw new TrustError("TRUST_ALIAS_INVALID");
  return name;
}
export function publicOrigin(value: unknown): string {
  const url = new URL(text(value));
  if (url.protocol !== "https:" || url.username || url.password || url.port || url.pathname !== "/" || url.search || url.hash) throw new TrustError("TRUST_PUBLIC_ORIGIN_INVALID");
  return url.origin;
}
function parseBinding(value: unknown): AliasBinding {
  const row = object(value, ["schema", "alias", "house", "serial", "expiresAt", "publicOrigin"]);
  if (row.schema !== "trust-alias@1" || !Number.isSafeInteger(row.serial) || Number(row.serial) < 1) throw new TrustError("TRUST_ALIAS_BINDING_INVALID");
  return { schema: "trust-alias@1", alias: hostname(row.alias), house: houseId(row.house), serial: Number(row.serial), expiresAt: instant(row.expiresAt), publicOrigin: row.publicOrigin === null ? null : publicOrigin(row.publicOrigin) };
}
export function signAlias(identity: SigningIdentity, binding: AliasBinding, now: string): SignedEnvelope {
  const body = parseBinding(binding);
  return signMessage(identity, { audience: identity.house, issuedAt: instant(now), expiresAt: body.expiresAt, kind: "alias", body });
}

/** {<Alias authority is explicitly pinned per namespace. Resolution verifies the signature, expiry and monotone serial; aliases never become house identity and never trigger DNS or keyword search. Public-origin configuration does not assert that DNS has been activated. ^invariant ^mesh-naming>} */
export class AliasDirectory {
  #bindings = new Map<string, { binding: AliasBinding; envelope: SignedEnvelope }>();
  #revoked = new Set<string>();
  constructor(private readonly authorities: readonly AliasAuthority[], private readonly now: () => string) { for (const authority of authorities) { hostname(authority.namespace); publicHouse(authority.signingKey); } }
  snapshot(): AliasDirectoryState { return structuredClone({ envelopes: [...this.#bindings.values()].map(entry => entry.envelope), revoked: [...this.#revoked] }); }
  list(): readonly AliasBinding[] { return [...this.#bindings.values()].filter(entry => !this.#revoked.has(entry.binding.alias)).map(entry => structuredClone(entry.binding)); }
  restore(state: AliasDirectoryState): void { for (const envelope of state.envelopes) this.#accept(envelope, true); for (const alias of state.revoked) this.revoke(alias); }
  accept(envelope: SignedEnvelope): AliasBinding { return this.#accept(envelope, false); }
  #accept(envelope: SignedEnvelope, restoring: boolean): AliasBinding {
    const hinted = JSON.parse(Buffer.from(envelope.payload, "base64").toString("utf8")), alias = hostname(hinted.body?.alias);
    const authority = this.authorities.filter(authority => alias === authority.namespace || alias.endsWith(`.${authority.namespace}`)).sort((a, b) => b.namespace.length - a.namespace.length)[0];
    if (!authority) throw new TrustError("TRUST_ALIAS_AUTHORITY_UNKNOWN");
    const time = restoring ? new Date(Math.min(Date.parse(this.now()), Date.parse(instant(hinted.expiresAt)) - 1)).toISOString() : this.now();
    const message = verifyMessage(envelope, authority.signingKey, publicHouse(authority.signingKey), time), binding = parseBinding(message.body);
    if (message.kind !== "alias" || message.expiresAt !== binding.expiresAt) throw new TrustError("TRUST_ALIAS_BINDING_INVALID");
    const previous = this.#bindings.get(alias)?.binding;
    if (previous && binding.serial <= previous.serial) throw new TrustError("TRUST_ALIAS_ROLLBACK");
    this.#bindings.set(alias, { binding, envelope }); this.#revoked.delete(alias); return binding;
  }
  revoke(alias: string): void { this.#revoked.add(hostname(alias)); }
  resolve(address: string): string {
    const parsed = parseMeshAddress(address); if (parsed.authorityKind !== "alias") return formatMeshAddress(parsed);
    const entry = this.#bindings.get(parsed.authority);
    if (!entry || this.#revoked.has(parsed.authority) || Date.parse(entry.binding.expiresAt) <= Date.parse(this.now())) throw new TrustError("TRUST_ALIAS_UNAVAILABLE");
    return formatMeshAddress({ ...parsed, authority: entry.binding.house, authorityKind: "house" });
  }
}
export function publicationAddress(origin: string, id: string, selection: { readonly lens?: string; readonly hue?: string; readonly passage?: string } = {}): string {
  const url = new URL(`/p/${identifier(id)}`, publicOrigin(origin));
  if (selection.lens) url.searchParams.set("lens", identifier(selection.lens));
  if (selection.hue) url.searchParams.set("hue", identifier(selection.hue));
  if (selection.passage) url.hash = identifier(selection.passage);
  return url.href;
}
