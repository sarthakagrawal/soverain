import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { extname, join, relative, resolve, sep } from "node:path";
import type { ConsumerId, NativeizationCensus } from "./nativeization.ts";
import { canonicalJson, sha256 } from "./nativeization.ts";

export type ReplicaRuleId =
  | "legacy-soverain-authority"
  | "direct-soverain-file-authority"
  | "deep-soverain-import"
  | "vendored-stack-authority"
  | "local-canonical-encoder"
  | "local-native-containment"
  | "local-renown-or-memore-bridge"
  | "copied-soverain-types";

export interface ReplicaFindingV1 {
  readonly ruleId: ReplicaRuleId;
  readonly path: string;
  readonly line: number;
  readonly evidenceDigest: string;
  readonly classifiedBy: readonly string[];
}

export interface NativeizationScanReceiptV1 {
  readonly schema: "fleet/nativeization-scan@1";
  readonly consumerId: ConsumerId;
  readonly source: string;
  readonly censusDigest: string;
  readonly scannedFileCount: number;
  readonly findings: readonly ReplicaFindingV1[];
  readonly unclassified: readonly ReplicaFindingV1[];
  readonly observedAt: string;
  readonly result: "pass" | "blocked";
  readonly scanDigest: string;
}

interface Rule {
  readonly id: ReplicaRuleId;
  readonly content?: RegExp;
  readonly path?: RegExp;
}

const RULES: readonly Rule[] = [
  {
    id: "legacy-soverain-authority",
    content: /(?:file:[^"'\n]*\/soverain\/|\/Users\/[^"'\n]*\/soverain\/|@soverain\/(?:canonical|warehouse|draft-warehouse)\b)/giu,
  },
  {
    id: "direct-soverain-file-authority",
    content: /file:[^"'\n]*soverain2\/packages\//giu,
  },
  {
    id: "deep-soverain-import",
    content: /@soverain\/[^/"']+\/(?:src|products)\//giu,
  },
  {
    id: "vendored-stack-authority",
    content: /(?:file:vendor\/(?:harkness|proctor)|vendor\/(?:harkness|proctor))/giu,
    path: /(?:^|\/)vendor\/(?:harkness|proctor)(?:\/|$)/u,
  },
  {
    id: "local-canonical-encoder",
    content: /(?:function|const)\s+(?:canonicalJson|stableJson|canonicalize)\b/gu,
  },
  {
    id: "local-native-containment",
    content: /(?:sandbox-exec|\blandlock\b|\bseatbelt\b|\bseccomp\b)/giu,
  },
  {
    id: "local-renown-or-memore-bridge",
    content: /(?:renown-bridge|memore-prototype)/giu,
    path: /(?:^|\/)(?:renown-bridge|memore-prototype)(?:\/|$)/u,
  },
  {
    id: "copied-soverain-types",
    path: /(?:^|\/)soverain-types\.[cm]?[jt]s$/u,
  },
] as const;

const TEXT_EXTENSIONS = new Set([
  ".c", ".cc", ".cjs", ".cpp", ".h", ".js", ".json", ".jsx", ".mjs", ".rs", ".toml", ".ts", ".tsx",
]);
const EXCLUDED_DIRECTORIES = new Set([
  ".cache", ".git", ".next", ".vercel", ".worktrees", "build", "coverage", "dist", "node_modules", "orchestration", "playwright-report", "target", "upstream-fixtures",
]);
const MAX_TEXT_BYTES = 2 * 1024 * 1024;

function normalizePath(value: string): string {
  return value.split(sep).join("/");
}

function filesUnder(root: string): readonly string[] {
  const files: string[] = [];
  const visit = (directory: string): void => {
    for (const entry of readdirSync(directory, { withFileTypes: true }).sort((left, right) => left.name.localeCompare(right.name))) {
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        if (!EXCLUDED_DIRECTORIES.has(entry.name)) visit(join(directory, entry.name));
        continue;
      }
      if (!entry.isFile()) continue;
      const extension = extname(entry.name).toLowerCase();
      if (TEXT_EXTENSIONS.has(extension) || entry.name === "Cargo.lock" || entry.name === "package-lock.json") files.push(join(directory, entry.name));
    }
  };
  visit(root);
  return files;
}

function firstLine(source: string, at: number): number {
  let line = 1;
  for (let index = 0; index < at; index += 1) if (source.charCodeAt(index) === 10) line += 1;
  return line;
}

function evidencePath(path: string, prefix: string): string {
  return prefix === "" ? path : `${prefix}/${path}`;
}

function candidateCovers(candidatePath: string, findingPath: string): boolean {
  return candidatePath === findingPath || findingPath.startsWith(`${candidatePath}/`);
}

function classifiedBy(census: NativeizationCensus, consumerId: ConsumerId, path: string): readonly string[] {
  return census.candidates
    .filter((candidate) => candidate.consumerId === consumerId)
    .filter((candidate) => [...candidate.sourcePaths, ...candidate.characterizationTests].some((candidatePath) => candidateCovers(candidatePath, path)))
    .map((candidate) => candidate.candidateId)
    .sort((left, right) => left.localeCompare(right));
}

function finding(rule: Rule, path: string, line: number, source: string, at: number, classified: readonly string[]): ReplicaFindingV1 {
  const start = Math.max(0, at - 80);
  const end = Math.min(source.length, at + 240);
  return {
    ruleId: rule.id,
    path,
    line,
    evidenceDigest: createHash("sha256").update(source.slice(start, end)).digest("hex"),
    classifiedBy: classified,
  };
}

export function scanNativeizationReplicas(options: {
  readonly consumerId: ConsumerId;
  readonly source: string;
  readonly pathPrefix?: string;
  readonly census: NativeizationCensus;
  readonly sourceLabel: string;
  readonly now?: string;
}): NativeizationScanReceiptV1 {
  const root = realpathSync(resolve(options.source));
  const prefix = options.pathPrefix?.replace(/^\/+|\/+$/gu, "") ?? "";
  const files = filesUnder(root);
  const findings: ReplicaFindingV1[] = [];
  for (const absolute of files) {
    const info = lstatSync(absolute);
    if (info.size > MAX_TEXT_BYTES) continue;
    const bytes = readFileSync(absolute);
    if (bytes.includes(0)) continue;
    const source = bytes.toString("utf8");
    const localPath = normalizePath(relative(root, absolute));
    const path = evidencePath(localPath, prefix);
    const classified = classifiedBy(options.census, options.consumerId, path);
    for (const rule of RULES) {
      let at = rule.path?.test(path) ? 0 : -1;
      if (at < 0 && rule.content !== undefined) {
        rule.content.lastIndex = 0;
        const match = rule.content.exec(source);
        at = match?.index ?? -1;
      }
      if (at >= 0) findings.push(finding(rule, path, firstLine(source, at), source, at, classified));
    }
  }
  findings.sort((left, right) => left.path.localeCompare(right.path) || left.ruleId.localeCompare(right.ruleId));
  const unclassified = findings.filter((item) => item.classifiedBy.length === 0);
  const observedAt = options.now ?? new Date().toISOString();
  const unsigned = {
    schema: "fleet/nativeization-scan@1" as const,
    consumerId: options.consumerId,
    source: options.sourceLabel,
    censusDigest: options.census.digest,
    scannedFileCount: files.length,
    findings,
    unclassified,
    observedAt,
    result: unclassified.length === 0 ? "pass" as const : "blocked" as const,
  };
  return { ...unsigned, scanDigest: sha256(canonicalJson(unsigned)) };
}

function rnValue(value: string): string {
  return encodeURIComponent(value).replaceAll("%20", "+");
}

export function nativeizationScanRn(scan: NativeizationScanReceiptV1): string {
  const records = [
    "This Renown receipt records a static replica scan. Evidence is represented only by source-relative locations and bounded-byte digests.",
    "",
    "{<record: nativeization-scan",
    `schema: ${scan.schema}`,
    `consumerId: ${scan.consumerId}`,
    `source: ${rnValue(scan.source)}`,
    `censusDigest: ${scan.censusDigest}`,
    `scannedFileCount: ${scan.scannedFileCount}`,
    `findingCount: ${scan.findings.length}`,
    `unclassifiedCount: ${scan.unclassified.length}`,
    `observedAt: ${scan.observedAt}`,
    `result: ${scan.result}`,
    `scanDigest: ${scan.scanDigest}`,
    "^fleet-nativeization-scan>}",
    "",
  ];
  for (const item of scan.findings) {
    records.push(
      "{<record: replica-finding",
      `ruleId: ${item.ruleId}`,
      `path: ${rnValue(item.path)}`,
      `line: ${item.line}`,
      `evidenceDigest: ${item.evidenceDigest}`,
      `classifiedBy: ${item.classifiedBy.length === 0 ? "none" : item.classifiedBy.join("+")}`,
      "^fleet-nativeization-scan>}",
      "",
    );
  }
  return `${records.join("\n").trimEnd()}\n`;
}

export function writeNativeizationScan(scan: NativeizationScanReceiptV1, authorityRoot: string): string {
  const root = resolve(authorityRoot, "fleet/.local/nativeization-scans");
  mkdirSync(root, { recursive: true, mode: 0o700 });
  const path = join(root, `${scan.consumerId}-${scan.scanDigest.slice(0, 16)}.rn`);
  writeFileSync(path, nativeizationScanRn(scan), { encoding: "utf8", mode: 0o600, flag: "wx" });
  return path;
}
