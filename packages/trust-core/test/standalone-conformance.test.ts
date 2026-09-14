import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { canonical, hash } from "../src/protocol-codec.js";
import { verifyRelease } from "../src/protocol-release.js";
import { verifyRenownClaims } from "../src/standalone-renown.js";
test("the fixed wire vector retains its signature, manifest digest, and exact protected scope", async () => {
  const fixture = JSON.parse(await readFile(resolve(process.cwd(), "packages/trust-core/test/fixtures/standalone/v1.json"), "utf8"));
  const checked = verifyRelease(fixture.release, { now: fixture.now, expectedIssuer: fixture.issuer, pinnedRoots: new Map([[fixture.issuer, fixture.publicRoot]]) }, verifyRenownClaims);
  expect(checked.verification.release).toBe(fixture.releaseId); expect(checked.verification.semantics).toBe("verified"); expect(canonical(fixture.release.manifest)).toBe(fixture.canonicalManifest); expect(hash(fixture.content)).toBe(fixture.release.manifest.files[0].digest); expect(canonical(fixture.canonicalSorting.input)).toBe(fixture.canonicalSorting.expected);
});
