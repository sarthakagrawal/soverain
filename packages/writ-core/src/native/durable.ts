import { closeSync, fsyncSync, mkdirSync, openSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { randomUUID } from "node:crypto";

/** {<Acknowledged objects, journals and source files survive process interruption; a directory sync follows each atomic rename. ^contract ^recovery>} */
export function syncDirectory(path: string): void {
  const fd = openSync(path, "r");
  try { fsyncSync(fd); } finally { closeSync(fd); }
}

export function durableReplace(path: string, bytes: Uint8Array | string, mode = 0o600, ownedTemporary?: string, prepared?: () => void): void {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = ownedTemporary ?? `${path}.${randomUUID()}.pending`;
  const fd = openSync(temporary, "wx", mode);
  try {
    writeFileSync(fd, bytes);
    fsyncSync(fd);
  } finally { closeSync(fd); }
  prepared?.();
  try {
    renameSync(temporary, path);
    syncDirectory(dirname(path));
  } finally {
    try { unlinkSync(temporary); } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }
}
