import { createPrivateKey, createPublicKey, type KeyObject } from "node:crypto";
import { lstatSync, readFileSync } from "node:fs";

function privateFile(path: string): Buffer {
  const info = lstatSync(path);
  if (!info.isFile() || info.isSymbolicLink() || (info.mode & 0o077) !== 0
    || (typeof process.getuid === "function" && info.uid !== process.getuid())) throw new Error("certified secret is not an owner-only regular file");
  const bytes = readFileSync(path);
  if (bytes.length < 32 || bytes.length > 16 * 1024) throw new Error("certified secret has an invalid size");
  return bytes;
}
export function readSecret32(path: string): Buffer {
  const bytes = privateFile(path);
  if (bytes.length !== 32) throw new Error("certified symmetric key must contain exactly 32 bytes");
  return bytes;
}

export function readPrivateKey(path: string): KeyObject {
  return createPrivateKey(privateFile(path));
}

export function readPublicKey(path: string): KeyObject {
  const info = lstatSync(path);
  if (!info.isFile() || info.isSymbolicLink() || (info.mode & 0o022) !== 0) throw new Error("certified public key is writable by an untrusted identity");
  return createPublicKey(readFileSync(path));
}
