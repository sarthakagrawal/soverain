import { createPublicKey, type KeyObject } from "node:crypto";
import { lstatSync, readFileSync } from "node:fs";

export function readSecret(path: string): Buffer {
  const info = lstatSync(path);
  if (!info.isFile() || info.isSymbolicLink() || (info.mode & 0o077) !== 0
    || (typeof process.getuid === "function" && info.uid !== process.getuid())) throw new Error(`secret file is not owner-only: ${path}`);
  const key = readFileSync(path);
  if (key.length < 32 || key.length > 16 * 1024) throw new Error(`secret file has invalid size: ${path}`);
  return key;
}

export function readPublicKey(path: string): KeyObject {
  const info = lstatSync(path);
  if (!info.isFile() || info.isSymbolicLink() || (info.mode & 0o022) !== 0) throw new Error(`public key file is group/other writable: ${path}`);
  return createPublicKey(readFileSync(path));
}
