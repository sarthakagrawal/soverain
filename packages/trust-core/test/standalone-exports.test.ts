import { expect, test } from "bun:test";
import { hash, createRoot } from "@soverain/trust-core/protocol";
import { TrustClient } from "@soverain/trust-core/client";
import { wholenestTrust, provenanceLabel } from "@soverain/trust-core/wholenest";
test("declared public subexports support an independent client and optional Wholenest adapter", async () => {
  expect(hash("hello")).toHaveLength(64); expect(createRoot().house).toMatch(/^h-[a-f0-9]{64}$/);
  const seen: string[] = [], client = new TrustClient(async request => { seen.push(request.method); return { schema: "trust-local-reply@1", id: request.id, ok: true, value: { protocol: "trust/1", nativeContainment: "not-established" } }; });
  expect(await wholenestTrust(client).capabilities()).toMatchObject({ nativeContainment: "not-established" }); expect(seen).toEqual(["capabilities"]);
  expect(provenanceLabel({ release: "fixture", issuer: "fixture", signature: "verified", identity: "pinned", content: "verified", semantics: "verified", keyStatus: "unknown", statusAsOf: null })).toContain("current key status unknown");
  for (const keyStatus of ["expired", "not-yet-valid"] as const) expect(provenanceLabel({ release: "fixture", issuer: "fixture", signature: "verified", identity: "pinned", content: "verified", semantics: "verified", keyStatus, statusAsOf: null })).toContain(keyStatus === "expired" ? "certificate expired" : "certificate not yet valid");
});
