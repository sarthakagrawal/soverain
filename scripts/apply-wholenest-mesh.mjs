import {
  closeSync, constants, fchmodSync, fstatSync, fsyncSync, lstatSync, mkdirSync, mkdtempSync,
  openSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync,
} from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** {<This human-run helper applies only three pinned Wholenest consumer files. It preserves prior bytes, rejects changed inputs and symlink paths, and does not apply protected Soverain exports, commit, build, activate, or deploy. Invocation without --apply is read-only. ^contract ^source-staging ^wholenest-apply>} */
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const prepared = join(root, "fleet/type-change-candidates/staging/sovereign-mesh/consumers/wholenest");
const wholenest = "/Users/atlantic-01/dev/wholenest";
const files = [
  {
    path: "products/nested/packages/browser-shell/client/src/MeshBrowser.tsx",
    preparedHash: "21f3fcf48591f1f8390cc417eaa27b1409b0aeeb3d175add7ff63cc5cb603623",
    previousHash: "09a41399c7e31935082780ae3223292e1452d67d8f9397843838b8cb325db4be",
  },
  {
    path: "products/nested/packages/browser-shell/client/src/mesh.css",
    preparedHash: "d8220a02e5c3816ba70abc7a0bec8de450798dc1bfbf4682dd36c4ae4fed3cdd",
    previousHash: "3fcc1e176b73d87727d91d25fca7ec0836bb3fb71819c45953d49a787f11f69a",
  },
  {
    path: "products/nested/browser/gecko/overlay/browser/components/wholenest/WholenestMesh.sys.mjs",
    preparedHash: "c33d41c76bcde512dcdb8d02e8c751542283cedbdfb89584caccc969f0f90175",
    previousHash: "29d27489531e5ca36ab212e306f1cc86a22b59c34c716edd85d17c74ffd08d9a",
  },
];
const hash = bytes => createHash("sha256").update(bytes).digest("hex");

function regularFile(path) {
  if (realpathSync(dirname(path)) !== dirname(path)) throw new Error(`Refusing symlink directory: ${path}`);
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile()) throw new Error(`Expected a regular file: ${path}`);
    return { bytes: readFileSync(fd), mode: stat.mode & 0o777 };
  } finally { closeSync(fd); }
}

function backupDirectory() {
  let directory = root;
  for (const part of [".soverain-dev", "wholenest-mesh-backups"]) {
    directory = join(directory, part);
    try { mkdirSync(directory, { mode: 0o700 }); }
    catch (error) { if (error.code !== "EEXIST") throw error; }
    if (!lstatSync(directory).isDirectory() || realpathSync(directory) !== directory) {
      throw new Error(`Refusing symlink or non-directory backup location: ${directory}`);
    }
  }
  return mkdtempSync(join(directory, "apply-"));
}

function writeNew(path, bytes, mode) {
  const fd = openSync(path, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, mode);
  let complete = false;
  try { writeFileSync(fd, bytes); fchmodSync(fd, mode); fsyncSync(fd); complete = true; }
  finally { closeSync(fd); if (!complete) rmSync(path); }
}

function main() {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length === 1 && !["--apply", "--check"].includes(args[0]))) {
    throw new Error("Usage: node scripts/apply-wholenest-mesh.mjs [--check | --apply]");
  }
  if (root !== "/Users/atlantic-01/dev/soverain2" || realpathSync(root) !== root || realpathSync(wholenest) !== wholenest) {
    throw new Error("Expected the original Soverain2 and Wholenest directories without symlink redirects.");
  }
  const pending = [];
  for (const entry of files) {
    const source = regularFile(join(prepared, entry.path));
    const target = join(wholenest, entry.path), previous = regularFile(target);
    if (hash(source.bytes) !== entry.preparedHash) throw new Error(`Prepared copy changed: ${entry.path}`);
    if (hash(previous.bytes) === entry.preparedHash) {
      console.log(`Already applied: ${entry.path}`);
      continue;
    }
    if (hash(previous.bytes) !== entry.previousHash) throw new Error(`Wholenest file changed; review before replacing: ${entry.path}`);
    pending.push({ ...entry, target, source, previous });
  }
  if (args[0] !== "--apply") {
    for (const entry of pending) console.log(`Ready: ${entry.path}`);
    console.log(`Checked ${files.length} files; ${pending.length} updates ready. No files written.`);
    return;
  }
  if (pending.length === 0) { console.log("All three files are already applied."); return; }
  const backup = backupDirectory();
  console.log(`Backups: ${backup}`);
  const records = pending.map((entry, index) => {
    const name = `${index + 1}-${basename(entry.path)}`;
    writeNew(join(backup, name), entry.previous.bytes, 0o600);
    return { path: entry.target, backup: name, sha256: entry.previousHash, mode: entry.previous.mode, appliedSha256: entry.preparedHash };
  });
  writeNew(join(backup, "files.json"), JSON.stringify({ files: records }, null, 2) + "\n", 0o600);
  for (const entry of pending) {
    const current = regularFile(entry.target);
    if (hash(current.bytes) !== entry.previousHash || current.mode !== entry.previous.mode) throw new Error(`Wholenest changed during preparation: ${entry.path}`);
  }
  for (const entry of pending) {
    const temporary = join(dirname(entry.target), `.${basename(entry.target)}.mesh-${randomUUID()}`);
    let created = false;
    try {
      const current = regularFile(entry.target);
      if (hash(current.bytes) !== entry.previousHash || current.mode !== entry.previous.mode) throw new Error(`Wholenest changed before replacement: ${entry.path}`);
      writeNew(temporary, entry.source.bytes, entry.previous.mode);
      created = true;
      if (realpathSync(dirname(entry.target)) !== dirname(entry.target)) throw new Error(`Wholenest directory changed: ${entry.path}`);
      renameSync(temporary, entry.target);
      created = false;
      if (hash(regularFile(entry.target).bytes) !== entry.preparedHash) throw new Error(`Applied file verification failed: ${entry.path}`);
      console.log(`Applied: ${entry.path}`);
    } finally { if (created) rmSync(temporary); }
  }
  console.log("Wholenest files applied. Protected package approval and browser verification remain pending.");
}

try { main(); }
catch (error) { console.error(error.message); process.exitCode = 1; }
