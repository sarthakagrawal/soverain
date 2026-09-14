import { expect, test } from "bun:test";
import { mkdtemp, mkdir, readFile, writeFile, symlink, readdir, rm } from "node:fs/promises";
import { resolve, join } from "node:path";
import { initializeTrust, TrustService, type ApplicationSession } from "../src/standalone-service.js";
import { grantId } from "../src/protocol-release.js";
import { hash } from "../src/protocol-codec.js";
const ROOT = process.cwd();

const password = "a-device-password-for-tests", recoveryPassword = "a-different-offline-password", now = "2026-09-10T12:00:00.000Z";
const all = ["release", "verify", "share", "receive", "export", "contact", "revoke", "rotate", "status", "list", "query", "publish"] as const;
test("two independent services share arbitrary bytes, preserve exact approval, and apply revocation", async () => {
  const root = await mkdtemp(resolve(ROOT, ".soverain-dev/standalone-trust/service-test-")), alicePath = join(root, "alice"), bobPath = join(root, "bob"), input = join(root, "source.bin"), bundle = join(root, "delivery.trust"), exported = join(root, "received.bin");
  await writeFile(input, Buffer.from([0, 1, 255, 128, 7]));
  const alice = await initializeTrust({ profile: alicePath, application: "sample", password, recoveryPassword, recoveryFile: join(root, "alice-recovery.json"), now });
  const bob = await initializeTrust({ profile: bobPath, application: "sample", password, recoveryPassword, recoveryFile: join(root, "bob-recovery.json"), now });
  const policy = (recipient: string, files: string[], outputs: string[]): ApplicationSession => ({ application: "sample", operations: all, approvedFiles: files, approvedOutputs: outputs, recipients: [recipient] });
  const a = await TrustService.open(alicePath, password, policy(bob.house, [input], [bundle]), () => now), b = await TrustService.open(bobPath, password, policy(alice.house, [bundle], [exported]), () => now);
  try {
    await a.approveContact(bob.contact, bob.house); await b.approveContact(alice.contact, alice.house);
    const made = await a.release([input]); expect(made.verification.semantics).toBe("verified");
    await writeFile(input, "later source revision");
    const shared = await a.share(made.verification.release, bob.house, bundle, { expiresAt: "2026-10-01T00:00:00.000Z" });
    const received = await b.receive(bundle); expect(received.content).toBe("verified"); expect(received.release).toBe(made.verification.release);
    await b.exportFile(received.release, "f0", exported); expect(await readFile(exported)).toEqual(Buffer.from([0, 1, 255, 128, 7]));
    await expect(b.receive(bundle)).rejects.toThrow("TRUST_TRANSFER_REPLAY");
    const proof = await a.revoke(grantId(shared.grant)); await b.importRevocation(proof, grantId(shared.grant)); await expect(b.verify(received.release)).rejects.toThrow("TRUST_ACCESS_UNAVAILABLE");
    const streamed = await a.shareStream(received.release, bob.house, "2026-10-01T00:00:00.000Z"); expect((await b.receiveStream(streamed.stream)).content).toBe("verified");
    const cancelled = await a.shareStream(received.release, bob.house, "2026-10-01T00:00:00.000Z"); await a.revoke(grantId(cancelled.grant)); await expect(b.receiveStream(cancelled.stream)).rejects.toThrow("TRUST_GRANT_REVOKED_OR_CYCLIC");
    const profileText = await readFile(join(alicePath, "account.json"), "utf8"); expect(profileText).not.toContain("privateKey");
    expect((await readdir(join(bobPath, "incoming"))).length).toBe(0);
  } finally { a.close(); b.close(); await rm(root, { recursive: true, force: true }); }
});
test("reaching a profile state limit refuses new releases without corrupting existing access", async () => {
  const root = await mkdtemp(resolve(ROOT, ".soverain-dev/standalone-trust/capacity-test-")), profile = join(root, "profile"), source = join(root, "file"); await writeFile(source, "retained");
  await initializeTrust({ profile, application: "capacity", password, recoveryPassword, recoveryFile: join(root, "recovery"), now });
  const service = await TrustService.open(profile, password, { application: "capacity", operations: ["release", "verify", "list"], approvedFiles: [source], approvedOutputs: [], recipients: [] }, () => now);
  try {
    const made = await service.release([source]), { unprotectSecret } = await import("../src/protocol-identity.js"), { unb64 } = await import("../src/protocol-codec.js"), { TrustStore } = await import("../src/standalone-storage.js");
    const account = unprotectSecret(await readFile(join(profile, "account.json"), "utf8"), password, "trust-local-account@1") as { storageKey: string }, store = await TrustStore.open(profile, unb64(account.storageKey));
    try { const state = await store.read("state") as { releases: string[] }; state.releases = [made.verification.release, ...Array.from({ length: 4095 }, (_, index) => hash(`existing-${index}`))]; await store.write("state", state); } finally { store.close(); }
    await expect(service.release([source])).rejects.toThrow("TRUST_STATE_LIMIT"); expect((await service.list()).releases).toHaveLength(4096); expect((await service.verify(made.verification.release)).content).toBe("verified");
  } finally { service.close(); await rm(root, { recursive: true, force: true }); }
});
test("unapproved inputs, symlink inputs, output replacement, and application impersonation are refused", async () => {
  const root = await mkdtemp(resolve(ROOT, ".soverain-dev/standalone-trust/policy-test-")), profile = join(root, "profile"), source = join(root, "allowed"), alias = join(root, "alias"), output = join(root, "existing");
  await writeFile(source, "allowed"); await writeFile(output, "preserve"); await symlink(source, alias);
  await initializeTrust({ profile, application: "one", password, recoveryPassword, recoveryFile: join(root, "recovery"), now });
  const policy: ApplicationSession = { application: "one", operations: all, approvedFiles: [alias], approvedOutputs: [output], recipients: [] };
  await expect(TrustService.open(profile, password, { ...policy, application: "forged" })).rejects.toThrow("TRUST_APPLICATION_DENIED");
  const service = await TrustService.open(profile, password, policy, () => now);
  try { await expect(service.release([source])).rejects.toThrow("TRUST_FILE_NOT_APPROVED"); await expect(service.release([alias])).rejects.toThrow("TRUST_SYMLINK"); expect(await readFile(output, "utf8")).toBe("preserve"); }
  finally { service.close(); }
  const exporter = await TrustService.open(profile, password, { ...policy, approvedFiles: [source] }, () => now);
  try { const made = await exporter.release([source]); await expect(exporter.exportFile(made.verification.release, "f0", output)).rejects.toThrow(); expect(await readFile(output, "utf8")).toBe("preserve"); expect(() => (exporter.session.approvedFiles as string[]).push(alias)).toThrow(); }
  finally { exporter.close(); await rm(root, { recursive: true, force: true }); }
});
test("owner queries require fresh consent and reject response and request replay", async () => {
  const root = await mkdtemp(resolve(ROOT, ".soverain-dev/standalone-trust/query-test-")), source = join(root, "allowed.bin"), response = join(root, "response.trust"), output = join(root, "answer.bin"), publicDir = join(root, "public"); await writeFile(source, "owner query bytes");
  const a = await initializeTrust({ profile: join(root, "a"), application: "independent", password, recoveryPassword, recoveryFile: join(root, "ar"), now }), b = await initializeTrust({ profile: join(root, "b"), application: "independent", password, recoveryPassword, recoveryFile: join(root, "br"), now });
  const policy = (recipient: string, files: string[], outputs: string[]): ApplicationSession => ({ application: "independent", operations: all, approvedFiles: files, approvedOutputs: outputs, recipients: [recipient] });
  const owner = await TrustService.open(join(root, "a"), password, policy(b.house, [source], [response, publicDir]), () => now), reader = await TrustService.open(join(root, "b"), password, policy(a.house, [response], [output]), () => now);
  try {
    await owner.approveContact(b.contact, b.house); await reader.approveContact(a.contact, a.house);
    const release = await owner.release([source]), offered = await owner.share(release.verification.release, b.house, null, { mode: "owner-query", expiresAt: "2026-10-01T00:00:00.000Z" });
    const query = await reader.createQuery(offered.offer); const { requestId } = await import("../src/protocol-query.js");
    await owner.answerQuery(query, response); await expect(owner.answerQuery(query, response)).rejects.toThrow("TRUST_QUERY_REPLAY");
    await expect(reader.receive(response)).rejects.toThrow("TRUST_TRANSFER_MODE");
    const checked = await reader.receiveQuery(response, requestId(query.request), "f0", output); expect(checked.content).toBe("verified"); expect(await readFile(output, "utf8")).toBe("owner query bytes");
    await expect(reader.receiveQuery(response, requestId(query.request), "f0", output)).rejects.toThrow("TRUST_QUERY_UNSOLICITED"); expect((await reader.list()).releases).toEqual([]);
    await owner.publish(release.verification.release, publicDir); expect(await readFile(join(publicDir, "f0"), "utf8")).toBe("owner query bytes");
  } finally { owner.close(); reader.close(); await rm(root, { recursive: true, force: true }); }
});
