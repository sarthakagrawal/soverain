/**
 * `fleet attest` — the verbatim compiler (PLAN_portrait-one-shot_20260902.rn,
 * Track A). `fleet attest <file.rn> [--sources <path>...] [--json]` reads one
 * renown file, finds every sequence carrying `^quote(<subject>)`, and checks
 * the sequence's own quoted span against a source corpus by exact byte
 * substring search. It turns the portrait's one rule about him — quote
 * verbatim or say so — into a compile-time-shaped check, per portrait §4
 * "The verbatim compiler".
 *
 * {<`--repo <path>` is not in the brief's own usage line but is "the verb's
 * own" flag §1 permits: it is Track I's own `fleet galley`/`fleet writer`
 * pattern ("--repo, default: the repository the verb runs in"), added here
 * for the identical reason — `run(argv)` has no channel for a test to hand it
 * a scratch repository otherwise, and this verb genuinely shells out to git
 * and walks `prompts/`/`design-questions/`, which `fleet/test/attest.test.ts`
 * must do against a hermetic scratch repo, never the development repo (§1
 * ^tests, m4-interfaces §9.1). ^decision ^why>}
 *
 * {<Portrait detection and its `sources:` header are read with two plain
 * regexes over the RAW file text (`/^schema:\s*soverain\/portrait@1\s*$/m`
 * and `/^sources:\s*(.+)$/m`), not by walking the parsed sequence tree. A
 * portrait's header fields are one `key: value` per physical line by every
 * example in this tree (portraits/sarthak-2026-09-02.rn), so the regex is
 * exactly as correct as a structural walk and needs no coupling to
 * `astDocument`'s row shape for a single header field. ^decision ^why>}
 *
 * {<The `sources:` line is prose, not a clean path list — segments are
 * `path (comment)`, `path` `answer lines`, and one bare `git log (...)` that
 * names no path at all. `parseSourceHeaderTokens` takes the first
 * whitespace-delimited token of each `|`-separated segment and keeps it only
 * if it contains `/` or ends in a known content extension; "git log (...)"
 * fails both tests and is correctly dropped, since git log is already a
 * separate default source. Every path this misses only means a quote is
 * checked against fewer sources than it could be — the failure mode is a
 * false RNQ01, never a false "attested" — which is the safe direction for a
 * compiler whose whole job is to catch fabricated attribution. ^decision
 * ^why>}
 *
 * {<Sequences are read via `astDocument` with `EMPTY_ENVIRONMENT`, the same
 * choice `registers.ts` makes and for the same reason: this verb never
 * consults `declarationsUsed`, only sequence spans, parentage and occurrence
 * name/meta-rags, none of which need a loaded registry. ^decision ^why>}
 *
 * {<A `^quote(<subject>)` occurrence's subject is read from the occurrences
 * that target the quote occurrence itself (its meta-rag children), not from
 * `AstOccurrenceRow.metaRags` resolved a second way — both name the same ids,
 * but reading via `targetId` reuses the one occurrence index this file
 * already builds for typing lookups. A quote occurrence whose target is a RAG
 * rather than a text sequence (nesting `^quote()` onto another rag) is
 * skipped rather than guessed at; no file in this repository does this today.
 * ^decision ^why>}
 *
 * {<Typing precedence when a sequence carries both `^verbatim` and
 * `^recorded` (the brief does not say; no file in this repository does it):
 * `^verbatim` wins and the span is checked. Checking is always the safer
 * default — a wrongly-checked `^recorded` claim can only ever pass or
 * surface a real mismatch, never hide one. ^decision ^why>}
 *
 * {<The quoted span is the longest `"..."` run in the sequence's OWN value
 * (`astDocument` already strips the rag list off the end), matched by
 * `/"([^"]*)"/g` and compared by length; an empty `""` counts as no span
 * (RNQ03) rather than a vacuous match against byte offset zero of the first
 * source, which `Buffer.indexOf` of an empty needle would otherwise report as
 * a false "attested". ^invariant ^hazard>}
 *
 * {<Search is byte-exact via `Buffer.indexOf` on UTF-8-encoded needles against
 * UTF-8 source bytes, never `String.includes` — every file this verb reads
 * carries em dashes and curly quotes, multi-byte in UTF-8 but the brief's own
 * words are "exact byte substring search over each source's raw bytes".
 * Unlike `registers.ts` this file never slices by byte offset (it only counts
 * `\n` bytes before a match to report a line number), so it needs no
 * char-index/byte-offset table. ^decision ^why>}
 *
 * {<The retry-after-unwrap step is exactly the brief's own transform —
 * `"\n> "` then bare `"\n"` inside the span become one space — applied once,
 * to the WHOLE source list, only after the first pass over every source has
 * already failed; it is never interleaved per-source, so "attested" always
 * wins over "attested after unwrap" whenever both would succeed. ^decision
 * ^why>}
 *
 * {<Nearest-source-on-failure is "the longest PREFIX of the quoted span that
 * occurs as a literal substring somewhere in that source", found per source
 * by a monotonic binary search over prefix length (`k` found implies `k-1`
 * found at the same offset, so bisection is valid) — the plan's own words are
 * "longest common prefix", and this is that phrase read as "prefix of the
 * quote", which is the only reading that reuses the exact-search machinery
 * and gives the author something concrete ("this many characters in, the
 * source stops agreeing with you"). Its known blind spot: a corruption at the
 * very START of a span (an analyst-added leading ellipsis, say) defeats every
 * candidate equally, since the mismatch is at prefix position zero for all of
 * them — that case degrades to "no source stands out" rather than pointing at
 * the true source, and is reported as such rather than papered over with a
 * fuzzier (and non-deterministic-feeling) substring search. ^decision
 * ^hazard>}
 *
 * {<Git commit messages are read once via `git log --all
 * --format=%H%x1f%B%x1e` (unit/record separator bytes unlikely in any real
 * message) and treated as one pseudo-source per commit, labelled
 * `git:<12-hex>`; a match's "line" is the 1-based line within that commit's
 * own message. Reading is a single forward scan over the raw stdout buffer
 * for the 0x1e byte, trimming the leading newline `git log` inserts between
 * records, rather than a `Buffer.toString().split()` that would have to
 * re-encode the whole log back to UTF-8 before re-splitting it into bytes for
 * the search step. ^decision ^why>}
 *
 * {<The reported "line" for a finding is the QUOTE SEQUENCE's own
 * `span.startLine` (where the opening `{<"..."` begins), not the `^quote(...)`
 * rag's line (the LAST physical line of a multi-line blockquote) — the first
 * is where a reader goes to find the quote, the second is where they go to
 * find its rags, and the brief asks for the former ("line" as the row's
 * locator in a report meant to send the author back to the document).
 * ^decision ^why>}
 */
import { readFileSync, readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { basename, dirname, join, relative, resolve as resolvePath } from "node:path";
import { parseArgs } from "node:util";

import { markdownProfile, parseDocument, type DocumentId, type HostProfile } from "../../packages/renown-core/src/index.ts";
import { astDocument, type AstEnvelope, type AstOccurrenceRow } from "../../packages/renown-index/src/ast.ts";
import type { DocumentParser } from "../../packages/renown-index/src/indexer.ts";
import { EMPTY_ENVIRONMENT } from "../../packages/renown-index/src/registry.ts";
import { REPO_ROOT } from "./util.ts";

const USAGE = `fleet attest <file.rn> [--sources <path>...] [--json]

Checks every sequence carrying ^quote(<subject>) against a source corpus.
Default sources: every file under prompts/, every design-questions/*.rn,
the file's own 'sources:' header line (when it is a portrait), and the
messages of 'git log --all' of this repository.

  --sources  an additional file or directory to search (repeatable)
  --repo     the repository root to scan (default: the repository the verb runs in)
  --json     emit {ok, file, sources, findings, counts} instead of a table
  --help     print this message
`;

type Typing = "verbatim" | "recorded" | "none";
type AttestStatus = "attested" | "attested-after-unwrap" | "recorded" | "RNQ01" | "RNQ02" | "RNQ03";

interface AttestFinding {
  readonly line: number;
  readonly subject: string;
  readonly typing: Typing;
  readonly status: AttestStatus;
  readonly quoted: string | null;
  readonly source: string | null;
  readonly sourceLine: number | null;
}

interface NamedSource {
  readonly label: string;
  readonly bytes: Buffer;
}

// ─── parsing the target file ──────────────────────────────────────────────────

/**
 * {<`DocumentParser` (the interface `astDocument` requires) is declared in
 * `renown-index/src/indexer.ts` against `@soverain/renown-core`'s PACKAGE-NAME
 * import, which this file's flat `tsc -p fleet` program resolves through
 * `packages/renown-core/dist/*.d.ts`; `parseDocument`/`DocumentId` here are
 * imported by RELATIVE PATH into `renown-core/src` instead (this plan's own
 * §1 rule, and the only choice that stays correct inside a git worktree — the
 * repository's node_modules stub for the bare specifier redirects with a
 * hardcoded `../../../` that points OUTSIDE this worktree, back at the
 * primary checkout, confirmed by a throwaway probe during development). The
 * two `DocumentId`/`ParseOutcome` types are therefore structurally identical
 * but nominally distinct declaration instances, and the two casts below are
 * the entire, narrow blast radius of that seam — this file's actual behavior
 * never observes them, since a `DocumentId` is an eraseable brand over
 * `string` at runtime. `registers.ts`/`bequest.ts`/`provenance.ts` (Track B)
 * hit the identical seam from the identical plan-mandated import shape.
 * ^hazard ^decision>}
 */
function nativeParser(profile: HostProfile): DocumentParser {
  return {
    profileName: profile.name,
    parse: (source, documentId) =>
      parseDocument(source, { documentId: documentId as unknown as DocumentId, profile }) as unknown as ReturnType<DocumentParser["parse"]>,
  };
}

function parseRn(source: string, path: string) {
  return astDocument(source, path, nativeParser(markdownProfile), EMPTY_ENVIRONMENT);
}

// ─── portrait sources: header ─────────────────────────────────────────────────

function isPortraitSource(raw: string): boolean {
  return /^schema:\s*soverain\/portrait@1\s*$/m.test(raw);
}

function extractSourcesHeaderLine(raw: string): string | null {
  const match = /^sources:\s*(.+)$/m.exec(raw);
  return match?.[1] ?? null;
}

function looksLikePathToken(token: string): boolean {
  if (token.includes("/")) return true;
  return /\.(rn|md|json|ts|txt)$/.test(token);
}

function parseSourceHeaderTokens(headerLine: string): readonly string[] {
  const tokens: string[] = [];
  for (const segment of headerLine.split("|")) {
    const first = segment.trim().split(/\s+/)[0];
    if (first !== undefined && first !== "" && looksLikePathToken(first)) tokens.push(first);
  }
  return tokens;
}

// ─── resolving source tokens to files ─────────────────────────────────────────

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function listDirFiles(absDir: string): readonly string[] {
  try {
    return readdirSync(absDir, { withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => join(absDir, entry.name))
      .sort();
  } catch {
    return [];
  }
}

function walkFiles(absDir: string): readonly string[] {
  let entries;
  try {
    entries = readdirSync(absDir, { withFileTypes: true });
  } catch {
    return [];
  }
  const out: string[] = [];
  for (const entry of [...entries].sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.name.startsWith(".")) continue;
    const abs = join(absDir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(abs));
    else if (entry.isFile()) out.push(abs);
  }
  return out;
}

function isDirectory(abs: string): boolean {
  try {
    return readdirSync(abs) !== undefined;
  } catch {
    return false;
  }
}

/** A token is a directory (walk recursively), a single-star glob (one directory level), or a direct file. */
function expandSourceToken(token: string, root: string): { readonly files: readonly string[]; readonly missing: boolean } {
  const abs = resolvePath(root, token);
  if (token.endsWith("/") || isDirectory(abs)) return { files: walkFiles(abs), missing: false };
  const base = basename(abs);
  if (base.includes("*")) {
    const dir = dirname(abs);
    const regex = new RegExp(`^${base.split("*").map(escapeRegExp).join("[^/]*")}$`);
    return { files: listDirFiles(dir).filter((path) => regex.test(basename(path))), missing: false };
  }
  try {
    readFileSync(abs);
    return { files: [abs], missing: false };
  } catch {
    return { files: [], missing: true };
  }
}

interface SourceCollection {
  readonly sources: readonly NamedSource[];
  readonly fileCount: number;
  readonly gitCommitCount: number;
  readonly missing: readonly string[];
}

function collectSources(root: string, portraitTokens: readonly string[], cliTokens: readonly string[]): SourceCollection {
  const tokens = ["prompts/", "design-questions/*.rn", ...portraitTokens, ...cliTokens];
  const files = new Set<string>();
  const missing: string[] = [];
  for (const token of tokens) {
    const { files: matched, missing: isMissing } = expandSourceToken(token, root);
    for (const file of matched) files.add(file);
    if (isMissing) missing.push(token);
  }
  const fileSources: NamedSource[] = [...files].sort().map((abs) => ({
    label: relative(root, abs).split("\\").join("/"),
    bytes: readFileSync(abs),
  }));
  const gitSources = gitLogSources(root);
  return {
    sources: [...fileSources, ...gitSources],
    fileCount: fileSources.length,
    gitCommitCount: gitSources.length,
    missing: [...new Set(missing)].sort(),
  };
}

// ─── git log --all messages, one pseudo-source per commit ────────────────────

function gitLogSources(root: string): readonly NamedSource[] {
  const RS = 0x1e;
  const US = 0x1f;
  const NL = 0x0a;
  let stdout: Buffer;
  try {
    const result = spawnSync("git", ["-C", root, "log", "--all", "--format=%H%x1f%B%x1e"], { maxBuffer: 256 * 1024 * 1024 });
    if (result.status !== 0 || result.stdout === null) return [];
    stdout = result.stdout as Buffer;
  } catch {
    return [];
  }
  const sources: NamedSource[] = [];
  let start = 0;
  for (let i = 0; i < stdout.length; i++) {
    if (stdout[i] !== RS) continue;
    let chunkStart = start;
    while (chunkStart < i && stdout[chunkStart] === NL) chunkStart++;
    const chunk = stdout.subarray(chunkStart, i);
    const sep = chunk.indexOf(US);
    if (sep !== -1) {
      const hash = chunk.subarray(0, sep).toString("utf8");
      sources.push({ label: `git:${hash.slice(0, 12)}`, bytes: Buffer.from(chunk.subarray(sep + 1)) });
    }
    start = i + 1;
  }
  return sources;
}

// ─── the quoted span ───────────────────────────────────────────────────────────

function longestQuotedSpan(value: string): string | null {
  let best: string | null = null;
  for (const match of value.matchAll(/"([^"]*)"/g)) {
    const candidate = match[1];
    if (candidate !== undefined && candidate.length > 0 && (best === null || candidate.length > best.length)) best = candidate;
  }
  return best;
}

function unwrapSpan(span: string): string {
  return span.replaceAll("\n> ", " ").replaceAll("\n", " ");
}

// ─── search ────────────────────────────────────────────────────────────────────

function countLine(bytes: Buffer, uptoIndex: number): number {
  let line = 1;
  for (let i = 0; i < uptoIndex; i++) if (bytes[i] === 0x0a) line++;
  return line;
}

function findExact(needle: string, sources: readonly NamedSource[]): { readonly source: string; readonly line: number } | null {
  const needleBytes = Buffer.from(needle, "utf8");
  if (needleBytes.length === 0) return null;
  for (const source of sources) {
    const index = source.bytes.indexOf(needleBytes);
    if (index !== -1) return { source: source.label, line: countLine(source.bytes, index) };
  }
  return null;
}

/** Largest `k` such that `query.slice(0, k)` occurs in `haystack` — monotonic in `k`, so bisection is valid. */
function longestFoundPrefixLength(queryBytes: Buffer, haystack: Buffer): number {
  let lo = 0;
  let hi = queryBytes.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (haystack.indexOf(queryBytes.subarray(0, mid)) !== -1) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

function nearestSource(query: string, sources: readonly NamedSource[]): { readonly source: string; readonly line: number | null } | null {
  const queryBytes = Buffer.from(query, "utf8");
  if (queryBytes.length === 0 || sources.length === 0) return null;
  let best: { readonly source: string; readonly line: number | null; readonly prefixLen: number } | null = null;
  for (const source of sources) {
    const prefixLen = longestFoundPrefixLength(queryBytes, source.bytes);
    if (best !== null && prefixLen <= best.prefixLen) continue;
    const index = prefixLen === 0 ? -1 : source.bytes.indexOf(queryBytes.subarray(0, prefixLen));
    best = { source: source.label, line: index === -1 ? null : countLine(source.bytes, index), prefixLen };
  }
  return best === null ? null : { source: best.source, line: best.line };
}

// ─── the attest pass ───────────────────────────────────────────────────────────

function attestDocument(envelope: AstEnvelope, sources: readonly NamedSource[]): readonly AttestFinding[] {
  const sequenceById = new Map(envelope.sequences.map((sequence) => [sequence.id, sequence]));
  const occurrencesByTarget = new Map<string, AstOccurrenceRow[]>();
  for (const occurrence of envelope.occurrences) {
    const list = occurrencesByTarget.get(occurrence.targetId) ?? [];
    list.push(occurrence);
    occurrencesByTarget.set(occurrence.targetId, list);
  }
  const occurrenceById = new Map(envelope.occurrences.map((occurrence) => [occurrence.id, occurrence]));

  const findings: AttestFinding[] = [];
  for (const quote of envelope.occurrences) {
    if (quote.name !== "quote" || quote.targetKind !== "sequence") continue;
    const sequence = sequenceById.get(quote.targetId);
    if (sequence === undefined) continue;
    const line = sequence.span?.startLine ?? 0;

    const subjectNames = quote.metaRags
      .map((id) => occurrenceById.get(id)?.name)
      .filter((name): name is string => name !== undefined);
    const subject = subjectNames.length > 0 ? subjectNames.join(", ") : "(unspecified)";

    const siblings = occurrencesByTarget.get(sequence.id) ?? [];
    const hasVerbatim = siblings.some((occurrence) => occurrence.name === "verbatim");
    const hasRecorded = siblings.some((occurrence) => occurrence.name === "recorded");
    const typing: Typing = hasVerbatim ? "verbatim" : hasRecorded ? "recorded" : "none";

    if (typing === "none") {
      findings.push({ line, subject, typing, status: "RNQ02", quoted: null, source: null, sourceLine: null });
      continue;
    }
    if (typing === "recorded") {
      findings.push({ line, subject, typing, status: "recorded", quoted: null, source: null, sourceLine: null });
      continue;
    }

    const span = longestQuotedSpan(sequence.value);
    if (span === null) {
      findings.push({ line, subject, typing, status: "RNQ03", quoted: null, source: null, sourceLine: null });
      continue;
    }

    const exact = findExact(span, sources);
    if (exact !== null) {
      findings.push({ line, subject, typing, status: "attested", quoted: span, source: exact.source, sourceLine: exact.line });
      continue;
    }
    const unwrapped = unwrapSpan(span);
    const afterUnwrap = unwrapped === span ? null : findExact(unwrapped, sources);
    if (afterUnwrap !== null) {
      findings.push({ line, subject, typing, status: "attested-after-unwrap", quoted: span, source: afterUnwrap.source, sourceLine: afterUnwrap.line });
      continue;
    }
    const nearest = nearestSource(unwrapped, sources);
    findings.push({
      line,
      subject,
      typing,
      status: "RNQ01",
      quoted: span,
      source: nearest?.source ?? null,
      sourceLine: nearest?.line ?? null,
    });
  }
  return findings.sort((a, b) => a.line - b.line);
}

// ─── rendering ─────────────────────────────────────────────────────────────────

const STATUS_LABEL: Readonly<Record<AttestStatus, string>> = {
  attested: "attested",
  "attested-after-unwrap": "attested after unwrap",
  recorded: "recorded",
  RNQ01: "RNQ01 unattested quotation",
  RNQ02: "RNQ02 untyped quotation",
  RNQ03: "RNQ03 quotation without a quoted span",
};

function sourceLineLabel(finding: AttestFinding): string {
  if (finding.source === null) return "—";
  const nearestTag = finding.status === "RNQ01" ? " (nearest)" : "";
  return finding.sourceLine === null ? `${finding.source}${nearestTag}` : `${finding.source}:${String(finding.sourceLine)}${nearestTag}`;
}

function renderTable(file: string, findings: readonly AttestFinding[], collection: SourceCollection): string {
  const lines: string[] = [];
  lines.push(`fleet attest: ${file}`);
  lines.push(
    `sources: ${String(collection.fileCount)} files, ${String(collection.gitCommitCount)} git log messages` +
      (collection.missing.length > 0 ? ` (${String(collection.missing.length)} referenced sources not found: ${collection.missing.join(", ")})` : ""),
  );
  lines.push("");
  if (findings.length === 0) {
    lines.push("no ^quote(<subject>) sequences found.");
    return `${lines.join("\n")}\n`;
  }
  lines.push("| line | subject | status | source:line |");
  lines.push("| --- | --- | --- | --- |");
  for (const finding of findings) {
    lines.push(`| ${String(finding.line)} | ${finding.subject} | ${STATUS_LABEL[finding.status]} | ${sourceLineLabel(finding)} |`);
  }
  const counts = countByStatus(findings);
  lines.push("");
  lines.push(
    `${String(findings.length)} quotation(s): ${String(counts.attested)} attested, ${String(counts["attested-after-unwrap"])} attested after unwrap, ` +
      `${String(counts.recorded)} recorded, ${String(counts.RNQ01)} unattested (RNQ01), ${String(counts.RNQ02)} untyped (RNQ02), ${String(counts.RNQ03)} no-span (RNQ03).`,
  );
  return `${lines.join("\n")}\n`;
}

function countByStatus(findings: readonly AttestFinding[]): Record<AttestStatus, number> {
  const counts: Record<AttestStatus, number> = { attested: 0, "attested-after-unwrap": 0, recorded: 0, RNQ01: 0, RNQ02: 0, RNQ03: 0 };
  for (const finding of findings) counts[finding.status]++;
  return counts;
}

function hasFailure(findings: readonly AttestFinding[]): boolean {
  return findings.some((finding) => finding.status === "RNQ01" || finding.status === "RNQ02" || finding.status === "RNQ03");
}

// ─── CLI ────────────────────────────────────────────────────────────────────────

export async function run(argv: readonly string[]): Promise<number> {
  let values: { sources?: string[]; repo?: string; json?: boolean; help?: boolean };
  let positionals: string[];
  try {
    const parsed = parseArgs({
      args: argv as string[],
      options: {
        sources: { type: "string", multiple: true, default: [] },
        repo: { type: "string" },
        json: { type: "boolean", default: false },
        help: { type: "boolean", default: false },
      },
      allowPositionals: true,
    });
    values = parsed.values;
    positionals = parsed.positionals;
  } catch (error) {
    process.stderr.write(`fleet attest: ${error instanceof Error ? error.message : "could not parse arguments"}\n`);
    return 2;
  }

  if (values.help) {
    process.stdout.write(USAGE);
    return 0;
  }

  const [file, ...extra] = positionals;
  if (file === undefined) {
    process.stderr.write("fleet attest: needs a <file.rn> operand\n");
    return 2;
  }
  if (extra.length > 0) {
    process.stderr.write(`fleet attest: unexpected operand '${extra[0]}'\n`);
    return 2;
  }

  let source: string;
  try {
    source = readFileSync(file, "utf8");
  } catch (error) {
    process.stderr.write(`fleet attest: ${error instanceof Error ? error.message : `cannot read '${file}'`}\n`);
    return 2;
  }

  const outcome = parseRn(source, file);
  if (!outcome.ok) {
    reportDiagnostics(outcome.diagnostics);
    return 1;
  }

  const root = values.repo !== undefined ? resolvePath(values.repo) : REPO_ROOT;
  const portraitTokens = isPortraitSource(source) ? parseSourceHeaderTokens(extractSourcesHeaderLine(source) ?? "") : [];
  const collection = collectSources(root, portraitTokens, values.sources ?? []);
  const findings = attestDocument(outcome.envelope, collection.sources);
  const failed = hasFailure(findings);

  if (values.json) {
    process.stdout.write(
      `${JSON.stringify({
        ok: !failed,
        schema: "fleet-attest/1",
        file,
        sources: { files: collection.fileCount, gitCommits: collection.gitCommitCount, missing: collection.missing },
        findings,
        counts: countByStatus(findings),
      })}\n`,
    );
    return failed ? 1 : 0;
  }

  process.stdout.write(renderTable(file, findings, collection));
  return failed ? 1 : 0;
}

/** Structural, not `RenownDiagnostic`-typed: see the seam note above `nativeParser`. */
function reportDiagnostics(diagnostics: readonly { readonly code: string; readonly message: string; readonly span: { readonly startLine: number } | null }[]): void {
  for (const diagnostic of diagnostics) {
    const at = diagnostic.span ? ` @${String(diagnostic.span.startLine)}` : "";
    process.stderr.write(`${diagnostic.code} ${diagnostic.message}${at}\n`);
  }
}
