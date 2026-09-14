import { afterEach, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { EncryptedRecordStore, InjectedKeyProvider } from "@soverain/private-store";

import { makeActionProposal } from "../src/agent-records.ts";
import { ConnectorGrantRegistry } from "../src/connector-grants.ts";

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function proposal() {
  return makeActionProposal({
    proposalId: "proposal-1", taskId: "task-1", kind: "purchase", adapter: "guarded-browser/purchase@1",
    exactPayloadBase64: Buffer.from("payload").toString("base64"), expectedTerms: { price: "USD 20" },
    connectorScopes: ["merchant:shop"], effectCeiling: { maxRequests: 1, maxAmountMinor: 2000, currency: "USD", allowedOrigins: ["https://shop.example"] },
    idempotencyKey: "order-1", preparedAt: "2026-09-02T14:00:00.000Z", expiresAt: "2026-09-02T14:10:00.000Z",
  });
}

describe("encrypted standing connector grants", () => {
  test("permits only proposals inside the adapter, scope, origin, amount, request, and time ceiling", () => {
    const root = mkdtempSync(join(tmpdir(), "reckon-connector-grant-"));
    roots.push(root);
    const records = new EncryptedRecordStore(root, new InjectedKeyProvider({ id: "test", bytes: Buffer.alloc(32, 11) }));
    const grants = new ConnectorGrantRegistry(records);
    grants.grant({
      adapter: proposal().adapter, connectorScopes: ["merchant:shop"],
      effectCeiling: { maxRequests: 1, maxAmountMinor: 2500, currency: "USD", allowedOrigins: ["https://shop.example"] },
      grantedAt: "2026-09-02T13:00:00.000Z", expiresAt: "2026-09-02T15:00:00.000Z",
    });
    expect(grants.assertAllows(proposal(), "2026-09-02T14:01:00.000Z").adapter).toBe(proposal().adapter);
    expect(() => grants.assertAllows({ ...proposal(), connectorScopes: ["merchant:other"] }, "2026-09-02T14:01:00.000Z")).toThrow("scopes");
    expect(() => grants.assertAllows({ ...proposal(), effectCeiling: { ...proposal().effectCeiling, maxAmountMinor: 3000 } }, "2026-09-02T14:01:00.000Z")).toThrow("amount");
    expect(() => grants.assertAllows(proposal(), "2026-09-02T15:00:00.000Z")).toThrow("expired");
  });

  test("rejects a proposal naming an origin, or a request ceiling, the standing grant does not allow", () => {
    const root = mkdtempSync(join(tmpdir(), "reckon-connector-grant-ceilings-"));
    roots.push(root);
    const records = new EncryptedRecordStore(root, new InjectedKeyProvider({ id: "test", bytes: Buffer.alloc(32, 13) }));
    const grants = new ConnectorGrantRegistry(records);
    grants.grant({
      adapter: proposal().adapter, connectorScopes: ["merchant:shop"],
      effectCeiling: { maxRequests: 1, maxAmountMinor: 2500, currency: "USD", allowedOrigins: ["https://shop.example"] },
      grantedAt: "2026-09-02T13:00:00.000Z", expiresAt: "2026-09-02T15:00:00.000Z",
    });
    // the grant only allows https://shop.example; a proposal naming a second, unlisted origin
    // must be rejected even though every other term (scopes, amount, requests) is within bounds
    expect(() => grants.assertAllows(
      { ...proposal(), effectCeiling: { ...proposal().effectCeiling, allowedOrigins: ["https://shop.example", "https://attacker.example"] } },
      "2026-09-02T14:01:00.000Z",
    )).toThrow("origins");
    // the grant caps requests at 1; a proposal asking for more must be rejected even though
    // its scopes, amount, and origins are all within the grant
    expect(() => grants.assertAllows(
      { ...proposal(), effectCeiling: { ...proposal().effectCeiling, maxRequests: 2 } },
      "2026-09-02T14:01:00.000Z",
    )).toThrow("request ceiling");
  });

  test("keeps grant terms encrypted and revokes explicitly", () => {
    const root = mkdtempSync(join(tmpdir(), "reckon-connector-grant-encrypted-"));
    roots.push(root);
    const records = new EncryptedRecordStore(root, new InjectedKeyProvider({ id: "test", bytes: Buffer.alloc(32, 12) }));
    const grants = new ConnectorGrantRegistry(records);
    grants.grant({
      adapter: proposal().adapter, connectorScopes: ["merchant:unique-private-scope"], effectCeiling: proposal().effectCeiling,
      grantedAt: "2026-09-02T13:00:00.000Z", expiresAt: "2026-09-02T15:00:00.000Z",
    });
    const adapterDigest = createHash("sha256").update(JSON.stringify(proposal().adapter)).digest("hex");
    const bytes = readFileSync(join(root, "records", `connector-grant-${adapterDigest}.private`));
    expect(bytes.includes(Buffer.from("unique-private-scope"))).toBe(false);
    grants.revoke(proposal().adapter);
    expect(grants.get(proposal().adapter)).toBeNull();
  });
});
