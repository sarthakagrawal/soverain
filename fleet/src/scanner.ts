import {
  lstatSync,
  readlinkSync,
  readdirSync,
} from "node:fs";
import { basename, dirname, extname, join } from "node:path";
import { BRIEF_SEEDS, FALSE_POSITIVE_PROJECTS, PROJECT_SEEDS, defaultReadiness } from "./catalog.ts";
import type {
  BuildBriefRecord,
  Evidence,
  FleetSnapshot,
  ManifestBoundary,
  ProjectBoundary,
  ProjectRecord,
  UsageChannel,
  UsageLevel,
} from "./model.ts";
import {
  DEFAULT_DEV_ROOT,
  REPO_ROOT,
  readBoundedText,
  relativeTo,
  safeRealpath,
  sanitizeExcerpt,
  sha256,
  slug,
  sortedDirectoryEntries,
} from "./util.ts";

const SKIP_DIRECTORIES = new Set([
  ".git",
  ".hg",
  ".svn",
  ".next",
  ".nuxt",
  ".output",
  ".turbo",
  ".cache",
  ".venv",
  ".ai-dev",
  "venv",
  "site-packages",
  ".tox",
  ".mypy_cache",
  ".pytest_cache",
  "node_modules",
  "vendor",
  "dist",
  "build",
  "coverage",
  "target",
  "out",
  "datasets",
  "dataset",
  "data",
  ".worktrees",
  "worktrees",
  "__pycache__",
]);

const SKIP_FILES = [
  /^\.env(?:\.|$)/,
  /\.pem$/i,
  /\.key$/i,
  /id_(?:rsa|ed25519)/i,
  /\.sqlite(?:3)?$/i,
  /\.db$/i,
  /\.lock$/i,
  /package-lock\.json$/,
  /pnpm-lock\.yaml$/,
  /yarn\.lock$/,
];

const MANIFEST_NAMES = new Map<string, string>([
  ["package.json", "node-package"],
  ["pyproject.toml", "python-project"],
  ["requirements.txt", "python-requirements"],
  ["Cargo.toml", "rust-package"],
  ["go.mod", "go-module"],
  ["Package.swift", "swift-package"],
  ["Gemfile", "ruby-project"],
  ["wrangler.toml", "cloudflare-deploy"],
  ["wrangler.json", "cloudflare-deploy"],
  ["wrangler.jsonc", "cloudflare-deploy"],
  ["vercel.json", "vercel-deploy"],
  ["Dockerfile", "container-build"],
  ["docker-compose.yml", "container-compose"],
  ["docker-compose.yaml", "container-compose"],
  ["fly.toml", "fly-deploy"],
  ["netlify.toml", "netlify-deploy"],
  ["manifest.yaml", "build-brief"],
]);

const TEXT_EXTENSIONS = new Set([
  "",
  ".cjs",
  ".css",
  ".go",
  ".html",
  ".js",
  ".json",
  ".jsonc",
  ".jsx",
  ".md",
  ".mjs",
  ".py",
  ".rs",
  ".sh",
  ".swift",
  ".toml",
  ".ts",
  ".tsx",
  ".txt",
  ".yaml",
  ".yml",
]);

const BRIEF_FILES = ["BRIEF.md", "acceptance_criteria.md", "decisions.md", "manifest.yaml", "open_questions.md", "sources.md"] as const;

interface ScanOptions {
  readonly devRoot?: string;
  readonly authorityRoot?: string;
  readonly now?: string;
  readonly maxDepth?: number;
  readonly maxEntriesPerProject?: number;
  readonly maxEvidencePerProject?: number;
}

interface ProjectTraversal {
  readonly manifests: ManifestBoundary[];
  readonly evidence: Evidence[];
  readonly filesForDigest: string[];
  readonly errors: string[];
}

function displayPath(path: string, devRoot: string, authorityRoot: string): string {
  if (path === authorityRoot || path.startsWith(`${authorityRoot}/`)) {
    const suffix = relativeTo(authorityRoot, path);
    return suffix === "." ? "$SOVERAIN2_ROOT" : `$SOVERAIN2_ROOT/${suffix}`;
  }
  if (path === devRoot || path.startsWith(`${devRoot}/`)) {
    const suffix = relativeTo(devRoot, path);
    return suffix === "." ? "$DEV_ROOT" : `$DEV_ROOT/${suffix}`;
  }
  return `$EXTERNAL/${basename(path)}`;
}

function evidencePattern(line: string, file: string): { channel: UsageChannel; kind: string } | null {
  const normalized = line.replace(/\\/g, "/");
  const extension = extname(file).toLowerCase();
  const documentation = extension === ".md" || extension === ".txt";
  if (/products\/[^/]+\/src\//i.test(normalized)) {
    return documentation
      ? { channel: "spec-planned", kind: "documented-product-source-reference" }
      : { channel: "copied-legacy-violation", kind: "product-source-deep-import" };
  }
  if (/packages\/[^/]+\/src\//i.test(normalized) && /soverain2|@soverain|\.\.\/soverain/i.test(normalized)) {
    return documentation
      ? { channel: "spec-planned", kind: "documented-package-source-reference" }
      : { channel: "copied-legacy-violation", kind: "package-source-deep-import" };
  }
  if (/(?:\.\.\/|\/dev\/)soverain\/packages|@soverain\/stack/i.test(normalized)) {
    return documentation
      ? { channel: "spec-planned", kind: "documented-legacy-provider-reference" }
      : { channel: "copied-legacy-violation", kind: "legacy-provider-dependency" };
  }
  if (/vendor\/harkness|0\.0\.0-athena-shim|class\s+HarknessStub/i.test(normalized)) {
    return documentation
      ? { channel: "spec-planned", kind: "documented-semantic-replica" }
      : { channel: "copied-legacy-violation", kind: "local-semantic-replica" };
  }
  if ((basename(file) === "soverain.lock.json" && /revision/i.test(normalized)) || (/(?:revision|commit|sha)["'\s:=-]+[0-9a-f]{7,40}/i.test(normalized) && /soverain2/i.test(normalized))) {
    return { channel: "copied-legacy-violation", kind: "consumer-stack-pin" };
  }
  if (/file:[^\s"']*soverain2/i.test(normalized)) {
    return documentation
      ? { channel: "spec-planned", kind: "documented-materialized-package-reference" }
      : { channel: "copied-legacy-violation", kind: "materialized-canonical-package" };
  }
  // {<A consumer selector carrying a canonical sequence ID is reference data, not evidence that it implements Renown. ^contract>}
  if (/renown-sequence/i.test(normalized)) {
    return { channel: documentation ? "spec-planned" : "data-schema", kind: "canonical-sequence-reference" };
  }
  if (/@soverain\//i.test(normalized)) {
    return { channel: "runtime-library", kind: "canonical-package-reference" };
  }
  if (/SOVERAIN2_ROOT|\.\.\/soverain2\/packages|\/soverain2\/packages/i.test(normalized)) {
    return { channel: "tooling-build-ci", kind: "canonical-authority-reference" };
  }
  if (/\b(?:Renown|Harkness|Memore|Harken)\b/.test(line) || (/\b(?:Writ|Sprint|Written)\b/.test(line) && /\b(?:Soverain|Renown|Harkness|Memore|Harken)\b/.test(line))) {
    return { channel: documentation ? "spec-planned" : "data-schema", kind: "primitive-reference" };
  }
  if (/\bsoverain2\b/i.test(line)) {
    return { channel: "spec-planned", kind: "stack-reference" };
  }
  return null;
}

function shouldInspectFile(name: string): boolean {
  if (SKIP_FILES.some((pattern) => pattern.test(name))) return false;
  if (MANIFEST_NAMES.has(name)) return true;
  return TEXT_EXTENSIONS.has(extname(name).toLowerCase());
}

function traverseProject(
  projectPath: string,
  devRoot: string,
  authorityRoot: string,
  maxDepth: number,
  maxEntries: number,
  maxEvidence: number,
): ProjectTraversal {
  const manifests: ManifestBoundary[] = [];
  const evidence: Evidence[] = [];
  const filesForDigest: string[] = [];
  const errors: string[] = [];
  let entriesSeen = 0;
  let limitReported = false;

  const walk = (directory: string, depth: number) => {
    if (entriesSeen >= maxEntries || depth > maxDepth) return;
    let entries;
    try {
      entries = readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    } catch (error) {
      errors.push(`${displayPath(directory, devRoot, authorityRoot)}: ${error instanceof Error ? error.message : String(error)}`);
      return;
    }
    for (const entry of entries) {
      entriesSeen += 1;
      if (entriesSeen > maxEntries) {
        if (!limitReported) {
          errors.push(`Traversal stopped after ${maxEntries} entries.`);
          limitReported = true;
        }
        return;
      }
      const path = join(directory, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        if (entry.name === "vendor") {
          for (const child of sortedDirectoryEntries(path)) {
            if (!/^(?:harkness|soverain|renown|proctor)$/i.test(child)) continue;
            const excerpt = `vendored semantic provider: vendor/${child}`;
            evidence.push({
              logicalPath: displayPath(join(path, child), devRoot, authorityRoot),
              resolvedPath: displayPath(join(path, child), devRoot, authorityRoot),
              channel: "copied-legacy-violation",
              kind: "vendored-stack-provider",
              excerpt,
              digest: sha256(excerpt),
            });
          }
        }
        if (SKIP_DIRECTORIES.has(entry.name)) continue;
        walk(path, depth + 1);
        continue;
      }
      if (!entry.isFile() || !shouldInspectFile(entry.name)) continue;

      const manifestKind = MANIFEST_NAMES.get(entry.name);
      if (manifestKind) {
        manifests.push({
          logicalPath: displayPath(path, devRoot, authorityRoot),
          resolvedPath: displayPath(path, devRoot, authorityRoot),
          manifest: entry.name,
          kind: manifestKind,
        });
      }
      const text = readBoundedText(path);
      if (text === null) continue;
      filesForDigest.push(path);
      const lines = text.split(/\r?\n/);
      for (let index = 0; index < lines.length; index += 1) {
        const line = lines[index] ?? "";
        const match = evidencePattern(line, path);
        // {<The display budget may omit ordinary evidence, but it must retain every detected authority violation. ^invariant>}
        if (!match || (evidence.length >= maxEvidence && match.channel !== "copied-legacy-violation")) continue;
        const excerpt = sanitizeExcerpt(line);
        evidence.push({
          logicalPath: displayPath(path, devRoot, authorityRoot),
          resolvedPath: displayPath(path, devRoot, authorityRoot),
          line: index + 1,
          channel: match.channel,
          kind: match.kind,
          excerpt,
          digest: sha256(excerpt),
        });
      }
    }
  };

  walk(projectPath, 0);
  return { manifests, evidence, filesForDigest, errors };
}

function deduplicateEvidence(evidence: readonly Evidence[]): Evidence[] {
  const seen = new Set<string>();
  const result: Evidence[] = [];
  for (const item of evidence) {
    const key = `${item.logicalPath}:${item.line ?? 0}:${item.kind}:${item.digest}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(item);
  }
  return result;
}

function deriveUsageLevel(channels: readonly UsageChannel[]): UsageLevel {
  if (channels.includes("copied-legacy-violation")) return "stub-legacy";
  if (channels.includes("runtime-library")) return "linked";
  if (channels.includes("tooling-build-ci") || channels.includes("data-schema")) return "mention";
  if (channels.includes("spec-planned")) return "planned";
  if (channels.includes("operations")) return "mention";
  return "none";
}

function scanBuildBrief(
  id: string,
  logicalPath: string,
  resolvedPath: string,
  devRoot: string,
  authorityRoot: string,
): BuildBriefRecord | null {
  const names = new Set(sortedDirectoryEntries(resolvedPath));
  if (!BRIEF_FILES.every((name) => names.has(name))) return null;
  const seed = BRIEF_SEEDS[id];
  const manifest = readBoundedText(join(resolvedPath, "manifest.yaml")) ?? "";
  const statusMatch = manifest.match(/^\s*status:\s*["']?([^\n"']+)/im);
  const status = statusMatch?.[1]?.trim().toUpperCase() ?? "UNKNOWN";
  return {
    id,
    logicalPath: displayPath(logicalPath, devRoot, authorityRoot),
    resolvedPath: displayPath(resolvedPath, devRoot, authorityRoot),
    status,
    relationship: seed?.relationship ?? "unknown",
    matchedProjects: seed?.matchedProjects ?? [],
    confidence: seed ? "high" : "low",
    usableNow: seed?.usableNow ?? [],
    ordinaryStackGaps: seed?.ordinaryStackGaps ?? [],
    protectedTypeProposals: seed?.protectedTypeProposals ?? [],
    developmentHypothesis: seed?.developmentHypothesis ?? "No evidence-backed development hypothesis has been recorded.",
    userHypothesis: seed?.userHypothesis ?? "No evidence-backed user hypothesis has been recorded.",
    acceptanceExperiment: seed?.acceptanceExperiment ?? "A project-specific acceptance experiment is required before this brief drives stack work.",
  };
}

export function scanFleet(options: ScanOptions = {}): FleetSnapshot {
  const devRootResult = safeRealpath(options.devRoot ?? DEFAULT_DEV_ROOT);
  if (!devRootResult.ok) throw new Error(`Cannot resolve dev root: ${devRootResult.error}`);
  const authorityResult = safeRealpath(options.authorityRoot ?? REPO_ROOT);
  if (!authorityResult.ok) throw new Error(`Cannot resolve authority root: ${authorityResult.error}`);
  const devRoot = devRootResult.path;
  const authorityRoot = authorityResult.path;
  const now = options.now ?? new Date().toISOString();
  const maxDepth = options.maxDepth ?? 6;
  const maxEntries = options.maxEntriesPerProject ?? 5_000;
  const maxEvidence = options.maxEvidencePerProject ?? 120;
  const projects: ProjectRecord[] = [];
  const buildBriefs: BuildBriefRecord[] = [];

  for (const name of sortedDirectoryEntries(devRoot)) {
    const logicalPath = join(devRoot, name);
    let info;
    try {
      info = lstatSync(logicalPath);
    } catch (error) {
      projects.push({
        id: slug(name),
        logicalPath: displayPath(logicalPath, devRoot, authorityRoot),
        resolvedPath: null,
        entryKind: "unreadable",
        gitRoot: false,
        manifests: [],
        usageChannels: [],
        usageLevel: "none",
        evidence: [],
        lifecycle: "unreadable",
        readiness: defaultReadiness(undefined),
        capabilities: [],
        observableOutcome: null,
        acceptanceCommand: null,
        stackGaps: [],
        violations: [],
        scanErrors: [error instanceof Error ? error.message : String(error)],
        notes: [],
      });
      continue;
    }

    const real = safeRealpath(logicalPath);
    const entryKind = info.isSymbolicLink()
      ? "symlink"
      : info.isDirectory()
        ? "directory"
        : info.isFile()
          ? "file"
          : "other";
    const seed = PROJECT_SEEDS[name];
    let traversal: ProjectTraversal = { manifests: [], evidence: [], filesForDigest: [], errors: [] };

    const excludedTopLevel = SKIP_DIRECTORIES.has(name);
    if (entryKind === "directory" && real.ok && !excludedTopLevel) {
      traversal = traverseProject(real.path, devRoot, authorityRoot, maxDepth, maxEntries, maxEvidence);
    }

    if (entryKind === "symlink" && real.ok) {
      const brief = scanBuildBrief(name, logicalPath, real.path, devRoot, authorityRoot);
      if (brief) buildBriefs.push(brief);
      else traversal.errors.push(`Symlink target was not followed: ${sanitizeExcerpt(readlinkSync(logicalPath))}`);
    } else if (entryKind === "directory" && real.ok) {
      const brief = scanBuildBrief(name, logicalPath, real.path, devRoot, authorityRoot);
      if (brief) buildBriefs.push(brief);
    }

    let evidence = deduplicateEvidence(traversal.evidence);
    if (FALSE_POSITIVE_PROJECTS.has(name) && !seed?.usageChannels?.length) {
      evidence = evidence.filter((item) => item.kind !== "primitive-reference");
    }
    if (seed?.usageLevel === "name-only") evidence = [];
    const detectedChannels = [...new Set(evidence.map((item) => item.channel))].sort() as UsageChannel[];
    const usageChannels = [...new Set([...(seed?.usageChannels ?? []), ...detectedChannels])].sort() as UsageChannel[];
    const violations = [...new Set([
      ...(seed?.violations ?? []),
      ...evidence
        .filter((item) => item.channel === "copied-legacy-violation")
        .map((item) => `${item.kind} at ${item.logicalPath}${item.line ? `:${item.line}` : ""}`),
    ])];

    projects.push({
      id: slug(name),
      logicalPath: displayPath(logicalPath, devRoot, authorityRoot),
      resolvedPath: real.ok ? displayPath(real.path, devRoot, authorityRoot) : null,
      entryKind,
      gitRoot: real.ok && sortedDirectoryEntries(real.path).includes(".git"),
      manifests: traversal.manifests,
      usageChannels,
      usageLevel: seed?.usageLevel ?? deriveUsageLevel(usageChannels),
      evidence,
      lifecycle: seed?.lifecycle ?? (excludedTopLevel ? "excluded-infrastructure" : entryKind === "directory" ? "unclassified-project" : "non-project-entry"),
      readiness: defaultReadiness(seed),
      capabilities: seed?.capabilities ?? [],
      observableOutcome: seed?.observableOutcome ?? null,
      acceptanceCommand: seed?.acceptanceCommand ?? null,
      stackGaps: seed?.stackGaps ?? [],
      violations,
      scanErrors: [...traversal.errors, ...(real.ok ? [] : [real.error])],
      notes: seed?.notes ?? [],
    });
  }

  const discoveredManifests = projects.reduce((sum, project) => sum + project.manifests.length, 0);
  const boundaries: ProjectBoundary[] = [];
  for (const project of projects) {
    const grouped = new Map<string, Set<string>>();
    for (const manifest of project.manifests) {
      const root = dirname(manifest.logicalPath);
      const kinds = grouped.get(root) ?? new Set<string>();
      kinds.add(manifest.kind);
      grouped.set(root, kinds);
    }
    for (const [logicalPath, kinds] of grouped) {
      const manifestKinds = [...kinds].sort();
      const deployable = manifestKinds.some((kind) =>
        ["cloudflare-deploy", "vercel-deploy", "container-build", "container-compose", "fly-deploy", "netlify-deploy"].includes(kind),
      );
      boundaries.push({
        id: `${project.id}:${slug(logicalPath.replace(project.logicalPath, "root"))}`,
        projectId: project.id,
        logicalPath,
        manifestKinds,
        boundaryKind: manifestKinds.includes("build-brief") ? "build-brief" : deployable ? "deployable" : "package",
        inheritsCanonicalAuthority: true,
        independentAuthorityAllowed: false,
      });
    }
  }
  boundaries.sort((a, b) => a.id.localeCompare(b.id));
  return {
    schemaVersion: 1,
    generatedAt: now,
    devRoot: "$DEV_ROOT",
    authorityRoot: "$SOVERAIN2_ROOT",
    scanPolicy: {
      staticOnly: true,
      followedBriefSymlinks: true,
      arbitrarySymlinksFollowed: false,
      externalCommandsExecuted: false,
    },
    projects,
    boundaries,
    buildBriefs: buildBriefs.sort((a, b) => a.id.localeCompare(b.id)),
    reconciliation: {
      topLevelEntries: projects.length,
      classifiedEntries: projects.length,
      discoveredManifests,
      discoveredBoundaries: boundaries.length,
      entriesWithErrors: projects.filter((project) => project.scanErrors.length > 0).length,
    },
  };
}
