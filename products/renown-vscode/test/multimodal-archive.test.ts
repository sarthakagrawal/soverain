import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { MultimodalArchive, archiveKeyFromSecret, newArchiveKey, recoverArchiveKeyFromEnvelope, safeArchiveRelative } from "../src/multimodal-archive.js";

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
