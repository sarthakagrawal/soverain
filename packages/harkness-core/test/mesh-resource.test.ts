import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { scope, andScope, neutralScope } from "../src/scope.ts";
import { groundMeshResources, releaseMeshPayload, type GroundedMeshScope, type MeshResourceBroker, type MeshAuthorityGrant, type MeshAuditRecord } from "../src/mesh-resource.ts";

const resource = `trust://h-${"a".repeat(64)}/documents/test`;
const body = new TextEncoder().encode("only the authorized projection");
const revision = createHash("sha256").update(body).digest("hex");
const principal = { principal: "reader", tool: "wholenest" };
const read = scope({ noun: "mesh-read", guidance: "{<Read the approved snapshot. ^contract>}", operations: ["mesh.read"], resources: { op: "eq", field: "resource", value: resource } });

function setup() {
  let current = true;
  let time = "2026-09-08T12:00:00Z";
  let revokeDuringRelease = false;
  const records: MeshAuditRecord[] = [];
  let released = 0;
  const grant: MeshAuthorityGrant = { domainId: "house:owner", principal, groundingRevision: "1", localPolicyDigest: "b".repeat(64), delegationDigests: [], expiresAt: "2026-09-09T12:00:00Z", resources: [{ resource, revision, operations: ["mesh.read"] }] };
  const broker: MeshResourceBroker = {
    ground: () => ({ ok: true, grant }),
    isCurrent: () => current,
    release: (_grant, _action, bytes) => { if (revokeDuringRelease) current = false; if (!current) throw new Error("revoked"); released++; return bytes; },
  };
  const options = { principal, clock: { now: () => time }, sink: { append: (record: MeshAuditRecord) => records.push(record) } };
  const outcome = groundMeshResources(read, "house:owner", broker, options);
  if (!outcome.ok) throw new Error(outcome.reason);
  return { scope: outcome.scope, broker, options, records, grant, revoke: () => { current = false; }, expire: () => { time = "2026-09-09T12:00:00Z"; }, race: () => { revokeDuringRelease = true; }, released: () => released };
}

describe("grounded mesh resources", () => {
  test("releases only digest-bound bytes and audits without claiming an OS sandbox", () => {
    const context = setup();
    expect(releaseMeshPayload(context.scope, { operation: "mesh.read", resource, revision }, body)).toEqual(body);
    expect(context.released()).toBe(1);
    expect(context.scope.manifest.resourceEnforcement).toBe("broker");
    expect(context.records.map(record => record.kind)).toEqual(["mesh-grounding", "mesh-decision", "mesh-release"]);
    expect(() => releaseMeshPayload(context.scope, { operation: "mesh.read", resource, revision }, new TextEncoder().encode("private original"))).toThrow("mesh-payload-revision-mismatch");
  });
  test("denies unknown operations, unknown resources, changed editions and local-policy widening", () => {
    const context = setup();
    expect(context.scope.allows({ operation: "proc.exec", resource, revision }).reason).toBe("unknown-operation");
    expect(context.scope.allows({ operation: "mesh.read", resource: resource + "-other", revision }).reason).toBe("unknown-resource");
    expect(context.scope.allows({ operation: "mesh.read", resource, revision: "f".repeat(64) }).reason).toBe("stale-resource");
    expect(context.scope.allows({ operation: "mesh.publish", resource, revision }).reason).toBe("local-policy-denied");
  });
  test("refuses stale, expired, forged and revoked-during-release scopes", () => {
    const first = setup(); first.revoke();
    expect(() => releaseMeshPayload(first.scope, { operation: "mesh.read", resource, revision }, body)).toThrow("stale-grounding");
    const second = setup(); second.expire();
    expect(() => releaseMeshPayload(second.scope, { operation: "mesh.read", resource, revision }, body)).toThrow("expired");
    const third = setup(); third.race();
    expect(() => releaseMeshPayload(third.scope, { operation: "mesh.read", resource, revision }, body)).toThrow("revoked");
    expect(third.released()).toBe(0);
    expect(() => releaseMeshPayload({ ...third.scope } as GroundedMeshScope, { operation: "mesh.read", resource, revision }, body)).toThrow("ungrounded");
  });
  test("composition cannot acquire a grant, and neutral templates never ground", () => {
    const context = setup();
    expect(groundMeshResources(neutralScope, "house:owner", context.broker, context.options).ok).toBe(false);
    expect(groundMeshResources(read, "house:other", context.broker, context.options).ok).toBe(false);
    const narrower = scope({ noun: "mesh-publish", guidance: "{<Only publication. ^constraint>}", operations: ["mesh.publish"], resources: { op: "always" } });
    const result = groundMeshResources(andScope(read, narrower), "house:owner", context.broker, context.options);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.scope.allows({ operation: "mesh.read", resource, revision }).reason).toBe("scope-denied");
  });
});
