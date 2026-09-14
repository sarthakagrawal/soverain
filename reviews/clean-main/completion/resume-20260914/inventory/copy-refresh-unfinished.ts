import { createHash } from "node:crypto";
import {
  chmodSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, isAbsolute, relative, resolve, sep } from "node:path";

const repository = resolve(import.meta.dir, "../../../../..");
const inventoryRelative = "reviews/clean-main/completion/resume-20260914/inventory/recovery-refresh-inventory.json";
const inventoryPath = resolve(repository, process.argv[2] ?? inventoryRelative);
const destinationRelative = ".soverain-dev/clean-main-completion/resume-20260914/inventory/unfinished";
const destinationRoot = resolve(repository, destinationRelative);
const manifestRelative = ".soverain-dev/clean-main-completion/resume-20260914/inventory/unfinished-copy-manifest.json";
const manifestPath = resolve(repository, manifestRelative);
const excludedPrefixes = [
  ".soverain-dev/clean-main-completion/resume-20260914/inventory/",
];

function digestBytes(bytes: Uint8Array | string): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function safeMode(mode: number): string {
  return (mode & 0o7777).toString(8).padStart(4, "0");
}

function inside(root: string, candidate: string): boolean {
  return candidate === root || candidate.startsWith(`${root}${sep}`);
}

function cleanRelative(value: string): string | null {
  const trimmed = value.replace(/\/$/, "");
  if (!trimmed || isAbsolute(trimmed)) return null;
  const normalized = relative(".", trimmed);
  if (!normalized || normalized === ".." || normalized.startsWith(`..${sep}`)) return null;
  return normalized;
}

function destinationKey(worktreePath: string): string {
  const stem = basename(worktreePath).replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 64) || "worktree";
  return `${digestBytes(worktreePath).slice(0, 16)}-${stem}`;
}

function ensureDestination(path: string): void {
  if (!inside(destinationRoot, path)) throw new Error(`destination escape: ${path}`);
  mkdirSync(path, { recursive: true, mode: 0o700 });
}

const inventoryBytes = readFileSync(inventoryPath);
const inventory = JSON.parse(inventoryBytes.toString("utf8"));
try {
  lstatSync(destinationRoot);
  throw new Error(`destination already exists: ${destinationRoot}`);
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
}
try {
  lstatSync(manifestPath);
  throw new Error(`manifest already exists: ${manifestPath}`);
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
}

ensureDestination(destinationRoot);
const startedAt = new Date().toISOString();
const entries: any[] = [];
const worktreeRows: any[] = [];
let copiedRegularBytes = 0;

function copyRegular(args: {
  source: string;
  sourceRootReal: string;
  destination: string;
  worktree: any;
  status: any;
  entryRelativePath: string;
  expected?: any;
}): void {
  const row: any = {
    worktree: args.worktree.path,
    worktreeHead: args.worktree.head,
    worktreeBranch: args.worktree.branch,
    statusKind: args.status.kind,
    statusPath: args.status.path,
    entryRelativePath: args.entryRelativePath,
    type: "regular",
    destination: relative(repository, args.destination),
    action: "not-copied",
    reason: null,
  };
  try {
    const before = lstatSync(args.source, { bigint: true });
    if (!before.isFile()) throw new Error("source-type-changed");
    const sourceReal = realpathSync.native(args.source);
    if (!inside(args.sourceRootReal, sourceReal)) throw new Error("source-escape-rejected");
    const bytes = readFileSync(args.source);
    const after = lstatSync(args.source, { bigint: true });
    const sha256 = digestBytes(bytes);
    const mode = safeMode(Number(after.mode));
    const size = Number(after.size);
    row.mode = mode;
    row.size = size;
    row.sha256 = sha256;
    row.snapshotSha256 = args.expected?.sha256 ?? null;
    row.snapshotMode = args.expected?.mode ?? null;
    row.snapshotSize = args.expected?.size ?? null;
    const stable = before.dev === after.dev && before.ino === after.ino && before.size === after.size && before.mtimeNs === after.mtimeNs && before.mode === after.mode;
    if (!stable) throw new Error("source-changed-during-copy");
    const snapshotMatch = !args.expected || (sha256 === args.expected.sha256 && mode === args.expected.mode && size === args.expected.size);
    row.snapshotMatch = args.expected ? snapshotMatch : null;
    ensureDestination(dirname(args.destination));
    writeFileSync(args.destination, bytes, { flag: "wx", mode: Number.parseInt(mode, 8) });
    chmodSync(args.destination, Number.parseInt(mode, 8));
    const copiedSha256 = digestBytes(readFileSync(args.destination));
    if (copiedSha256 !== sha256) throw new Error("destination-digest-mismatch");
    row.action = "copied";
    row.reason = args.expected ? (snapshotMatch ? "snapshot-exact" : "post-inventory-current-version") : "captured-and-verified";
    row.destinationSha256 = copiedSha256;
    copiedRegularBytes += size;
  } catch (error) {
    row.reason = error instanceof Error ? error.message : String(error);
  }
  entries.push(row);
}

function copySymlink(args: {
  source: string;
  sourceRootReal: string;
  destination: string;
  worktree: any;
  status: any;
  entryRelativePath: string;
  expected?: any;
}): void {
  const row: any = {
    worktree: args.worktree.path,
    worktreeHead: args.worktree.head,
    worktreeBranch: args.worktree.branch,
    statusKind: args.status.kind,
    statusPath: args.status.path,
    entryRelativePath: args.entryRelativePath,
    type: "symlink",
    destination: relative(repository, args.destination),
    action: "not-copied",
    reason: null,
  };
  try {
    const parentReal = realpathSync.native(dirname(args.source));
    if (!inside(args.sourceRootReal, parentReal)) throw new Error("source-parent-escape-rejected");
    const target = readlinkSync(args.source);
    const mode = safeMode(Number(lstatSync(args.source).mode));
    const sha256 = digestBytes(target);
    row.mode = mode;
    row.size = Buffer.byteLength(target);
    row.sha256 = sha256;
    row.digestScope = "link-target-bytes";
    row.snapshotSha256 = args.expected?.sha256 ?? null;
    const snapshotMatch = !args.expected || sha256 === args.expected.sha256;
    row.snapshotMatch = args.expected ? snapshotMatch : null;
    if (isAbsolute(target)) throw new Error("absolute-link-target-rejected");
    const lexicalTarget = resolve(parentReal, target);
    if (!inside(args.sourceRootReal, lexicalTarget)) throw new Error("link-target-escape-rejected");
    try {
      const targetReal = realpathSync.native(resolve(dirname(args.source), target));
      if (!inside(args.sourceRootReal, targetReal)) throw new Error("link-target-realpath-escape-rejected");
      row.targetState = "existing-contained";
    } catch (error) {
      if (error instanceof Error && error.message === "link-target-realpath-escape-rejected") throw error;
      row.targetState = "missing-lexically-contained";
    }
    ensureDestination(dirname(args.destination));
    symlinkSync(target, args.destination);
    const copiedTarget = readlinkSync(args.destination);
    if (digestBytes(copiedTarget) !== sha256) throw new Error("destination-digest-mismatch");
    row.action = "copied";
    row.reason = args.expected ? (snapshotMatch ? "snapshot-exact" : "post-inventory-current-version") : "captured-and-verified";
    row.destinationSha256 = sha256;
  } catch (error) {
    row.reason = error instanceof Error ? error.message : String(error);
  }
  entries.push(row);
}

function copyDirectory(args: {
  source: string;
  sourceRootReal: string;
  destination: string;
  worktree: any;
  status: any;
  entryRelativePath: string;
}): void {
  const row: any = {
    worktree: args.worktree.path,
    worktreeHead: args.worktree.head,
    worktreeBranch: args.worktree.branch,
    statusKind: args.status.kind,
    statusPath: args.status.path,
    entryRelativePath: args.entryRelativePath,
    type: "directory",
    destination: relative(repository, args.destination),
    action: "not-copied",
    reason: null,
  };
  try {
    const sourceReal = realpathSync.native(args.source);
    if (!inside(args.sourceRootReal, sourceReal)) throw new Error("source-escape-rejected");
    const stat = lstatSync(args.source);
    const mode = safeMode(stat.mode);
    ensureDestination(args.destination);
    chmodSync(args.destination, Number.parseInt(mode, 8));
    row.mode = mode;
    row.action = "copied";
    row.reason = "captured-and-verified";
    const children = readdirSync(args.source, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const child of children) {
      const childSource = resolve(args.source, child.name);
      const childDestination = resolve(args.destination, child.name);
      const childRelative = `${args.entryRelativePath.replace(/\/$/, "")}/${child.name}`;
      const childStat = lstatSync(childSource);
      if (childStat.isDirectory()) {
        copyDirectory({ ...args, source: childSource, destination: childDestination, entryRelativePath: childRelative });
      } else if (childStat.isFile()) {
        copyRegular({ ...args, source: childSource, destination: childDestination, entryRelativePath: childRelative });
      } else if (childStat.isSymbolicLink()) {
        copySymlink({ ...args, source: childSource, destination: childDestination, entryRelativePath: childRelative });
      } else {
        entries.push({ ...row, entryRelativePath: childRelative, destination: relative(repository, childDestination), type: "special", action: "not-copied", reason: "unsupported-special-file" });
      }
    }
  } catch (error) {
    row.reason = error instanceof Error ? error.message : String(error);
  }
  entries.push(row);
}

for (const worktree of inventory.worktrees) {
  if (worktree.pathState !== "exists" || worktree.externalReadOnly) continue;
  let sourceRootReal: string;
  try {
    sourceRootReal = realpathSync.native(worktree.path);
  } catch {
    worktreeRows.push({ path: worktree.path, head: worktree.head, branch: worktree.branch, state: "source-missing" });
    continue;
  }
  const key = destinationKey(worktree.path);
  const destinationWorktree = resolve(destinationRoot, key);
  let selected = 0;
  for (const status of worktree.statuses) {
    if (status.ignored || !status.metadata?.exists) continue;
    const sourceRelative = cleanRelative(status.path);
    if (!sourceRelative) {
      entries.push({ worktree: worktree.path, statusKind: status.kind, statusPath: status.path, action: "not-copied", reason: "invalid-relative-path" });
      continue;
    }
    if (worktree.path === repository && excludedPrefixes.some((prefix) => `${sourceRelative}/`.startsWith(prefix))) continue;
    const source = resolve(worktree.path, sourceRelative);
    const destination = resolve(destinationWorktree, sourceRelative);
    if (!inside(worktree.path, source) || !inside(destinationWorktree, destination)) {
      entries.push({ worktree: worktree.path, statusKind: status.kind, statusPath: status.path, action: "not-copied", reason: "path-escape-rejected" });
      continue;
    }
    selected += 1;
    if (status.metadata.type === "regular") {
      copyRegular({ source, sourceRootReal, destination, worktree, status, entryRelativePath: sourceRelative, expected: status.metadata });
    } else if (status.metadata.type === "symlink") {
      copySymlink({ source, sourceRootReal, destination, worktree, status, entryRelativePath: sourceRelative, expected: status.metadata });
    } else if (status.metadata.type === "directory") {
      copyDirectory({ source, sourceRootReal, destination, worktree, status, entryRelativePath: sourceRelative });
    } else {
      entries.push({ worktree: worktree.path, statusKind: status.kind, statusPath: status.path, entryRelativePath: sourceRelative, type: status.metadata.type, action: "not-copied", reason: "unsupported-special-file" });
    }
  }
  if (selected > 0) worktreeRows.push({ path: worktree.path, head: worktree.head, branch: worktree.branch, destinationKey: key, selectedStatuses: selected });
}

entries.sort((a, b) => `${a.worktree}\0${a.entryRelativePath ?? a.statusPath}`.localeCompare(`${b.worktree}\0${b.entryRelativePath ?? b.statusPath}`));
const counts = entries.reduce((result: Record<string, number>, entry: any) => {
  const key = `${entry.action}:${entry.reason}`;
  result[key] = (result[key] ?? 0) + 1;
  return result;
}, {});
const manifest = {
  schema: "soverain/recovery-refresh-unfinished-copy@1",
  capturedAtStart: startedAt,
  capturedAtEnd: new Date().toISOString(),
  sourceInventory: {
    path: inventoryRelative,
    sha256: digestBytes(inventoryBytes),
    capturedAtStart: inventory.capturedAtStart,
    capturedAtEnd: inventory.capturedAtEnd,
  },
  destinationRoot: destinationRelative,
  selection: "existing nonignored staged, unstaged, unmerged, and untracked entries",
  exclusions: excludedPrefixes,
  worktrees: worktreeRows,
  counts: {
    entries: entries.length,
    copied: entries.filter((entry) => entry.action === "copied").length,
    notCopied: entries.filter((entry) => entry.action !== "copied").length,
    copiedRegularBytes,
    byOutcome: counts,
  },
  entries,
};
mkdirSync(dirname(manifestPath), { recursive: true, mode: 0o700 });
writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, { flag: "wx", mode: 0o600 });
chmodSync(manifestPath, 0o600);
const manifestSha256 = digestBytes(readFileSync(manifestPath));
process.stdout.write(`${JSON.stringify({ manifest: manifestRelative, manifestSha256, destinationRoot: destinationRelative, counts: manifest.counts })}\n`);
