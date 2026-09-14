import { expect, test } from "bun:test";
import { LocalMeshBroker } from "../src/broker.js";
import { canonicalJson } from "../src/validation.js";
import { contentDigest } from "../src/projection.js";
test("a non-browser broker binds its tool identity and rejects cross-application grants", () => {
  const value = { hello: "world" }, revision = contentDigest(canonicalJson(value)), permission = { resource: "resource", revision, operations: ["mesh.read"] as const, expiresAt: "2027-01-01T00:00:00.000Z", grant: null };
  const broker = new LocalMeshBroker("domain", { principal: "owner", permissions: [permission] }, () => ({ now: "2026-09-10T00:00:00.000Z", publicKey: () => null, parent: () => null, revoked: () => false }), () => {}, "independent-tool");
  const ground = broker.ground({ definition: "mesh-resource", domainId: "domain", principal: { principal: "owner", tool: "independent-tool" } });
  expect(ground.ok).toBe(true); expect(broker.ground({ definition: "mesh-resource", domainId: "domain", principal: { principal: "owner", tool: "wholenest" } }).ok).toBe(false);
  if (ground.ok) { expect(broker.isCurrent(ground.grant)).toBe(true); expect(broker.isCurrent({ ...ground.grant, principal: { ...ground.grant.principal, tool: "forged" } })).toBe(false); }
});
