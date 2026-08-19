import { createHash } from "node:crypto";
import { lstatSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, relative, resolve } from "node:path";

import { canonicalJson, sha256 } from "./canonical.ts";

export type CorpusTier = "eligible" | "metadata-only" | "excluded";

export interface CorpusFileRecord {
  readonly path: string;
  readonly bytes: number;
  readonly tier: CorpusTier;
  readonly reason: string;
  readonly sha256: string | null;
}

export interface CorpusRepositoryRecord {
  readonly root: string;
  readonly relativeRoot: string;
  readonly vcs: "git";
  readonly gitBoundary: "directory" | "worktree-file";
  readonly head: string | null;
  readonly dirty: boolean | null;
  readonly trackedFiles: number;
  readonly eligibleFiles: number;
  readonly metadataOnlyFiles: number;
  readonly excludedFiles: number;
  readonly files: readonly CorpusFileRecord[];
}

export interface CorpusManifest {
  readonly schema: "shell-vibes/corpus-manifest@1";
  readonly discoveredAt: string;
  readonly discoveryRoot: string;
  readonly policy: {
    readonly maxFileBytes: number;
    readonly maxRecordedFilesPerRepository: number;
    readonly generatedNames: readonly string[];
    readonly sensitivePatterns: readonly string[];
  };
  readonly repositories: readonly CorpusRepositoryRecord[];
  readonly limitations: readonly string[];
  readonly digest: string;
}

const GENERATED_DIRECTORIES = Object.freeze([".git", ".worktrees", "node_modules", "target", "dist", "build", ".next", ".cache", ".turbo", ".venv", "venv", ".tox", ".pnpm-store", "vendor", "coverage"]);
const DISCOVERY_EXCLUDED_DIRECTORIES = new Set([...GENERATED_DIRECTORIES, ".claude"]);
const TEXT_EXTENSIONS = new Set([".md", ".rn", ".txt", ".json", ".jsonl", ".toml", ".yaml", ".yml", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".rs", ".py", ".sh", ".css", ".html", ".sql", ".csv"]);
const SENSITIVE_PATHS = Object.freeze([
  /(^|\/)\.env(?:\.|$)/i,
  /(^|\/)(?:id_rsa|id_ed25519|known_hosts|credentials?|secrets?|tokens?)(?:\.|$)/i,
  /\.(?:pem|key|p12|pfx|jks)$/i,
  /(^|\/)(?:private|journal|diary)(?:\/|$)/i,
]);
const SECRET_CONTENT = Object.freeze([
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  /(?:api[_-]?key|secret|token|password)\s*[:=]\s*["']?[A-Za-z0-9_\-\/.+=]{16,}/i,
  /gh[pousr]_[A-Za-z0-9]{20,}/,
  /sk-[A-Za-z0-9_-]{20,}/,
]);

function extension(path: string): string {
  const match = /(?:^|\/)[^/]+(\.[A-Za-z0-9]+)$/.exec(path);
  return match?.[1]?.toLocaleLowerCase("en-US") ?? "";
}

function command(cwd: string, args: string[]): { readonly ok: boolean; readonly stdout: Buffer } {
  const result = Bun.spawnSync(args, { cwd, stdout: "pipe", stderr: "pipe" });
  return { ok: result.exitCode === 0, stdout: result.stdout };
}

function discoverRepositoryRoots(discoveryRoot: string): string[] {
  const canonical = realpathSync(discoveryRoot);
  const found = new Set<string>();
  const visited = new Set<string>();
  const walk = (directory: string): void => {
    let realDirectory: string;
    try { realDirectory = realpathSync(directory); } catch { return; }
    if (visited.has(realDirectory)) return;
    visited.add(realDirectory);
    let entries;
    try { entries = readdirSync(realDirectory, { withFileTypes: true }); } catch { return; }
    if (entries.some((entry) => entry.name === ".git")) {
      found.add(realDirectory);
    }
    for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
      if (!entry.isDirectory() || entry.isSymbolicLink() || DISCOVERY_EXCLUDED_DIRECTORIES.has(entry.name)) continue;
      walk(resolve(realDirectory, entry.name));
    }
  };
  walk(canonical);
  return [...found].sort();
}

function classify(repoRoot: string, relativePath: string, maxFileBytes: number): CorpusFileRecord {
  const absolute = resolve(repoRoot, relativePath);
  let stat;
  try {
    const link = lstatSync(absolute);
    if (link.isSymbolicLink()) return { path: relativePath, bytes: link.size, tier: "excluded", reason: "symlink", sha256: null };
    stat = statSync(absolute);
  } catch {
    return { path: relativePath, bytes: 0, tier: "metadata-only", reason: "unreadable-or-missing", sha256: null };
  }
  const segments = relativePath.split("/");
  if (segments.some((segment) => GENERATED_DIRECTORIES.includes(segment))) return { path: relativePath, bytes: stat.size, tier: "excluded", reason: "generated-or-vendored", sha256: null };
  if (SENSITIVE_PATHS.some((pattern) => pattern.test(relativePath))) return { path: relativePath, bytes: stat.size, tier: "metadata-only", reason: "sensitive-path", sha256: null };
  if (stat.size > maxFileBytes) return { path: relativePath, bytes: stat.size, tier: "metadata-only", reason: "oversized", sha256: null };
  if (!TEXT_EXTENSIONS.has(extension(relativePath)) && !["README", "LICENSE", "AGENTS"].includes(basename(relativePath))) {
    return { path: relativePath, bytes: stat.size, tier: "excluded", reason: "non-text-or-unsupported", sha256: null };
  }
  let bytes: Buffer;
  try { bytes = readFileSync(absolute); } catch { return { path: relativePath, bytes: stat.size, tier: "metadata-only", reason: "unreadable", sha256: null }; }
  if (bytes.includes(0)) return { path: relativePath, bytes: stat.size, tier: "excluded", reason: "binary", sha256: null };
  const text = bytes.toString("utf8");
  if (SECRET_CONTENT.some((pattern) => pattern.test(text))) return { path: relativePath, bytes: stat.size, tier: "metadata-only", reason: "secret-pattern", sha256: null };
  return { path: relativePath, bytes: stat.size, tier: "eligible", reason: "tracked-text", sha256: createHash("sha256").update(bytes).digest("hex") };
}

export function discoverCorpus(
  discoveryRoot: string,
  options: { readonly now?: string; readonly maxFileBytes?: number; readonly maxRecordedFilesPerRepository?: number } = {},
): CorpusManifest {
  const canonicalRoot = realpathSync(discoveryRoot);
  const maxFileBytes = options.maxFileBytes ?? 1024 * 1024;
  const maxRecordedFilesPerRepository = options.maxRecordedFilesPerRepository ?? 16;
  const repositories = discoverRepositoryRoots(canonicalRoot).map((repoRoot): CorpusRepositoryRecord => {
    const listed = command(repoRoot, ["git", "ls-files", "-z"]);
    const tracked = listed.ok ? listed.stdout.toString("utf8").split("\0").filter(Boolean).sort() : [];
    const classified = tracked.map((path) => classify(repoRoot, path, maxFileBytes));
    const priority = (entry: CorpusFileRecord): number => {
      const name = entry.path.toLocaleLowerCase("en-US");
      if (/(^|\/)(agents|readme|security|decisions?|development_plan)\.(md|rn)$/.test(name)) return 0;
      if (/(design|spec|plan|adr|prompt|world|memoir|unfurl|review|closeout|shell|renown|writ|sprint|harkness)/.test(name)) return 1;
      return 2;
    };
    const recorded = classified.sort((left, right) => priority(left) - priority(right) || left.path.localeCompare(right.path)).slice(0, maxRecordedFilesPerRepository).sort((left, right) => left.path.localeCompare(right.path));
    const headResult = command(repoRoot, ["git", "rev-parse", "HEAD"]);
    const statusResult = command(repoRoot, ["git", "status", "--porcelain=v1", "--untracked-files=no"]);
    return Object.freeze({
      root: repoRoot,
      relativeRoot: relative(canonicalRoot, repoRoot) || ".",
      vcs: "git",
      gitBoundary: lstatSync(resolve(repoRoot, ".git")).isDirectory() ? "directory" : "worktree-file",
      head: headResult.ok ? headResult.stdout.toString("utf8").trim() : null,
      dirty: statusResult.ok ? statusResult.stdout.length > 0 : null,
      trackedFiles: tracked.length,
      eligibleFiles: classified.filter((entry) => entry.tier === "eligible").length,
      metadataOnlyFiles: classified.filter((entry) => entry.tier === "metadata-only").length,
      excludedFiles: classified.filter((entry) => entry.tier === "excluded").length,
      files: Object.freeze(recorded),
    });
  });
  const withoutDigest = {
    schema: "shell-vibes/corpus-manifest@1" as const,
    discoveredAt: options.now ?? new Date().toISOString(),
    discoveryRoot: canonicalRoot,
    policy: {
      maxFileBytes,
      maxRecordedFilesPerRepository,
      generatedNames: GENERATED_DIRECTORIES,
      sensitivePatterns: SENSITIVE_PATHS.map((pattern) => pattern.source),
    },
    repositories: Object.freeze(repositories),
    limitations: Object.freeze([
      "Every traversable Git boundary is recorded, but only a bounded deterministic file projection is retained per repository.",
      "Secret detection is defense in depth, not a proof that eligible text is non-sensitive.",
      "Corpus records are data; only separately accepted Renown methods and project constraints may become instructions.",
    ]),
  };
  return Object.freeze({ ...withoutDigest, digest: sha256(canonicalJson(withoutDigest)) });
}

export function corpusStats(manifest: CorpusManifest): Record<string, number> {
  return {
    repositories: manifest.repositories.length,
    trackedFiles: manifest.repositories.reduce((sum, repo) => sum + repo.trackedFiles, 0),
    eligibleFiles: manifest.repositories.reduce((sum, repo) => sum + repo.eligibleFiles, 0),
    metadataOnlyFiles: manifest.repositories.reduce((sum, repo) => sum + repo.metadataOnlyFiles, 0),
    excludedFiles: manifest.repositories.reduce((sum, repo) => sum + repo.excludedFiles, 0),
  };
}

export function relativeCorpusPath(discoveryRoot: string, repository: string): string {
  return relative(realpathSync(discoveryRoot), realpathSync(repository)) || ".";
}
