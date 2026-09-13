import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
const root = process.cwd(), protocol = await import(resolve(root, ".soverain-dev/standalone-trust/artifact/standalone-protocol.mjs")), renown = await import(resolve(root, ".soverain-dev/standalone-trust/artifact/standalone-renown.mjs"));
const identity = protocol.createRoot(), signer = protocol.delegateDevice(identity, "conformance-fixture", "2026-09-10T00:00:00.000Z", "2027-09-10T00:00:00.000Z"), content = "frozen provenance\n";
const files = [{ id: "f0", name: "sample.txt", mediaType: "text/plain", digest: protocol.hash(content), size: Buffer.byteLength(content) }];
const release = protocol.createRelease(signer, files, { now: "2026-09-10T00:00:00.000Z", subject: "fixture-1", claims: renown.automaticClaims(files) });
const fixture = { schema: "trust-conformance@1", now: "2026-09-10T12:00:00.000Z", publicRoot: identity.publicKey, issuer: identity.house, content, release, releaseId: protocol.releaseId(release), canonicalManifest: protocol.canonical(release.manifest), canonicalSorting: { input: { "10": 10, "2": 2, "二": "text", "😀": "smile" }, expected: '{"10":10,"2":2,"二":"text","😀":"smile"}' } };
const directory = resolve(root, "packages/trust-core/test/fixtures/standalone"); await mkdir(directory, { recursive: true }); await writeFile(resolve(directory, "v1.json"), JSON.stringify(fixture, null, 2) + "\n");
