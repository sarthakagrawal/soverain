import { lstatSync, readFileSync } from "node:fs";
import { createPrivateKey, createPublicKey, type KeyObject } from "node:crypto";

export function readSecret(path: string): Buffer {
  const info = lstatSync(path);
  if (!info.isFile() || info.isSymbolicLink() || (info.mode & 0o077) !== 0
    || (typeof process.getuid === "function" && info.uid !== process.getuid())) throw new Error(`secret file is not owner-only: ${path}`);
  const key = readFileSync(path);
  if (key.length < 32 || key.length > 16 * 1024) throw new Error(`secret file has invalid size: ${path}`);
  return key;
}

export function readPrivateKey(path: string): KeyObject {
  return createPrivateKey(readSecret(path));
}

export function publicKeyFor(privateKey: KeyObject): KeyObject {
  return createPublicKey(privateKey);
}
