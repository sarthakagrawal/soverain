#!/usr/bin/env node
import { constants, openSync, closeSync, readFileSync, writeSync, ftruncateSync, fsyncSync, fstatSync, lstatSync, realpathSync, mkdtempSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join, resolve, relative, isAbsolute } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

/** {<This human-invoked helper applies one exact reviewed consumer source file. The default is read-only; --apply is an explicit human action. It neither approves protected canonical bytes nor builds, launches, activates or deploys an application. It supersedes the earlier three-file helper only for this already-installed UI revision. ^contract ^wholenest-apply ^exact-scope>} */
const root = realpathSync(resolve(dirname(fileURLToPath(import.meta.url)), ".."));
const consumer = "/Users/atlantic-01/dev/wholenest";
const targetPath = "products/nested/packages/browser-shell/client/src/MeshBrowser.tsx";
const candidate = ".worktrees/protected-wholenest-sovereign-mesh-20260911-r3";
const before = "21f3fcf48591f1f8390cc417eaa27b1409b0aeeb3d175add7ff63cc5cb603623";
const after = "f9c7c12d85824b0c4bd13372226b5d64ee30d9ac2c0c59fe52783c61b5d807e5";
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
if (process.argv.slice(2).some(argument => argument !== "--apply") || process.argv.slice(2).length > 1) throw new Error("Usage: node apply-wholenest-mesh-ui-r3.mjs [--apply]");
function contained(directory, path) {
  const base = realpathSync(directory), target = resolve(base, path), within = relative(base, target);
  if (isAbsolute(within) || within === ".." || within.startsWith("../")) throw new Error("Path escapes its reviewed root.");
  let cursor = base;
  for (const part of within.split("/")) { cursor = join(cursor, part); if (lstatSync(cursor).isSymbolicLink()) throw new Error("Refusing a symlink: " + cursor); }
  if (!lstatSync(target).isFile()) throw new Error("Expected a regular file: " + target);
  return target;
}
if (realpathSync(consumer) !== consumer) throw new Error("Consumer root changed.");
const source = contained(root, `${candidate}/fleet/type-change-candidates/staging/sovereign-mesh/consumers/wholenest/${targetPath}`);
const prepared = readFileSync(source);
if (sha(prepared) !== after) throw new Error("Frozen UI bytes differ from the reviewed revision.");
const target = contained(consumer, targetPath), current = readFileSync(target), digest = sha(current);
if (digest === after) { process.stdout.write("The reviewed UI source is already applied.\n"); process.exit(0); }
if (digest !== before) throw new Error("The installed UI changed since review. No file was written.");
if (!process.argv.includes("--apply")) {
  process.stdout.write(JSON.stringify({ status: "ready", target, before, after, writes: 0 }, null, 2) + "\n");
  process.exit(0);
}
const fd = openSync(target, constants.O_RDWR | constants.O_NOFOLLOW);
try {
  const opened = fstatSync(fd), named = lstatSync(target), original = readFileSync(fd);
  if (opened.dev !== named.dev || opened.ino !== named.ino || sha(original) !== before) throw new Error("The target changed during preflight.");
  const backupDirectory = mkdtempSync(join(tmpdir(), "wholenest-ui-r3-backup-"));
  const backup = join(backupDirectory, "MeshBrowser.tsx");
  writeFileSync(backup, original, { flag: "wx", mode: 0o600 });
  let offset = 0;
  while (offset < prepared.length) offset += writeSync(fd, prepared, offset, prepared.length - offset, offset);
  ftruncateSync(fd, prepared.length); fsyncSync(fd);
  if (sha(readFileSync(target)) !== after) throw new Error("Application could not be verified; recover the preserved source from " + backup);
  process.stdout.write(JSON.stringify({ status: "applied", target, sha256: after, backup, built: false, activated: false }, null, 2) + "\n");
} finally { closeSync(fd); }
