import { createHash } from "node:crypto";

import { canonicalJson, type EncryptedRecordStore } from "@soverain/private-store";

import { type ActionProposal, type EffectCeiling } from "./agent-records.js";

export interface StandingConnectorGrant {
  readonly schema: "soverain/reckon-connector-grant@1";
  readonly adapter: string;
  readonly connectorScopes: readonly string[];
  readonly effectCeiling: EffectCeiling;
  readonly grantedAt: string;
  readonly expiresAt: string;
  readonly digest: string;
}

function digestOf(value: unknown): string {
  return createHash("sha256").update(canonicalJson(value), "utf8").digest("hex");
}

function recordId(adapter: string): string {
  return `connector-grant-${digestOf(adapter)}`;
}

function unique(values: readonly string[], label: string): void {
  if (new Set(values).size !== values.length) throw new Error(`${label} must not contain duplicates`);
}

function assertOrigin(value: string): void {
  const url = new URL(value);
  if (url.origin !== value || url.protocol !== "https:" || url.username !== "" || url.password !== "") {
    throw new Error(`Connector grant origin is not a canonical HTTPS origin: ${value}`);
  }
}

function makeGrant(input: Omit<StandingConnectorGrant, "schema" | "digest">): StandingConnectorGrant {
  if (input.adapter.trim() === "") throw new Error("Connector grant adapter must not be empty");
  if (!Number.isFinite(Date.parse(input.grantedAt)) || !Number.isFinite(Date.parse(input.expiresAt)) || Date.parse(input.expiresAt) <= Date.parse(input.grantedAt)) {
    throw new Error("Connector grant expiry must follow its grant time");
  }
  unique(input.connectorScopes, "Connector grant scopes");
  unique(input.effectCeiling.allowedOrigins, "Connector grant origins");
  for (const origin of input.effectCeiling.allowedOrigins) assertOrigin(origin);
  if (!Number.isInteger(input.effectCeiling.maxRequests) || input.effectCeiling.maxRequests < 1) throw new Error("Connector grant request ceiling must be positive");
  if (input.effectCeiling.maxAmountMinor !== null && (!Number.isInteger(input.effectCeiling.maxAmountMinor) || input.effectCeiling.maxAmountMinor < 0)) {
    throw new Error("Connector grant amount ceiling is invalid");
  }
  const unsigned = { schema: "soverain/reckon-connector-grant@1" as const, ...input };
  return { ...unsigned, digest: digestOf(unsigned) };
}

function assertGrant(grant: StandingConnectorGrant): void {
  const rebuilt = makeGrant({
    adapter: grant.adapter,
    connectorScopes: grant.connectorScopes,
    effectCeiling: grant.effectCeiling,
    grantedAt: grant.grantedAt,
    expiresAt: grant.expiresAt,
  });
  if (grant.schema !== rebuilt.schema || grant.digest !== rebuilt.digest) throw new Error("Standing connector grant is invalid or changed");
}

export class ConnectorGrantRegistry {
  readonly #records: EncryptedRecordStore;

  constructor(records: EncryptedRecordStore) {
    this.#records = records;
  }

  grant(input: Omit<StandingConnectorGrant, "schema" | "digest">): StandingConnectorGrant {
    const grant = makeGrant(input);
    this.#records.putJson(recordId(grant.adapter), grant);
    return grant;
  }

  get(adapter: string): StandingConnectorGrant | null {
    const grant = this.#records.getJson<StandingConnectorGrant>(recordId(adapter));
    if (grant === null) return null;
    assertGrant(grant);
    return grant;
  }

  revoke(adapter: string): void {
    this.#records.deleteRecord(recordId(adapter));
  }

  assertAllows(proposal: ActionProposal, at = new Date().toISOString()): StandingConnectorGrant {
    const grant = this.get(proposal.adapter);
    if (grant === null) throw new Error(`No standing connector grant exists for ${proposal.adapter}`);
    if (Date.parse(at) >= Date.parse(grant.expiresAt) || Date.parse(proposal.expiresAt) > Date.parse(grant.expiresAt)) throw new Error("Standing connector grant is expired or ends before the proposal");
    if (proposal.connectorScopes.some((scope) => !grant.connectorScopes.includes(scope))) throw new Error("Action proposal exceeds its standing connector scopes");
    if (proposal.effectCeiling.allowedOrigins.some((origin) => !grant.effectCeiling.allowedOrigins.includes(origin))) throw new Error("Action proposal exceeds its standing connector origins");
    if (proposal.effectCeiling.maxRequests > grant.effectCeiling.maxRequests) throw new Error("Action proposal exceeds its standing request ceiling");
    if (grant.effectCeiling.maxAmountMinor !== null && (proposal.effectCeiling.maxAmountMinor === null || proposal.effectCeiling.maxAmountMinor > grant.effectCeiling.maxAmountMinor)) {
      throw new Error("Action proposal exceeds its standing amount ceiling");
    }
    if (grant.effectCeiling.currency !== null && proposal.effectCeiling.currency !== grant.effectCeiling.currency) throw new Error("Action proposal currency differs from its standing connector grant");
    return grant;
  }
}
