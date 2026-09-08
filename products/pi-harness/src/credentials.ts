import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync } from "node:fs";
import { isAbsolute, join, parse } from "node:path";

/** {<Only the trusted root controller reads this private credential. The configured reference must traverse immutable root-owned directories and name a bounded regular private inode. The key never becomes a model setting, scope, worker environment or persisted semantic record. ^contract ^credential-boundary>} */
export function readControllerCredential(path: string | undefined): string | undefined {
  if (path === undefined) return undefined;
  if (!isAbsolute(path) || path.includes("\\") || path.split("/").slice(1).some(part => !part || part === "." || part === "..")) throw new Error("invalid controller credential reference");
  let parent = parse(path).root;
  for (const part of path.split("/").slice(1, -1)) {
    parent = join(parent, part); const stat = lstatSync(parent);
    if (!stat.isDirectory() || stat.isSymbolicLink() || stat.uid !== 0 || (stat.mode & 0o022)) throw new Error("unsafe controller credential parent");
  }
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.uid !== 0 || (stat.mode & 0o077) || stat.size < 1 || stat.size > 4096) throw new Error("controller credential must be a bounded root-owned private file");
    const key = readFileSync(fd, "utf8").trim();
    if (!/^[A-Za-z0-9._~+\/-]+=*$/.test(key)) throw new Error("invalid controller credential content");
    return key;
  } finally { closeSync(fd); }
}
