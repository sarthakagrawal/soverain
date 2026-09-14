#!/usr/bin/env bun
/**
 * {<`fleet docs check` validates the recursive README graph without mutating it.
 * Findings use DD100 through DD114 from the approved application record.
 * ^contract ^invariant>}
 *
 * {<Closed metadata comes from rags/README.rn; every other semantic README rag
 * resolves through a repository-root rag file. ^contract ^closed-metadata>}
 *
 * {<Root README.md and prompts/README.md are protected inputs. This spine never
 * compiles, rewrites, or compares them. ^contract ^exemption>}
 *
 * {<Filesystem segments outside Renown's rag-name grammar use reversible UTF-8
 * nibble letters prefixed by bytes-; decoding still compares exact visible bytes.
 * ^contract ^index-codec>}
 */
import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import {
  markdownProfile,
  metaTree,
  parseDocument,
  isRagNameForVersion,
  writtenTags,
  type RagTree,
  type RenownGraph,
  type SequenceId,
} from "@soverain/renown-core";
import { compileEqual } from "../../scripts/compile-equal.ts";
import { REPO_ROOT } from "./util.ts";

export type DocumentationCode =
  | "DD100"
  | "DD101"
  | "DD102"
  | "DD103"
  | "DD104"
  | "DD105"
  | "DD106"
  | "DD107"
  | "DD108"
  | "DD109"
  | "DD110"
  | "DD111"
  | "DD112"
  | "DD113"
  | "DD114";

export interface DocumentationDiagnostic {
  readonly code: DocumentationCode;
  readonly meaning: string;
}

export const DOCUMENTATION_DIAGNOSTICS: readonly DocumentationDiagnostic[] = Object.freeze([
  { code: "DD100", meaning: "required project or repository root lacks README.rn" },
  { code: "DD101", meaning: "index edge is malformed, repository-escaping, mismatched, duplicated, or unresolved" },
  { code: "DD102", meaning: "index graph contains a cycle" },
  { code: "DD103", meaning: "canonical project is unreachable from repository-root README.rn" },
  { code: "DD104", meaning: "retained README.md is not compile-equal to adjacent README.rn" },
  { code: "DD105", meaning: "project README lacks exactly one dated maturity sequence with evidence" },
  { code: "DD106", meaning: "project README lacks one legal unique H1 matching its registered title, or lacks a first prose definition" },
  { code: "DD107", meaning: "project README lacks exactly one purpose sequence" },
  { code: "DD108", meaning: "project README lacks exactly one entry sequence naming its start and proof command" },
  { code: "DD109", meaning: "project README lacks exactly one contract sequence" },
  { code: "DD110", meaning: "project README lacks exactly one how-to-verify sequence" },
  { code: "DD111", meaning: "project README lacks exactly one owner sequence" },
  { code: "DD112", meaning: "project README lacks complete direct-child index sequences or an explicit leaf sequence" },
  { code: "DD113", meaning: "project README lacks exactly one visible status-line sequence" },
  { code: "DD114", meaning: "definition, purpose, status line, entry path, or first proof command falls outside the first screen" },
]);

export interface DocumentationSpan {
  readonly startLine: number;
  readonly endLine: number;
}

export interface DocumentationFinding {
  readonly code: DocumentationCode;
  readonly project: string;
  readonly path: string;
  readonly span: DocumentationSpan | null;
  readonly evidence: string;
  readonly repairHint: string;
}

export interface DocumentationReport {
  readonly ok: boolean;
  readonly root: string;
  readonly projects: number;
  readonly readmes: number;
  readonly edges: number;
  readonly exemptions: readonly string[];
  readonly diagnostics: readonly DocumentationDiagnostic[];
  readonly findings: readonly DocumentationFinding[];
}

interface RunOptions {
  readonly root?: string;
  readonly write?: (text: string) => void;
}

interface ParsedReadme {
  readonly relPath: string;
  readonly source: string;
  readonly graph: RenownGraph | null;
  readonly parseEvidence: string | null;
}

interface DocumentationEdge {
  readonly source: string;
  readonly destination: string;
  readonly project: string;
  readonly span: DocumentationSpan | null;
  readonly visible: string;
}

interface ReadmeSequence {
  readonly id: SequenceId;
  readonly span: DocumentationSpan | null;
  readonly startByte: number;
  readonly text: string;
  readonly tags: ReadonlySet<string>;
}

interface ReadmeHeading {
  readonly value: string;
  readonly span: DocumentationSpan;
}

const USAGE = "usage: fleet docs check [--report] [--json] [--help]\n";
const ROOT_PROJECT = "repository";
const PROMPTS_PROJECT = "prompts";
const ROOT_README = "README.rn";
const PROMPTS_RENOWN_README = "prompts/README.rn";
const EXEMPTIONS = Object.freeze([
  "README.md is protected input; compile equality is not checked",
  "prompts/README.md remains authoritative; prompts/README.rn is not required",
]);
const ESCAPED_SEGMENT_PREFIX = "bytes-";
const ESCAPED_NIBBLES = /^[a-p]+$/;
const VISIBLE_README = /(?:^|[^A-Za-z0-9._/-])(\/?(?:[A-Za-z0-9._-]+\/)*README\.rn)(?=$|[^A-Za-z0-9_/-])/g;
const ASSESSED_DATE = /\b[0-9]{4}-[0-9]{2}-[0-9]{2}(?:T[0-9:.+-]+Z?)?\b/;
const ENTRY_PATH = /(?:^|[\s`])(?:\.{0,2}\/)?[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*\.(?:html|js|json|md|mjs|rn|rs|toml|ts)(?=$|[\s`;,.)])/;
const PROOF_COMMAND = /`(?:\.\/|bun\b|cargo\b|deno\b|git\b|node\b|npm\b|npx\b|pnpm\b|yarn\b)[^`\n]*`/;
const LEAF_STATEMENT = /\bno\b[^.!?\n]*\bchild projects?\b/i;
const TITLE_ALIASES = Object.freeze(new Map<string, string>([
  ["5.6-sol_analysis/README.rn", "arrow-guardd-arrow-view-analysis"],
  ["d2f/README.rn", "days-to-frontier"],
]));
const DOCUMENTATION_RAGS = Object.freeze([
  "documentation",
  "compile-equal",
  "contract",
  "entry",
  "evidence",
  "findability",
  "first-screen",
  "how-to-verify",
  "index",
  "inventory",
  "maturity",
  "orphan",
  "owner",
  "project-readme",
  "purpose",
  "status-line",
]);

function slash(path: string): string {
  return path.split(sep).join("/");
}

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, "utf8"));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function projectPaths(root: string): readonly string[] {
  const value = readJson(join(root, "maturity.json"));
  if (!isRecord(value) || !Array.isArray(value.projects)) throw new Error("maturity.json must contain a projects array");
  const paths: string[] = [];
  for (const candidate of value.projects) {
    if (!isRecord(candidate) || typeof candidate.path !== "string" || candidate.path.length === 0) {
      throw new Error("every maturity.json project must carry a non-empty path");
    }
    const normalized = slash(candidate.path);
    if (isAbsolute(normalized) || normalized === "." || normalized.split("/").some((part) => part === "" || part === "." || part === "..")) {
      throw new Error(`maturity.json project path escapes or is not normalized: ${candidate.path}`);
    }
    paths.push(normalized);
  }
  if (new Set(paths).size !== paths.length) throw new Error("maturity.json contains duplicate project paths");
  return Object.freeze([...paths].sort((left, right) => left.localeCompare(right)));
}

function closedMetadata(root: string): ReadonlySet<string> {
  const path = join(root, "rags/README.rn");
  const source = readFileSync(path, "utf8");
  const match = /^rags:\s+(.+)$/m.exec(source);
  if (match === null) throw new Error("rags/README.rn does not declare the closed meta vocabulary");
  return new Set(match[1]!.trim().split(/\s+/).filter(Boolean));
}

function resolveDocumentationVocabulary(root: string, metadata: ReadonlySet<string>): void {
  if (!metadata.has("definition")) {
    throw new Error("rags/README.rn does not close the required ^definition metadata rag");
  }
  for (const name of DOCUMENTATION_RAGS) {
    if (metadata.has(name) || existsSync(join(root, `rags/${name}.rn`))) continue;
    throw new Error(`documentation rag ^${name} does not resolve through rags/${name}.rn`);
  }
}

function parseReadme(root: string, relPath: string): ParsedReadme {
  const source = readFileSync(join(root, relPath), "utf8");
  const parsed = parseDocument(source, { documentId: relPath as never, profile: markdownProfile });
  if (!parsed.ok) {
    return {
      relPath,
      source,
      graph: null,
      parseEvidence: parsed.diagnostics.map((diagnostic) => `${diagnostic.code} ${diagnostic.message}`).join("; "),
    };
  }
  return { relPath, source, graph: parsed.graph, parseEvidence: null };
}

function spanOf(graph: RenownGraph, id: SequenceId): DocumentationSpan | null {
  const span = graph.sequences.get(id)?.span;
  return span === undefined || span === null ? null : { startLine: span.startLine, endLine: span.endLine };
}

function readmeSequences(readme: ParsedReadme): readonly ReadmeSequence[] {
  if (readme.graph === null) return [];
  const values: ReadmeSequence[] = [];
  for (const [id, record] of readme.graph.sequences) {
    if (readme.graph.ragIds.has(id as never) || record.virtualKind !== null) continue;
    const sourceSpan = record.span;
    values.push({
      id,
      span: spanOf(readme.graph, id),
      startByte: sourceSpan?.startByte ?? Number.MAX_SAFE_INTEGER,
      text: record.sequence[1],
      tags: new Set(writtenTags(readme.graph, id).map((pair) => String(pair.name))),
    });
  }
  return values.sort((left, right) => left.startByte - right.startByte);
}

function taggedSequences(sequences: readonly ReadmeSequence[], name: string): readonly ReadmeSequence[] {
  return sequences.filter((sequence) => sequence.tags.has(name));
}

function readmeHeadings(readme: ParsedReadme): readonly ReadmeHeading[] {
  const headings: ReadmeHeading[] = [];
  let fence: "`" | "~" | null = null;
  const lines = readme.source.split("\n");
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]!;
    const marker = /^[ \t]{0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (marker !== undefined) {
      const kind = marker[0] as "`" | "~";
      if (fence === null) fence = kind;
      else if (fence === kind) fence = null;
      continue;
    }
    if (fence !== null) continue;
    const match = /^#(?!#)[ \t]+(.+?)[ \t]*$/.exec(line);
    if (match !== null) headings.push({ value: match[1]!, span: { startLine: index + 1, endLine: index + 1 } });
  }
  return headings;
}

function firstSecondLevelHeadingLine(source: string): number {
  let fence: "`" | "~" | null = null;
  const lines = source.split("\n");
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]!;
    const marker = /^[ \t]{0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (marker !== undefined) {
      const kind = marker[0] as "`" | "~";
      if (fence === null) fence = kind;
      else if (fence === kind) fence = null;
      continue;
    }
    if (fence === null && /^##(?!#)(?:[ \t]+|$)/.test(line)) return index + 1;
  }
  return Number.POSITIVE_INFINITY;
}

function registeredTitle(relPath: string): string {
  if (relPath === ROOT_README) return "soverain";
  return TITLE_ALIASES.get(relPath) ?? basename(dirname(relPath));
}

export function encodeIndexSegment(segment: string): string {
  if (isRagNameForVersion(segment, "renown/1.1") && !segment.startsWith(ESCAPED_SEGMENT_PREFIX)) return segment;
  let payload = "";
  for (const byte of new TextEncoder().encode(segment)) {
    payload += String.fromCharCode(0x61 + (byte >> 4), 0x61 + (byte & 0x0f));
  }
  return `${ESCAPED_SEGMENT_PREFIX}${payload}`;
}

function decodeIndexSegment(segment: string): string | null {
  if (!segment.startsWith(ESCAPED_SEGMENT_PREFIX)) return segment;
  const payload = segment.slice(ESCAPED_SEGMENT_PREFIX.length);
  if (payload.length === 0 || payload.length % 2 !== 0 || !ESCAPED_NIBBLES.test(payload)) return null;
  const values: number[] = [];
  for (let index = 0; index < payload.length; index += 2) {
    values.push(((payload.charCodeAt(index) - 0x61) << 4) | (payload.charCodeAt(index + 1) - 0x61));
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(values));
  } catch {
    return null;
  }
}

export function encodeIndexPath(path: string): string {
  const nodes = path.split("/").flatMap((segment) => segment === "README.rn"
    ? ["README", "rn"]
    : [encodeIndexSegment(segment)]);
  return nodes.reduceRight((child, node) => child === "" ? node : `${node}(${child})`, "");
}

export function decodeIndexTree(tree: RagTree): string | null {
  if (tree.modifier !== null || tree.children.length !== 1) return null;
  const nodes: string[] = [];
  let cursor = tree.children[0]!;
  for (;;) {
    if (cursor.modifier !== null || cursor.children.length > 1) return null;
    const decoded = decodeIndexSegment(String(cursor.name));
    if (decoded === null) return null;
    nodes.push(decoded);
    if (cursor.children.length === 0) break;
    cursor = cursor.children[0]!;
  }
  if (nodes.length < 2 || nodes.at(-2) !== "README" || nodes.at(-1) !== "rn") return null;
  return [...nodes.slice(0, -2), "README.rn"].join("/");
}

function visibleReadmePaths(value: string): readonly string[] {
  return [...value.matchAll(VISIBLE_README)].map((match) => match[1]!).filter(Boolean);
}

function projectForReadme(readme: string, projects: readonly string[]): string {
  if (readme === ROOT_README) return ROOT_PROJECT;
  const exact = projects.find((project) => `${project}/README.rn` === readme);
  return exact ?? slash(dirname(readme));
}

function finding(
  code: DocumentationCode,
  project: string,
  path: string,
  span: DocumentationSpan | null,
  evidence: string,
  repairHint: string,
): DocumentationFinding {
  return Object.freeze({ code, project, path, span, evidence, repairHint });
}

function extractEdges(
  root: string,
  readme: ParsedReadme,
  project: string,
): { readonly edges: readonly DocumentationEdge[]; readonly findings: readonly DocumentationFinding[] } {
  if (readme.graph === null) return { edges: [], findings: [] };
  const edges: DocumentationEdge[] = [];
  const findings: DocumentationFinding[] = [];
  const seen = new Set<string>();
  for (const [id, record] of readme.graph.sequences) {
    if (readme.graph.ragIds.has(id as never) || record.virtualKind !== null) continue;
    for (const pair of writtenTags(readme.graph, id)) {
      if (pair.name !== "index") continue;
      const tree = metaTree(readme.graph, pair.occurrence);
      if (tree.children.length === 0) continue;
      const span = spanOf(readme.graph, id);
      const decoded = decodeIndexTree(tree);
      const visible = visibleReadmePaths(record.sequence[1]);
      if (decoded === null || visible.length !== 1 || decoded !== visible[0]) {
        findings.push(finding(
          "DD101",
          project,
          readme.relPath,
          span,
          `index codec mismatch: visible=${visible.join(",") || "none"}; decoded=${decoded ?? "invalid"}`,
          "write one visible README.rn path and one matching unary index meta-tree",
        ));
        continue;
      }
      const value = visible[0]!;
      const absolute = resolve(join(root, dirname(readme.relPath)), value);
      const destination = slash(relative(root, absolute));
      if (isAbsolute(value) || destination === ".." || destination.startsWith("../") || !destination.endsWith("README.rn")) {
        findings.push(finding("DD101", project, readme.relPath, span, `index edge escapes or is not a README.rn destination: ${value}`, "use a normalized repository-contained relative README.rn path"));
        continue;
      }
      if (seen.has(destination)) {
        findings.push(finding("DD101", project, readme.relPath, span, `duplicate index edge to ${destination}`, "keep exactly one child sequence for this destination"));
        continue;
      }
      seen.add(destination);
      edges.push(Object.freeze({ source: readme.relPath, destination, project, span, visible: value }));
      const promptExemption = destination === PROMPTS_RENOWN_README && existsSync(join(root, "prompts/README.md"));
      if (!existsSync(join(root, destination)) && !promptExemption) {
        findings.push(finding("DD101", project, readme.relPath, span, `index edge does not resolve: ${value} -> ${destination}`, `create ${destination} or repair the edge`));
      }
    }
  }
  return { edges, findings };
}

function maturityFindings(readme: ParsedReadme, project: string): readonly DocumentationFinding[] {
  if (readme.graph === null) {
    return [finding("DD105", project, readme.relPath, null, "README has no inspectable maturity sequence", "add exactly one dated sequence carrying ^maturity and evidence")];
  }
  const occurrences = taggedSequences(readmeSequences(readme), "maturity");
  if (occurrences.length === 1 && ASSESSED_DATE.test(occurrences[0]!.text)) return [];
  const span = occurrences[0]?.span ?? null;
  return [finding(
    "DD105",
    project,
    readme.relPath,
    span,
    `expected exactly one dated maturity sequence with evidence; found ${occurrences.length}`,
    "add one dated evidence sequence carrying ^maturity, or remove duplicates",
  )];
}

function requiredTagFinding(
  readme: ParsedReadme,
  project: string,
  sequences: readonly ReadmeSequence[],
  code: DocumentationCode,
  tag: string,
  label: string,
): readonly DocumentationFinding[] {
  const occurrences = taggedSequences(sequences, tag);
  if (occurrences.length > 0) return [];
  return [finding(
    code,
    project,
    readme.relPath,
    occurrences[0]?.span ?? null,
    `required ${label} sequence is absent`,
    `add a sequence carrying ^${tag}`,
  )];
}

function titleCounts(readmes: ReadonlyMap<string, ParsedReadme>): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();
  for (const readme of readmes.values()) {
    const headings = readmeHeadings(readme);
    if (headings.length !== 1 || !isRagNameForVersion(headings[0]!.value, "renown/1.1")) continue;
    const title = headings[0]!.value;
    counts.set(title, (counts.get(title) ?? 0) + 1);
  }
  return counts;
}

function shapeFindings(
  readme: ParsedReadme,
  project: string,
  titles: ReadonlyMap<string, number>,
): readonly DocumentationFinding[] {
  // {<The closed vocabulary README remains governed by its rag-file format; this project-shape pass does not reinterpret that authority. ^invariant ^why>}
  if (readme.relPath === "rags/README.rn") return [];
  const findings: DocumentationFinding[] = [];
  const sequences = readmeSequences(readme);
  const firstProse = sequences[0];
  const definition = firstProse !== undefined;
  const headings = readmeHeadings(readme);
  const expectedTitle = registeredTitle(readme.relPath);
  const title = headings.length === 1 ? headings[0]!.value : null;
  const registeredAlias = TITLE_ALIASES.get(readme.relPath);
  const titleValid = title !== null
    && isRagNameForVersion(title, "renown/1.1")
    && (registeredAlias === undefined || title === registeredAlias)
    && titles.get(title) === 1;
  if (!definition || !titleValid) {
    const titleEvidence = title === null ? `${headings.length} H1 headings` : `H1=${title}; expected=${expectedTitle}; occurrences=${titles.get(title) ?? 0}`;
    findings.push(finding(
      "DD106",
      project,
      readme.relPath,
      headings[0]?.span ?? firstProse?.span ?? null,
      `${titleEvidence}; first prose definition=${definition ? "present" : "missing"}`,
      "use one unique legal H1 matching the registered title and make the first prose sequence define the project",
    ));
  }

  findings.push(...requiredTagFinding(readme, project, sequences, "DD107", "purpose", "purpose"));

  const entries = taggedSequences(sequences, "entry");
  const qualifyingEntries = entries.filter((entry) => ENTRY_PATH.test(entry.text) && PROOF_COMMAND.test(entry.text));
  const validEntry = qualifyingEntries.length === 1;
  if (!validEntry) {
    const value = entries[0]?.text ?? "";
    findings.push(finding(
      "DD108",
      project,
      readme.relPath,
      entries[0]?.span ?? null,
      `expected exactly one entry sequence naming its start and proof command; found ${qualifyingEntries.length} qualifying of ${entries.length}; path=${ENTRY_PATH.test(value) ? "present" : "missing"}; command=${PROOF_COMMAND.test(value) ? "present" : "missing"}`,
      "keep one ^entry sequence with a visible start path and copyable proof command",
    ));
  }

  findings.push(...requiredTagFinding(readme, project, sequences, "DD109", "contract", "contract"));
  findings.push(...requiredTagFinding(readme, project, sequences, "DD110", "how-to-verify", "how-to-verify"));
  findings.push(...requiredTagFinding(readme, project, sequences, "DD111", "owner", "owner"));

  const indexes = taggedSequences(sequences, "index");
  let structural = false;
  let leaf = false;
  if (readme.graph !== null) {
    for (const sequence of indexes) {
      for (const pair of writtenTags(readme.graph, sequence.id)) {
        if (pair.name !== "index") continue;
        if (metaTree(readme.graph, pair.occurrence).children.length > 0) structural = true;
        else if (LEAF_STATEMENT.test(sequence.text)) leaf = true;
      }
    }
  }
  if (!structural && !leaf) {
    findings.push(finding(
      "DD112",
      project,
      readme.relPath,
      indexes[0]?.span ?? null,
      `structural child indexes=${structural ? 1 : 0}; explicit leaf=${leaf ? 1 : 0}`,
      "write one structural ^index sequence per child or one visible bare ^index leaf sequence",
    ));
  }

  const statuses = taggedSequences(sequences, "status-line");
  const visibleStatus = statuses.length === 1 && /\bStatus\s*:/i.test(statuses[0]!.text);
  if (!visibleStatus) {
    findings.push(finding(
      "DD113",
      project,
      readme.relPath,
      statuses[0]?.span ?? null,
      `expected exactly one visible status-line sequence; found ${statuses.length}`,
      "keep one visible Status sequence carrying ^status-line",
    ));
  }

  const firstH2Line = firstSecondLevelHeadingLine(readme.source);
  const firstScreen = (sequence: ReadmeSequence | undefined): boolean => sequence?.span !== null
    && sequence?.span !== undefined
    && sequence.span.startLine < firstH2Line;
  const misplaced: string[] = [];
  if (definition && !firstScreen(firstProse)) misplaced.push("definition");
  const purposes = taggedSequences(sequences, "purpose");
  const firstScreenPurpose = purposes.find(firstScreen);
  if (purposes.length > 0 && firstScreenPurpose === undefined) misplaced.push("purpose");
  if (statuses.length === 1 && !firstScreen(statuses[0])) misplaced.push("status line");
  const qualifyingEntry = qualifyingEntries[0];
  if (qualifyingEntries.length === 1 && !firstScreen(qualifyingEntry)) misplaced.push("entry path and first proof command");
  if (misplaced.length > 0) {
    const misplacedSequence = [firstProse, purposes[0], statuses[0], qualifyingEntry]
      .find((sequence) => sequence !== undefined && !firstScreen(sequence));
    findings.push(finding(
      "DD114",
      project,
      readme.relPath,
      misplacedSequence?.span ?? null,
      `outside first screen: ${misplaced.join(", ")}`,
      "move definition, purpose, visible status, entry path, and first proof command before the first H2",
    ));
  }

  return findings;
}

function cycleFindings(edges: readonly DocumentationEdge[]): readonly DocumentationFinding[] {
  const adjacency = new Map<string, DocumentationEdge[]>();
  for (const edge of edges) {
    const outgoing = adjacency.get(edge.source);
    if (outgoing === undefined) adjacency.set(edge.source, [edge]);
    else outgoing.push(edge);
  }
  const state = new Map<string, 0 | 1 | 2>();
  const stack: string[] = [];
  const signatures = new Set<string>();
  const findings: DocumentationFinding[] = [];
  const visit = (node: string): void => {
    state.set(node, 1);
    stack.push(node);
    for (const edge of adjacency.get(node) ?? []) {
      const nextState = state.get(edge.destination) ?? 0;
      if (nextState === 0) visit(edge.destination);
      else if (nextState === 1) {
        const start = stack.lastIndexOf(edge.destination);
        const cycle = [...stack.slice(start), edge.destination];
        const signature = [...new Set(cycle)].sort((left, right) => left.localeCompare(right)).join("|");
        if (signatures.has(signature)) continue;
        signatures.add(signature);
        findings.push(finding("DD102", edge.project, edge.source, edge.span, `index cycle: ${cycle.join(" -> ")}`, "remove or redirect one cycle edge"));
      }
    }
    stack.pop();
    state.set(node, 2);
  };
  for (const node of [...adjacency.keys()].sort((left, right) => left.localeCompare(right))) {
    if ((state.get(node) ?? 0) === 0) visit(node);
  }
  return findings;
}

function reachableReadmes(edges: readonly DocumentationEdge[]): ReadonlySet<string> {
  const adjacency = new Map<string, string[]>();
  for (const edge of edges) {
    const outgoing = adjacency.get(edge.source);
    if (outgoing === undefined) adjacency.set(edge.source, [edge.destination]);
    else outgoing.push(edge.destination);
  }
  const reached = new Set<string>();
  const pending = [ROOT_README];
  while (pending.length > 0) {
    const node = pending.pop()!;
    if (reached.has(node)) continue;
    reached.add(node);
    for (const destination of adjacency.get(node) ?? []) pending.push(destination);
  }
  return reached;
}

function compileFindings(root: string, projects: readonly string[]): readonly DocumentationFinding[] {
  const findings: DocumentationFinding[] = [];
  for (const project of projects) {
    if (!project.startsWith("packages/") && !project.startsWith("products/")) continue;
    const markdown = join(root, project, "README.md");
    if (!existsSync(markdown)) continue;
    const renown = join(root, project, "README.rn");
    if (!existsSync(renown)) continue;
    const outcome = compileEqual(renown, markdown, "markdown");
    if (outcome.kind === "equal") continue;
    const evidence = outcome.kind === "differ"
      ? `README projection differs: ${outcome.annotated.digest} != ${outcome.source.digest}`
      : outcome.kind === "diagnostics"
        ? outcome.lines.join("; ")
        : outcome.message;
    findings.push(finding("DD104", project, `${project}/README.md`, null, evidence, `regenerate ${project}/README.md from ${project}/README.rn and rerun compile-equal`));
  }
  return findings;
}

export function inspectDocumentation(rootInput: string = REPO_ROOT): DocumentationReport {
  const root = resolve(rootInput);
  const projects = projectPaths(root);
  const metadata = closedMetadata(root);
  resolveDocumentationVocabulary(root, metadata);
  const findings: DocumentationFinding[] = [];
  const readmes = new Map<string, ParsedReadme>();
  const expected = [ROOT_README, ...projects.filter((project) => project !== PROMPTS_PROJECT).map((project) => `${project}/README.rn`)];

  for (const relPath of expected) {
    const absolute = join(root, relPath);
    const project = projectForReadme(relPath, projects);
    if (!existsSync(absolute)) {
      findings.push(finding("DD100", project, relPath, null, `${relPath} is absent`, `create ${relPath} under the documentation rag`));
      continue;
    }
    readmes.set(relPath, parseReadme(root, relPath));
  }

  const edges: DocumentationEdge[] = [];
  const pending = [...readmes.keys()];
  const inspected = new Set<string>();
  while (pending.length > 0) {
    const relPath = pending.shift()!;
    if (inspected.has(relPath)) continue;
    inspected.add(relPath);
    const readme = readmes.get(relPath)!;
    const project = projectForReadme(relPath, projects);
    const extracted = extractEdges(root, readme, project);
    findings.push(...extracted.findings);
    edges.push(...extracted.edges);
    for (const edge of extracted.edges) {
      if (edge.destination === PROMPTS_RENOWN_README || readmes.has(edge.destination) || !existsSync(join(root, edge.destination))) continue;
      const child = parseReadme(root, edge.destination);
      readmes.set(edge.destination, child);
      pending.push(edge.destination);
    }
  }

  const titles = titleCounts(readmes);
  for (const readme of readmes.values()) {
    const project = projectForReadme(readme.relPath, projects);
    findings.push(...maturityFindings(readme, project));
    findings.push(...shapeFindings(readme, project, titles));
  }

  findings.push(...cycleFindings(edges));
  const reached = reachableReadmes(edges);
  for (const project of projects) {
    const readme = `${project}/README.rn`;
    if (!reached.has(readme)) findings.push(finding("DD103", project, readme, null, `${project} is unreachable from ${ROOT_README}`, `add one repository-root index path reaching ${readme}`));
  }
  findings.push(...compileFindings(root, projects));
  findings.sort((left, right) => left.code.localeCompare(right.code)
    || left.project.localeCompare(right.project)
    || left.path.localeCompare(right.path)
    || left.evidence.localeCompare(right.evidence));
  return Object.freeze({
    ok: findings.length === 0,
    root,
    projects: projects.length,
    readmes: readmes.size,
    edges: edges.length,
    exemptions: EXEMPTIONS,
    diagnostics: DOCUMENTATION_DIAGNOSTICS,
    findings: Object.freeze(findings),
  });
}

function renderFinding(value: DocumentationFinding): string {
  const location = value.span === null ? value.path : `${value.path}:${value.span.startLine}`;
  return `${value.code}\t${value.project}\t${location}\t${value.evidence}\trepair: ${value.repairHint}\n`;
}

function renderReport(report: DocumentationReport, reportMode: boolean): string {
  let output = "";
  if (reportMode) output += `documentation report: ${report.projects} projects, ${report.readmes} README.rn files, ${report.edges} index edges\n`;
  for (const exemption of report.exemptions) output += `exempt\t${exemption}\n`;
  for (const value of report.findings) output += renderFinding(value);
  output += `documentation ${reportMode ? "report" : "check"}: ${report.ok ? "PASS" : "FAIL"} (${report.findings.length} findings)\n`;
  return output;
}

function parseArgv(argv: readonly string[]): { readonly report: boolean; readonly json: boolean } | null {
  if (argv[0] !== "check") return null;
  const flags = argv.slice(1);
  if (flags.some((flag) => flag !== "--report" && flag !== "--json")) return null;
  return { report: flags.includes("--report"), json: flags.includes("--json") };
}

export async function run(argv: readonly string[], options: RunOptions = {}): Promise<number> {
  const output = options.write ?? ((text: string) => { process.stdout.write(text); });
  if (argv.includes("--help") || argv.includes("-h")) {
    output(USAGE);
    return 0;
  }
  const parsed = parseArgv(argv);
  if (parsed === null) {
    output(USAGE);
    return 2;
  }
  try {
    const report = inspectDocumentation(options.root ?? REPO_ROOT);
    output(parsed.json ? `${JSON.stringify(report, null, 2)}\n` : renderReport(report, parsed.report));
    return parsed.report ? 0 : report.ok ? 0 : 1;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    output(parsed.json
      ? `${JSON.stringify({ ok: false, error: message, diagnostics: DOCUMENTATION_DIAGNOSTICS, findings: [] }, null, 2)}\n`
      : `documentation ${parsed.report ? "report" : "check"}: UNCHECKABLE — ${message}\n`);
    return parsed.report ? 0 : 2;
  }
}

if (import.meta.main) process.exitCode = await run(Bun.argv.slice(2));
