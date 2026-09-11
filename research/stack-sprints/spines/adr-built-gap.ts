import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

import { runSpine, sha256, type SpineArgs, type SpineReport } from "../harness/evidence.ts";
import { parseRecords } from "../harness/records.ts";

/**
 * adr-built-gap — the spine for the 2026-09-04 census finding: ADR-0045 Accepted, gated six
 * times to F=0/U=0, and unbuilt — nothing in packages/writ-core matches it.
 *
 * {<This spine does not parse intent, only tokens: a top-level directory name followed by `/`
 * and then either a file extension or a trailing `/`. A path an ADR names hypothetically reads
 * the same, on the page, as a path named as built — which is why the metric only counts a named
 * missing path against an Accepted ADR: an Accepted ADR is the one status that claims the
 * repository as it now stands, so its own missing path is the finding. Proposed and Superseded
 * ADRs are scanned the same way so their totals are visible, but neither can move the value.
 * ^contract ^what-counts ^status-gates-the-metric>}
 *
 * {<Per-ADR exact fields go to the reading; the summary carries only the totals and the single
 * worst Accepted ADR, so the judge key is stable across days on an unchanged adr/ tree. Missing
 * lists are capped at ten entries per ADR in the reading; the summary carries none, only counts.
 * ^contract ^canonical>}
 */

/** The sixteen top-level directories a path token may name, exactly as the sprint's authority gave them. */
export const TOP_LEVEL_DIRS = [
  "packages",
  "products",
  "fleet",
  "scripts",
  "conformance",
  "subagent",
  "specs",
  "research",
  "bootstrap",
  "desk",
  "adr",
  "design",
  "plans",
  "principles",
  "vocabulary",
  "portraits",
] as const;

/** File extensions that make a trailing token a named file rather than passing prose. */
export const PATH_EXTENSIONS = ["ts", "rs", "md", "rn", "json", "sh", "toml", "py", "mjs", "html"] as const;

export type AdrStatus = "accepted" | "proposed" | "superseded" | "other";

const STATUS_HEADING = /^##\s+Status\s*$/;
const STATUS_WORD = /^(accepted|proposed|superseded)/i;
const TRAILING_PUNCT = new Set(["`", '"', "'", ",", ".", ")"]);
const PATH_TOKEN = new RegExp(`\\b(?:${TOP_LEVEL_DIRS.join("|")})\\/[^\\s]+`, "g");
const ADR_ID = /^(\d{4})-/;

/**
 * {<Classification rule one, UNCONSTRUCTIBLE (judgments/adr-built-gap-1f44bb17.json). A path
 * token carrying a glob star, a brace-expansion delimiter, an angle-bracket placeholder or a
 * `..` ellipsis range is not a path at all — no filesystem root can hold it — so it is excluded
 * before the named-path list is built and counts neither as named nor as missing. ADR-0047
 * quotes ADR-0022's protected-surface glob for every package's entry file; ADR-0014's
 * placeholder path sits inside a relative-import illustration; ADR-0013 names an ellipsis
 * range between two interface files whose real siblings all exist.
 * ^rule ^unconstructible ^source(adr-0047,adr-0014,adr-0013)>}
 */
const UNCONSTRUCTIBLE_CHARS = ["*", "{", "}", "<", ">"];

export function isUnconstructible(token: string): boolean {
  return UNCONSTRUCTIBLE_CHARS.some((ch) => token.includes(ch)) || token.includes("..");
}

/**
 * {<Classification rule three, INSTALL PRODUCT (judgments/adr-built-gap-1f44bb17.json). A path
 * token with `node_modules` as one of its slash-separated segments names a bun install product,
 * not a repository path: node_modules is gitignored twice over (.gitignore line 5 and lines
 * 31-32, the second guarding the symlink form bun creates in worktrees) and can never be
 * tracked. Excluded before the named-path list is built, the same treatment as rule one.
 * Evidence: ADR-0010's delegation symlinks under packages/renown-index/node_modules/@soverain/.
 * ^rule ^install-product ^source(adr-0010)>}
 */
export function isInstallProduct(token: string): boolean {
  return token.split("/").includes("node_modules");
}

/** The first non-empty line after a `## Status` heading, or null when the ADR carries none. */
export function firstStatusLine(source: string): string | null {
  const lines = source.split("\n");
  const idx = lines.findIndex((l) => STATUS_HEADING.test(l.trim()));
  if (idx === -1) return null;
  for (let i = idx + 1; i < lines.length; i++) {
    const line = lines[i]!;
    if (line.trim() !== "") return line;
  }
  return null;
}

/** Normalizes an ADR's status line to one of the four buckets the metric groups by. */
export function classifyStatus(source: string): AdrStatus {
  const line = firstStatusLine(source);
  if (line === null) return "other";
  const cleaned = line.trim().replace(/^[*_]+/, "").trim();
  const m = STATUS_WORD.exec(cleaned);
  return m === null ? "other" : (m[1]!.toLowerCase() as AdrStatus);
}

function stripTrailingPunct(token: string): string {
  let end = token.length;
  while (end > 0 && TRAILING_PUNCT.has(token[end - 1]!)) end--;
  return token.slice(0, end);
}

function isPathLike(cleaned: string): boolean {
  if (cleaned.length === 0) return false;
  if (cleaned.endsWith("/")) return true;
  return PATH_EXTENSIONS.some((ext) => cleaned.endsWith(`.${ext}`));
}

/** Every distinct repository-relative path an ADR's own text names, sorted. */
export function extractPaths(source: string): string[] {
  const found = new Set<string>();
  const matches = source.match(PATH_TOKEN) ?? [];
  for (const raw of matches) {
    const cleaned = stripTrailingPunct(raw);
    if (!isPathLike(cleaned)) continue;
    if (isUnconstructible(cleaned)) continue;
    if (isInstallProduct(cleaned)) continue;
    found.add(cleaned);
  }
  return [...found].sort();
}

/** Whether a named path exists under root; a trailing `/` names a directory. */
export function pathExists(root: string, relPath: string): boolean {
  const withoutSlash = relPath.endsWith("/") ? relPath.slice(0, -1) : relPath;
  return existsSync(join(root, withoutSlash));
}

/**
 * {<Classification rule two, RENAMED (judgments/adr-built-gap-1f44bb17.json). ADR-0035 moved
 * every developer-facing `.md` to `.rn`; where a renamed document is pointed at by a frozen
 * artifact the pointer was deliberately left behind (specs/rename-ledger.rn), and an Accepted
 * ADR is frozen by subagent/hooks/check-adr.ts. Resolution prefers the ledger's own
 * `record: rename` entries — the exact pointer a frozen artifact still holds — read once per
 * analyzeAll call, never per path. ^rule ^renamed ^source(adr-0035)>}
 */
export function loadRenameMap(root: string): Map<string, string> {
  const ledgerPath = join(root, "specs", "rename-ledger.rn");
  const map = new Map<string, string>();
  if (!existsSync(ledgerPath)) return map;
  for (const rec of parseRecords(readFileSync(ledgerPath, "utf8"), ledgerPath)) {
    if (rec.kind !== "rename") continue;
    const from = rec.fields["from"];
    const to = rec.fields["to"];
    if (from !== undefined && to !== undefined) map.set(from, to);
  }
  return map;
}

/**
 * Whether a missing `.md` path counts as present under rule two. Resolves through
 * loadRenameMap's ledger entries first; falls back to the plain `.md` to `.rn` sibling check
 * for every pair the ledger's own text says had its inbound references rewritten in the same
 * commit and so needed no ledger entry.
 */
export function resolvesRenamed(root: string, relPath: string, renameMap: ReadonlyMap<string, string>): boolean {
  if (!relPath.endsWith(".md")) return false;
  const ledgerTarget = renameMap.get(relPath);
  if (ledgerTarget !== undefined) return pathExists(root, ledgerTarget);
  return pathExists(root, `${relPath.slice(0, -3)}.rn`);
}

/**
 * {<Classification rule four, STAGED (judgments/adr-built-gap-1f44bb17.json). A missing path
 * counts as present when the identical relative path exists under
 * fleet/type-change-candidates/staging/<any>/ — the corpus's own record that a protected byte
 * awaits an ADR-0022 ceremony rather than a build that never happened. ADR-0041 section 4
 * stages products/svrn-vscode/package.json at fleet/type-change-candidates/staging/svrn-vscode/,
 * and ADR-0042 restates the arrangement. ^rule ^staged ^source(adr-0041,adr-0042,adr-0022)>}
 */
export function resolvesStaged(root: string, relPath: string): boolean {
  const stagingRoot = join(root, "fleet", "type-change-candidates", "staging");
  if (!existsSync(stagingRoot)) return false;
  for (const entry of readdirSync(stagingRoot)) {
    const entryRoot = join(stagingRoot, entry);
    if (!statSync(entryRoot).isDirectory()) continue;
    if (pathExists(entryRoot, relPath)) return true;
  }
  return false;
}

export interface AdrRecord {
  id: string;
  file: string;
  status: AdrStatus;
  paths: string[];
  missing: string[];
  bytes: number;
}

/** ADR files directly under root/adr, sorted by name. */
export function listAdrFiles(root: string): string[] {
  const dir = join(root, "adr");
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => ADR_ID.test(f) && f.endsWith(".rn"))
    .sort();
}

export function analyzeAdr(root: string, filename: string, renameMap?: ReadonlyMap<string, string>): AdrRecord | null {
  const m = ADR_ID.exec(filename);
  if (m === null) return null;
  const rel = `adr/${filename}`;
  const abs = join(root, rel);
  const source = readFileSync(abs, "utf8");
  const paths = extractPaths(source);
  const renames = renameMap ?? loadRenameMap(root);
  const missing = paths.filter((p) => !pathExists(root, p) && !resolvesRenamed(root, p, renames) && !resolvesStaged(root, p));
  return {
    id: m[1]!,
    file: rel,
    status: classifyStatus(source),
    paths,
    missing,
    bytes: statSync(abs).size,
  };
}

export function analyzeAll(root: string): AdrRecord[] {
  const renameMap = loadRenameMap(root);
  return listAdrFiles(root)
    .map((f) => analyzeAdr(root, f, renameMap))
    .filter((r): r is AdrRecord => r !== null)
    .sort((a, b) => a.id.localeCompare(b.id));
}

function worstAdr(acceptedMissing: readonly AdrRecord[]): string {
  let worst: AdrRecord | null = null;
  for (const r of acceptedMissing) {
    if (worst === null || r.missing.length > worst.missing.length) worst = r;
  }
  return worst === null ? "none" : `${worst.id}:${worst.missing.length}`;
}

export function report(records: readonly AdrRecord[]): SpineReport {
  const accepted = records.filter((r) => r.status === "accepted");
  const proposed = records.filter((r) => r.status === "proposed");
  const superseded = records.filter((r) => r.status === "superseded");
  const acceptedMissing = accepted.filter((r) => r.missing.length > 0);

  const evidence = ["measured"];
  if (acceptedMissing.length > 0) evidence.push("accepted-adr-names-missing-path");
  if (proposed.length > 0) evidence.push("proposed-adr-present");

  const fields: Record<string, string | number> = {};
  for (const r of records) {
    fields[`adr-${r.id}-status`] = r.status;
    fields[`adr-${r.id}-paths`] = r.paths.length;
    fields[`adr-${r.id}-missing`] = r.missing.length;
    fields[`adr-${r.id}-missing-list`] = r.missing.slice(0, 10).join(",") || "none";
  }

  const digestInput = [...records].sort((a, b) => a.file.localeCompare(b.file)).flatMap((r) => [r.file, r.bytes]);

  return {
    sprint: "adr-built-gap",
    metric: "accepted-adrs-naming-missing-paths",
    value: acceptedMissing.length,
    unit: "count",
    direction: "lower",
    fields,
    summary: {
      adrs: records.length,
      accepted: accepted.length,
      proposed: proposed.length,
      superseded: superseded.length,
      "accepted-naming-missing": acceptedMissing.length,
      "paths-named": records.reduce((sum, r) => sum + r.paths.length, 0),
      "paths-missing": records.reduce((sum, r) => sum + r.missing.length, 0),
      "worst-adr": worstAdr(acceptedMissing),
    },
    evidence,
    inputsDigest: sha256(digestInput),
    precision: 3,
  };
}

export function measure(args: SpineArgs): SpineReport {
  if (!existsSync(args.root)) throw new Error(`root ${args.root} does not exist`);
  return report(analyzeAll(args.root));
}

if (import.meta.main) {
  process.exit(await runSpine(process.argv.slice(2), "research/stack-sprints/readings/adr-built-gap.rn", measure));
}
