import { expect, test } from "bun:test";
import { createCipheriv, randomBytes, scryptSync } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { InjectedKeyProvider, canonicalJson, sealBytes } from "@soverain/private-store";

import { MultimodalArchive, archiveKeyFromSecret, newArchiveKey, recoverArchiveKeyFromEnvelope, safeArchiveRelative } from "../src/multimodal-archive.js";

const LEGACY_MEDIA_HEADER = Buffer.from("RENOWN-AES-GCM-1\0", "utf8");
const STREAM_MEDIA_HEADER = Buffer.from("RENOWN-MEDIA-GCM-2\0", "utf8");

test("recording media is encrypted, authenticated, indexed, and explicitly recoverable", async () => {
  const root = mkdtempSync(join(tmpdir(), "renown-asl-archive-"));
  const archive = new MultimodalArchive(root, archiveKeyFromSecret(newArchiveKey()));
  const session = archive.beginSession("file:///essay.rn");
  const plaintext = join(session.archiveDirectory, "clips", "sign.mp4");
  writeFileSync(plaintext, Buffer.from("camera and microphone bytes"));
  const encrypted = await archive.encryptMedia(plaintext);
  expect(existsSync(plaintext)).toBe(false);
  expect(existsSync(join(root, encrypted.relativePath))).toBe(true);
  expect(readFileSync(join(root, encrypted.relativePath), "utf8")).not.toContain("camera and microphone bytes");
  const restored = join(root, "export", "sign.mp4");
  await archive.decryptMedia(encrypted.relativePath, restored);
  expect(readFileSync(restored, "utf8")).toBe("camera and microphone bytes");
  archive.append({ schemaVersion: 1, eventId: "captured-sign", sessionId: session.sessionId, kind: "sign", occurredAt: new Date().toISOString(), media: encrypted.relativePath });
  const dataset = join(root, "dataset");
  await archive.exportDecryptedDataset(dataset);
  expect(readFileSync(join(dataset, "media", encrypted.relativePath.slice(0, -4)), "utf8")).toBe("camera and microphone bytes");
  archive.stopSession(session);
  expect(readFileSync(archive.manifestPath, "utf8")).toContain('"action":"started"');
  expect(readFileSync(archive.manifestPath, "utf8")).toContain('"action":"stopped"');
});

test("plaintext capture remnants are encrypted during crash recovery", async () => {
  const root = mkdtempSync(join(tmpdir(), "renown-asl-recovery-"));
  const archive = new MultimodalArchive(root, archiveKeyFromSecret(newArchiveKey()));
  const session = archive.beginSession("file:///essay.rn");
  const plaintext = join(session.archiveDirectory, "capture", "chunk-0000.mp4");
  writeFileSync(plaintext, "recover me");
  const recovered = await archive.recoverPlaintextMedia();
  expect(recovered).toHaveLength(1);
  expect(existsSync(plaintext)).toBe(false);
  expect(readFileSync(archive.manifestPath, "utf8")).toContain('"action":"crash-recovered"');
});

test("native helper media paths cannot escape the archive", () => {
  expect(safeArchiveRelative("/tmp/archive", "/tmp/archive/session/clip.mp4")).toBe("session/clip.mp4");
  expect(safeArchiveRelative("/tmp/archive", "/tmp/other/clip.mp4")).toBeNull();
});

test("encrypted backups wrap the archive key with a recovery passphrase", () => {
  const root = mkdtempSync(join(tmpdir(), "renown-asl-backup-source-"));
  const secret = newArchiveKey();
  const archive = new MultimodalArchive(root, archiveKeyFromSecret(secret));
  const destination = join(mkdtempSync(join(tmpdir(), "renown-asl-backup-parent-")), "backup");
  archive.backupEncrypted(destination, "a long private recovery phrase");
  const recovered = recoverArchiveKeyFromEnvelope(join(destination, "recovery-key.json"), "a long private recovery phrase");
  expect(recovered.equals(archiveKeyFromSecret(secret))).toBe(true);
  expect(() => recoverArchiveKeyFromEnvelope(join(destination, "recovery-key.json"), "the wrong private passphrase")).toThrow();
});

// Regression: the private-store refactor (moving media encryption from raw AES-256-GCM onto
// @soverain/private-store's JSON envelope) kept two back-compat read branches — the raw
// "RENOWN-AES-GCM-1\0" media header in decryptMedia, and the schemaVersion:1 scrypt envelope in
// recoverArchiveKeyFromEnvelope — so existing user archives recorded before the migration stay
// readable. Neither branch was exercised by any test; a silent break in either would make every
// pre-existing archive unreadable. These tests build the exact pre-refactor byte layouts by hand
// (see `git show cdd3962:products/renown-vscode/src/multimodal-archive.ts`) and prove both branches
// still work.

test("decryptMedia recovers plaintext written in the legacy pre-refactor raw AES-256-GCM format", async () => {
  const root = mkdtempSync(join(tmpdir(), "renown-asl-legacy-media-"));
  const secret = newArchiveKey();
  const key = archiveKeyFromSecret(secret);
  const archive = new MultimodalArchive(root, key);
  const plaintext = Buffer.from("legacy camera bytes recorded before the private-store migration");
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const legacyRelative = "sessions/legacy/clips/sign.mp4.enc";
  const legacyPath = join(root, legacyRelative);
  mkdirSync(dirname(legacyPath), { recursive: true, mode: 0o700 });
  writeFileSync(legacyPath, Buffer.concat([LEGACY_MEDIA_HEADER, nonce, ciphertext, cipher.getAuthTag()]));
  const destination = join(root, "export", "legacy-sign.mp4");
  await archive.decryptMedia(legacyRelative, destination);
  expect(readFileSync(destination).equals(plaintext)).toBe(true);
});

test("recoverArchiveKeyFromEnvelope recovers the key from the legacy schemaVersion 1 scrypt envelope", () => {
  const root = mkdtempSync(join(tmpdir(), "renown-asl-legacy-recovery-"));
  const key = archiveKeyFromSecret(newArchiveKey());
  const passphrase = "a long private recovery phrase";
  const salt = randomBytes(16);
  const nonce = randomBytes(12);
  const wrappingKey = scryptSync(passphrase, salt, 32);
  const cipher = createCipheriv("aes-256-gcm", wrappingKey, nonce);
  const ciphertext = Buffer.concat([cipher.update(key), cipher.final()]);
  const envelopePath = join(root, "recovery-key.json");
  writeFileSync(envelopePath, JSON.stringify({
    schemaVersion: 1,
    kdf: "scrypt",
    encryption: "AES-256-GCM",
    salt: salt.toString("base64"),
    nonce: nonce.toString("base64"),
    ciphertext: ciphertext.toString("base64"),
    authTag: cipher.getAuthTag().toString("base64"),
  }));
  const recovered = recoverArchiveKeyFromEnvelope(envelopePath, passphrase);
  expect(recovered.equals(key)).toBe(true);
  expect(() => recoverArchiveKeyFromEnvelope(envelopePath, "the wrong private passphrase")).toThrow();
});

// Regression: after the private-store refactor, encryptMedia read the whole plaintext into memory,
// sealed it with @soverain/private-store's sealBytes, and wrote it as base64-inside-JSON — holding the
// plaintext, ciphertext, and a base64 string in memory at once (~3x file size), inflating the file by
// ~33% on disk, and (for a large enough capture) throwing outright once Buffer.toString("base64")
// exceeds the JS max string length. The fix restores streaming AES-256-GCM for the media blob (see
// MEDIA_STREAM_HEADER in src/multimodal-archive.ts) while keeping the AAD binding the refactor gained.

test("encryptMedia streams the media blob as framed binary, not base64-inside-JSON", async () => {
  const root = mkdtempSync(join(tmpdir(), "renown-asl-stream-"));
  const archive = new MultimodalArchive(root, archiveKeyFromSecret(newArchiveKey()));
  const session = archive.beginSession("file:///essay.rn");
  const plaintextPath = join(session.archiveDirectory, "clips", "large.mp4");
  const plaintext = randomBytes(2 * 1024 * 1024); // stand-in for a multi-hundred-MB capture
  writeFileSync(plaintextPath, plaintext);
  const encrypted = await archive.encryptMedia(plaintextPath);
  const encryptedBytes = readFileSync(join(root, encrypted.relativePath));
  expect(encryptedBytes.subarray(0, STREAM_MEDIA_HEADER.length).equals(STREAM_MEDIA_HEADER)).toBe(true);
  expect(() => JSON.parse(encryptedBytes.toString("utf8"))).toThrow();
  // Framed binary (header + key-id + nonce + tag overhead only) stays close to plaintext size,
  // unlike the ~33% inflation a base64-inside-JSON envelope would add.
  expect(encryptedBytes.length).toBeLessThan(plaintext.length + 1024);
  const destination = join(root, "export", "large.mp4");
  await archive.decryptMedia(encrypted.relativePath, destination);
  expect(readFileSync(destination).equals(plaintext)).toBe(true);
});

test("streamed media ciphertext stays bound to its archive-relative path", async () => {
  const root = mkdtempSync(join(tmpdir(), "renown-asl-stream-aad-"));
  const archive = new MultimodalArchive(root, archiveKeyFromSecret(newArchiveKey()));
  const session = archive.beginSession("file:///essay.rn");
  const plaintextPath = join(session.archiveDirectory, "clips", "sign.mp4");
  writeFileSync(plaintextPath, Buffer.from("bound to my own archive-relative path"));
  const encrypted = await archive.encryptMedia(plaintextPath);
  const relocatedRelative = "sessions/relocated.mp4.enc";
  cpSync(join(root, encrypted.relativePath), join(root, relocatedRelative));
  await expect(archive.decryptMedia(relocatedRelative, join(root, "export", "relocated.mp4"))).rejects.toThrow();
});

// Regression: a Fable mutation-testing gate found the JSON-envelope read branch in decryptMedia
// (the soverain/private-envelope@1 shape written by the unreviewed private-store refactor, see the
// MEDIA_STREAM_HEADER comment in src/multimodal-archive.ts) was completely unprotected — deleting the
// `openBytes(...)` call and throwing instead still left every existing test green. That branch is a
// real on-disk format: anyone who ran a build off the unreviewed refactor branch has media sitting in
// it, and an unread back-compat branch is a silent, permanent data-loss bug. These tests hand-construct
// the exact envelope shape with `sealBytes`/`canonicalJson` from @soverain/private-store and prove
// `decryptMedia` both reads it and still enforces the archive-relative-path AAD binding on it.

test("decryptMedia recovers plaintext written in the JSON private-envelope format (format 2)", async () => {
  const root = mkdtempSync(join(tmpdir(), "renown-asl-envelope-media-"));
  const secret = newArchiveKey();
  const key = archiveKeyFromSecret(secret);
  const archive = new MultimodalArchive(root, key);
  const plaintext = Buffer.from("json envelope camera bytes written by the unreviewed private-store refactor");
  const envelopeRelative = "sessions/envelope/clips/sign.mp4";
  const keys = new InjectedKeyProvider({ id: "renown-multimodal-v1", bytes: key });
  const aad = Buffer.from(`renown-multimodal\0${envelopeRelative}`, "utf8");
  const envelope = sealBytes(keys, plaintext, aad);
  const envelopePath = join(root, `${envelopeRelative}.enc`);
  mkdirSync(dirname(envelopePath), { recursive: true, mode: 0o700 });
  writeFileSync(envelopePath, `${canonicalJson(envelope)}\n`, { encoding: "utf8", mode: 0o600 });
  const destination = join(root, "export", "envelope-sign.mp4");
  await archive.decryptMedia(`${envelopeRelative}.enc`, destination);
  expect(readFileSync(destination).equals(plaintext)).toBe(true);
});

test("JSON private-envelope media ciphertext stays bound to its archive-relative path (format 2)", async () => {
  const root = mkdtempSync(join(tmpdir(), "renown-asl-envelope-aad-"));
  const secret = newArchiveKey();
  const key = archiveKeyFromSecret(secret);
  const archive = new MultimodalArchive(root, key);
  const plaintext = Buffer.from("bound json envelope bytes");
  const originalRelative = "sessions/envelope/clips/bound.mp4";
  const keys = new InjectedKeyProvider({ id: "renown-multimodal-v1", bytes: key });
  const aad = Buffer.from(`renown-multimodal\0${originalRelative}`, "utf8");
  const envelope = sealBytes(keys, plaintext, aad);
  const originalPath = join(root, `${originalRelative}.enc`);
  mkdirSync(dirname(originalPath), { recursive: true, mode: 0o700 });
  writeFileSync(originalPath, `${canonicalJson(envelope)}\n`, { encoding: "utf8", mode: 0o600 });
  const relocatedRelative = "sessions/relocated-envelope.mp4.enc";
  cpSync(originalPath, join(root, relocatedRelative));
  await expect(archive.decryptMedia(relocatedRelative, join(root, "export", "relocated-envelope.mp4"))).rejects.toThrow();
});
