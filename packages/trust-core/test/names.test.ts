import { test, expect } from "bun:test";
import { AliasDirectory, signAlias, publicationAddress } from "../src/names.ts";
import { createIdentity } from "../src/identity.ts";

test("signed namespace aliases preserve reader selections, reject rollback and expire", () => {
  const authority = createIdentity(), owner = createIdentity(); let now = "2026-09-08T12:00:00Z";
  const directory = new AliasDirectory([{ namespace: "trust", signingKey: authority.publicKey }], () => now);
  const binding = { schema: "trust-alias@1" as const, alias: "garden.trust", house: owner.house, serial: 1, expiresAt: "2026-09-09T12:00:00Z", publicOrigin: "https://example.org" };
  const envelope = signAlias(authority, binding, now);
  directory.accept(envelope);
  const input = `trust://garden.trust/documents/idea?rev=${"a".repeat(64)}&lens=care&hue=evidence#passage-1`;
  expect(directory.resolve(input)).toBe(input.replace("garden.trust", owner.house));
  expect(() => directory.accept(envelope)).toThrow("TRUST_ALIAS_ROLLBACK");
  expect(() => directory.accept(signAlias(createIdentity(), { ...binding, serial: 2 }, now))).toThrow();
  now = binding.expiresAt; expect(() => directory.resolve(input)).toThrow("TRUST_ALIAS_UNAVAILABLE");
  expect(publicationAddress("https://example.org", "edition-one", { lens: "care", hue: "evidence", passage: "passage-1" })).toBe("https://example.org/p/edition-one?lens=care&hue=evidence#passage-1");
  expect(() => publicationAddress("https://user:secret@example.org", "one")).toThrow();
});
