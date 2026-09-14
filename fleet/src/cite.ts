/**
 * `fleet cite` — the corpus citation compiler (design/corpus-citation-compiler.rn
 * §2, ruling t1-does-the-corpus-become-definitions.rn, option "A with C
 * beneath it"). `fleet cite [--repo <root>] [--json] [--out <path>]
 * [--unresolved-only] [<file>...]` reads every `.rn` document in the corpus
 * (or the named files) and emits one typed citation record per `sources:`
 * header entry and per `^source(<atom>)` / `^cites(<atom>)` / `^via(<atom>)` /
 * `^quote(<subject>)` rag, joining a DOCUMENT-VALUED rag's nickname against
 * the document's own `sources:` entries wherever possible (`^quote` names a
 * subject, not a file, and is never joined). It changes nothing: no corpus
 * file is written, and an unresolved citation is a row in a report, never a
 * build failure (§4, Option B declined).
 *
 * {<The header (`record:`/`schema:`) and the `sources:` line are both read
 * from the RAW file text by plain regex, exactly as `attest.ts`'s
 * `isPortraitSource`/`extractSourcesHeaderLine` do and for the identical
 * reason: every example in this tree writes one `key: value` per physical
 * line, so a regex is exactly as correct as a structural walk and needs no
 * dependency on a document parsing cleanly. This is also why header/sources
 * extraction never fails alongside a parse error — a document whose PROSE
 * fails to parse (a template shell, a deliberately-broken fixture) still
 * gets its header and `sources:` citations reported; only its rag citations
 * (which need the AST) come back empty for that document. ^decision ^why>}
 *
 * {<Rag citations are read via `astDocument`, never by regexing for
 * `\^source(...)` in the raw text — confirmed necessary, not just
 * stylistically preferable, by a real corpus document during development:
 * `renown-agent-logs/2026-09-02-1752-fable-noir-evaluation.rn` mentions
 * `` `^quote(sarthak) ^verbatim` `` and `` `^source(<name>)` `` four times as
 * prose INSIDE backtick code spans, describing the convention rather than
 * using it, and a naive text grep for the pattern would have manufactured
 * four citations that do not exist. `astDocument` correctly emits zero rag
 * occurrences for that file, because backtick-quoted text is not markup.
 * ^decision ^why ^hazard>}
 *
 * {<`^source(<atom>)` (and `^cites`/`^via`/`^quote`) do not carry their
 * argument as a plain string on the occurrence row — a probe of `astDocument`
 * against `portraits/sarthak-2026-09-04-1208.rn` during development showed
 * the argument is itself a nested rag: the `source` occurrence's `metaRags`
 * points at a child occurrence whose `name` IS the atom (`^source(prompt-1208)`
 * parses as an occurrence named `source` with a meta-rag occurrence named
 * `prompt-1208`). The atom is therefore read via `occurrenceById.get(id)?.name`
 * over `metaRags`, the exact same lookup `attest.ts` already uses for
 * `^quote(<subject>)`'s subject — this file extends that lookup to
 * `source`/`cites`/`via` rather than inventing a second mechanism. A rag with
 * more than one meta-rag name (seen nowhere in this corpus today) emits one
 * citation per name rather than joining them, since each name is
 * independently a candidate nickname. ^decision ^why>}
 *
 * {<Import shape: `parseDocument`/`DocumentId` come from `renown-core/src` by
 * RELATIVE path, `DocumentParser`/`EMPTY_ENVIRONMENT` from `renown-index/src`
 * the same way — copying `attest.ts`'s own documented hazard verbatim. Inside
 * a git worktree the repository's node_modules stub for the bare
 * `@soverain/renown-core` specifier redirects with a hardcoded `../../../`
 * that points OUTSIDE this worktree at the primary checkout, so the relative
 * import is the only choice that stays correct here. ^decision ^hazard>}
 *
 * {<The nickname-join ladder (design note §2) runs ONLY against the same
 * document's own `sources:` entries that are real path claims — never
 * against every path in the corpus — because the design's own worked
 * examples (`prompt-1208`) and its failure case (`noir-proposal`, deliberately
 * absent from its document's `sources:` line) both depend on the search space
 * being exactly one document's declared sources, not the whole tree; widening
 * it would turn "the author forgot to declare this source" into a silent
 * false resolution, which the design calls worse than an honest gap.
 * ^decision ^why ^confidence[0.9]>}
 *
 * {<Rung 2 ("stem") is three independent tests, tried in the order the design
 * states them, and EITHER succeeding admits the candidate to that rung's
 * pool: (a) atom equals the candidate's basename-without-extension after
 * stripping a leading `YYYY-MM-DD-` or `YYYY-MM-DD-HHMM-` prefix; (b) atom is
 * shaped `prompt-HHMM` and the candidate's basename contains that exact HHMM
 * immediately after a `YYYY-MM-DD-` date; (c) atom is shaped `proposal-MMDD`
 * and the candidate's basename contains a `YYYY-MM-DD` whose month/day equal
 * MM/DD. All three are basename-only (never the full path), matching the
 * design's own wording ("a basename containing 2026-09-04"). ^decision ^why>}
 *
 * {<Resolution values are NOT shared uniformly across the citation families,
 * despite one flat enum naming all of them. A `sources:`-entry citation IS a
 * path claim already — it needs no ladder — so its resolution is one of
 * `exact` (a concrete, non-prose, non-placeholder path, whatever `blob` later
 * says about it), `external`, `prose`, or `placeholder`, decided once at parse
 * time. A DOCUMENT-VALUED rag citation (`source`/`cites`/`via`) is always a
 * NICKNAME needing the ladder, so its resolution is one of `exact`, `stem`,
 * `slug`, `ambiguous`, `unresolved`, or `placeholder` — it is never `prose` (a
 * nickname atom is never classified prose, only unresolved) and never
 * `external` directly (if the ladder resolves it to a candidate that is itself
 * external, the WINNING RUNG is still reported; `blob`/`pinnable` being
 * null/false already says the resolved path is not at HEAD). This keeps "how
 * it matched" and "is it trackable" as two separate, independently readable
 * facts instead of collapsing them. ^decision ^why ^confidence[0.75]>}
 *
 * {<`^quote(<subject>)` is a THIRD family and never enters the ladder. Its
 * atom names a PERSON, not a document — `^quote(sarthak)` is 1,017 of the
 * corpus's citation tokens — and a person has no path. An earlier revision ran
 * quote atoms through `joinNickname` like any nickname, which resolved 82 of
 * them to `portraits/sarthak-*.rn` and `lexemes/sarthak.rn` and counted those
 * as "resolves to a real file". Every one was a false resolution: the portrait
 * is a document ABOUT the subject, not the source the quotation came from, and
 * the design note's stated invariant is that a false resolution is worse than
 * an honest gap. Quote citations therefore get their own resolution value,
 * `subject`, carry a null `resolvedPath`, and are excluded from both the
 * resolved count and the resolvable denominator. The source a quotation came
 * from is named by the `^source(...)` rag that conventionally sits beside it,
 * and THAT is what the ladder is for. ^decision ^why ^hazard
 * ^subject-is-not-a-path ^confidence[0.9]>}
 *
 * {<A `sources:`-entry token that is a DIRECTORY (`conformance/memoir/records/`,
 * `prompts/`) has no single blob by construction — `git ls-tree` names files,
 * not directories. It is not prose (it has a `/`) and not a placeholder, so it
 * falls into the same "blob undeterminable" bucket as a genuinely external
 * path: resolution `external`, `blob: null`, `pinnable: false`. This is a
 * deliberate simplification, not a missed case — a per-directory blob would
 * require walking and hashing a whole subtree, which is a different (and
 * heavier) feature than this compiler's stated job. ^decision ^why>}
 *
 * {<A `sources:` segment may carry trailing free-form prose with NO
 * parentheses at all — real example, `reviews/noir-math/CONTEXT.rn section 7`
 * — not just the `path (note)` shape the design note's prose emphasizes. This
 * file extends `attest.ts`'s own `parseSourceHeaderTokens` rule ("the first
 * whitespace-delimited token, kept only if it looks like a path") rather than
 * inventing a second convention: after parenthetical-note and `@ <sha>`-pin
 * stripping, if more than one whitespace-separated word remains and the FIRST
 * looks like a path, that word is the path and everything after it joins the
 * note; otherwise (the first word does not look like a path) the whole
 * remainder is prose, matching `attest.ts`'s existing treatment of `git log`.
 * ^decision ^why>}
 *
 * {<Placeholder-atom detection (`isPlaceholderAtom`) is applied to BOTH
 * `sources:`-entry tokens and rag atoms, but only the first is reachable in
 * practice: a probe during development confirmed the renown grammar itself
 * rejects a literal `<...>` or `...` inside a rag argument — `^source(<file>)`
 * and `^source(...)` both fail to parse as RN007 "malformed tag token",
 * failing the WHOLE document's AST rather than yielding an occurrence with an
 * odd atom name. A placeholder can therefore only ever show up in the
 * free-text `sources:` line (a FORMAT.rn-style `<angle-bracket>` fill-in
 * slot), never as an actual `^source`/`^cites`/`^via`/`^quote` argument. The
 * rag-side check is kept anyway, as cheap defensive symmetry with the design
 * note's own wording and a no-op today rather than dead weight tomorrow if a
 * future grammar or convention admits a bracketed placeholder there.
 * ^decision ^why ^hazard>}
 *
 * {<Two DIFFERENT summary counts sit side by side on purpose:
 * "resolves to a real file" counts `resolvedPath !== null` (a concrete path
 * was identified, by direct claim or by the ladder) while "version-pinnable"
 * counts `blob !== null` (that path is additionally PROVEN present at HEAD by
 * `git ls-tree`). They read as duplicates only when every resolved path
 * happens to be tracked; the corpus has real counter-examples (a
 * brace-expansion shorthand in a `sources:` line that resolves to no single
 * tracked blob, an untracked scratch file) where the two numbers diverge, and
 * that divergence is exactly the information the second count exists to
 * surface. ^decision ^why>}
 */
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { basename, join, resolve as resolvePath } from "node:path";
import { parseArgs } from "node:util";

import { markdownProfile, parseDocument, type DocumentId, type HostProfile } from "../../packages/renown-core/src/index.ts";
import { astDocument, type AstOccurrenceRow } from "../../packages/renown-index/src/ast.ts";
import type { DocumentParser } from "../../packages/renown-index/src/indexer.ts";
import { EMPTY_ENVIRONMENT } from "../../packages/renown-index/src/registry.ts";
import { REPO_ROOT, isInside, relativeTo, slug as slugify, stableJson } from "./util.ts";

const USAGE = `fleet cite [--repo <root>] [--json] [--out <path>] [--unresolved-only] [<file>...]

Reads every *.rn document in the corpus (or the named files) and emits one
typed citation record per 'sources:' header entry and per ^source(<atom>) /
^cites(<atom>) / ^via(<atom>) / ^quote(<subject>) rag. A document-valued rag
(^source / ^cites / ^via) has its nickname joined against the document's own
'sources:' entries; ^quote names a SUBJECT, not a file, so it is reported as
resolution 'subject' and never joined. Never modifies the corpus and never
fails on an unresolved citation.

  --repo             repository root to scan (default: the repository the verb runs in)
  --json             emit the full index to stdout
  --out <path>       write the full index to a file
  --unresolved-only  in the emitted citations, keep only resolution: unresolved
  --help             print this message
`;

const EXCLUDED_DIRS: ReadonlySet<string> = new Set(["node_modules", ".worktrees", ".git", "dist"]);
const RAG_MARKER_RE = /\^(source|cites|via|quote)\(/;
const PATH_EXT_RE = /\.(rn|md|json|ts|tsx|txt)$/;
const PLACEHOLDER_LITERALS: ReadonlySet<string> = new Set(["...", "…", "<file>", "<name>", "<path>"]);
const PLACEHOLDER_BRACKET_RE = /^<[^<>]+>$/;
const PIN_RE = /^(.*\S)\s+@\s*([0-9a-fA-F]{7,40})\s*$/;
const DATE_PREFIX_RE = /^\d{4}-\d{2}-\d{2}(?:-\d{4})?-/;
const PROMPT_HHMM_RE = /^prompt-(\d{4})$/;
const PROPOSAL_MMDD_RE = /^proposal-(\d{2})(\d{2})$/;

type Resolution = "exact" | "stem" | "slug" | "ambiguous" | "unresolved" | "external" | "prose" | "placeholder" | "subject";
type CitationKind = "source" | "cites" | "via" | "quote" | "sources-entry";
const RAG_NAMES: ReadonlySet<string> = new Set(["source", "cites", "via", "quote"]);
// {<`quote` is collected as a citation kind but is subject-valued: its atom
//  names a person, never a path, so it never enters the nickname ladder.
//  ^decision ^subject-is-not-a-path>}
const SUBJECT_RAG_NAMES: ReadonlySet<string> = new Set(["quote"]);

interface Citation {
  readonly document: string;
  readonly schema: string | null;
  readonly recordKind: string | null;
  readonly line: number;
  readonly kind: CitationKind;
  readonly token: string;
  readonly note: string | null;
  readonly resolvedPath: string | null;
  readonly resolution: Resolution;
  readonly blob: string | null;
  readonly pinned: string | null;
  readonly pinnable: boolean;
}

interface DocumentInfo {
  readonly path: string;
  readonly schema: string | null;
  readonly recordKind: string | null;
  readonly hasSourcesHeader: boolean;
  readonly parseOk: boolean;
  readonly citationCount: number;
}

interface CiteCounts {
  readonly documents: number;
  readonly documentsWithSourcesHeader: number;
  readonly citationTokens: number;
  readonly resolvedToRealFile: number;
  readonly pinnable: number;
  readonly authorPinned: number;
  readonly unresolved: number;
  readonly ambiguous: number;
  readonly parseErrors: number;
  // {<`citationTokens` is the wrong denominator for "how well does this corpus
  //  cite", because a large share of it CANNOT resolve by construction:
  //  subjects (`^quote(sarthak)`) name people, and prose and placeholder
  //  `sources:` entries are not path claims at all. `resolvable` subtracts
  //  those three, and `resolvedOfResolvable` is the ratio a reader actually
  //  means. Both denominators are printed, because the raw token count is
  //  still the right thing for "how much citation is in the corpus".
  //  ^decision ^why ^the-denominator-is-wrong>}
  readonly subjects: number;
  readonly proseOrPlaceholder: number;
  readonly resolvable: number;
  readonly resolvedOfResolvable: number;
  readonly topSchemas: readonly { readonly schema: string; readonly count: number }[];
}

interface CiteIndex {
  readonly generatedAt: string;
  readonly repo: string;
  readonly head: string | null;
  readonly documents: readonly DocumentInfo[];
  readonly citations: readonly Citation[];
  readonly counts: CiteCounts;
}

// ─── walking the corpus ────────────────────────────────────────────────────

function walkRnFiles(absDir: string, out: string[]): void {
  let entries;
  try {
    entries = readdirSync(absDir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of [...entries].sort((a, b) => a.name.localeCompare(b.name))) {
    if (EXCLUDED_DIRS.has(entry.name)) continue;
    const abs = join(absDir, entry.name);
    if (entry.isDirectory()) walkRnFiles(abs, out);
    else if (entry.isFile() && entry.name.endsWith(".rn")) out.push(abs);
  }
}

// ─── one batched git blob read (design note §2, "not one git spawn per file") ─

function readHeadBlobMap(root: string): { readonly head: string | null; readonly blobs: ReadonlyMap<string, string> } {
  const headResult = spawnSync("git", ["-C", root, "rev-parse", "HEAD"], { encoding: "utf8" });
  const head = headResult.status === 0 ? headResult.stdout.trim() : null;
  if (head === null) return { head: null, blobs: new Map() };

  const lsResult = spawnSync("git", ["-C", root, "ls-tree", "-r", "-z", "HEAD"], { maxBuffer: 256 * 1024 * 1024 });
  const blobs = new Map<string, string>();
  if (lsResult.status !== 0 || lsResult.stdout === null) return { head, blobs };
  const stdout = lsResult.stdout as Buffer;
  let start = 0;
  for (let i = 0; i < stdout.length; i++) {
    if (stdout[i] !== 0) continue;
    const entry = stdout.subarray(start, i).toString("utf8");
    start = i + 1;
    const tab = entry.indexOf("\t");
    if (tab === -1) continue;
    const meta = entry.slice(0, tab).split(" ").filter((part) => part.length > 0);
    const type = meta[1];
    const sha = meta[2];
    const path = entry.slice(tab + 1);
    if (type === "blob" && sha !== undefined) blobs.set(path, sha);
  }
  return { head, blobs };
}

// ─── parsing one document ──────────────────────────────────────────────────

function nativeParser(profile: HostProfile): DocumentParser {
  return {
    profileName: profile.name,
    parse: (source, documentId) =>
      parseDocument(source, { documentId: documentId as unknown as DocumentId, profile }) as unknown as ReturnType<DocumentParser["parse"]>,
  };
}

function extractHeader(raw: string): { readonly recordKind: string | null; readonly schema: string | null } {
  const recordMatch = /\{<record:\s*([A-Za-z0-9_-]+)/.exec(raw);
  const schemaMatch = /^schema:\s*(\S+)\s*$/m.exec(raw);
  return { recordKind: recordMatch?.[1] ?? null, schema: schemaMatch?.[1] ?? null };
}

function countLine(text: string, uptoIndex: number): number {
  let line = 1;
  for (let i = 0; i < uptoIndex; i++) if (text.charCodeAt(i) === 10) line++;
  return line;
}

interface SourceEntry {
  readonly token: string;
  readonly note: string | null;
  readonly pinned: string | null;
  readonly path: string | null; // non-null only for a real path claim (not prose/placeholder)
  readonly isProse: boolean;
  readonly isPlaceholder: boolean;
}

function looksLikePathToken(word: string): boolean {
  return word.includes("/") || PATH_EXT_RE.test(word);
}

function isPlaceholderAtom(atom: string): boolean {
  return PLACEHOLDER_LITERALS.has(atom) || PLACEHOLDER_BRACKET_RE.test(atom);
}

/** One `sources:` header segment (already split on `|`) into a classified entry — see the header's ^decision notes on parenthetical/pin/trailing-prose stripping. */
function parseSourceSegment(rawSegment: string): SourceEntry {
  const stripped = rawSegment.replaceAll("`", "").trim();

  let note: string | null = null;
  let remainder = stripped;
  const parenMatch = /^(.*\S)\s*\(([^()]*)\)\s*$/.exec(remainder);
  if (parenMatch) {
    remainder = parenMatch[1] as string;
    note = parenMatch[2] as string;
  }

  let pinned: string | null = null;
  const pinMatch = PIN_RE.exec(remainder);
  if (pinMatch) {
    remainder = pinMatch[1] as string;
    pinned = (pinMatch[2] as string).toLowerCase();
  }

  const words = remainder.split(/\s+/).filter((word) => word.length > 0);
  const first = words[0] ?? "";

  if (words.length === 0) {
    return { token: stripped, note, pinned, path: null, isProse: true, isPlaceholder: false };
  }
  if (isPlaceholderAtom(first) && words.length === 1) {
    return { token: first, note, pinned, path: null, isProse: false, isPlaceholder: true };
  }
  if (!looksLikePathToken(first)) {
    return { token: remainder, note, pinned, path: null, isProse: true, isPlaceholder: false };
  }
  if (words.length > 1) {
    const trailing = words.slice(1).join(" ");
    note = note !== null ? `${trailing} (${note})` : trailing;
  }
  return { token: first, note, pinned, path: first, isProse: false, isPlaceholder: false };
}

/**
 * Splits a `sources:` segment on a comma that both ends a non-whitespace
 * token and is followed by whitespace — i.e. a comma used as a separator
 * between distinct source claims, never a comma inside a parenthetical note
 * (depth is tracked so `(his bytes, by line)` stays one note, not two
 * fragments). This is a SEPARATE convention from `|`, found already in the
 * wild (`sources: reviews/svrn3-math/DISPATCH.rn, CONTEXT.rn, STEELMAN.rn,
 * triage.rn`, `sources: reviews/noir-and-home-evaluation.rn, which quotes
 * ...`), the same way the `@ <sha>` pin syntax was adopted rather than
 * invented (design note §0, ^pin-syntax-exists). Splitting the raw segment
 * BEFORE `parseSourceSegment` sees it — rather than only stripping a
 * trailing comma from the first word — recovers the path as its own clean
 * token in both shapes above, at the cost of a few additional prose/external
 * fragments from whatever follows the comma; per the design's own invariant,
 * an extra honest gap is preferable to the false resolution the glued-on
 * comma was producing by corrupting a real path's basename.
 * ^decision ^why ^hazard ^comma-is-a-second-separator>}
 */
function splitTopLevelCommaRuns(segment: string): readonly string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < segment.length; i++) {
    const ch = segment[i];
    if (ch === "(") depth++;
    else if (ch === ")") depth = Math.max(0, depth - 1);
    else if (ch === "," && depth === 0 && /\s/.test(segment[i + 1] ?? "")) {
      parts.push(segment.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(segment.slice(start));
  return parts.map((p) => p.trim()).filter((p) => p.length > 0);
}

function extractSourceEntries(raw: string): { readonly line: number | null; readonly entries: readonly SourceEntry[] } {
  // {<`[ \t]*`, never `\s*`: `\s` matches a newline, so `/^sources:\s*(.+)$/m`
  //  against a header whose `sources:` field is EMPTY captures the following
  //  line instead — which `fleet new`'s templates emit deliberately, so the two
  //  verbs on this branch would otherwise disagree about their shared format.
  //  ^decision ^hazard ^empty-has-no-spelling>}
  const match = /^sources:[ \t]*(.+)$/m.exec(raw);
  if (!match) return { line: null, entries: [] };
  const line = countLine(raw, match.index);
  const entries = (match[1] as string).split("|").flatMap(splitTopLevelCommaRuns).map(parseSourceSegment);
  return { line, entries };
}

/** Resolves a `sources:`-entry's path claim to a repo-relative path (or null if it names no single in-repo location — an absolute path elsewhere, kept as-is). */
function resolveEntryPath(root: string, path: string): string {
  const abs = resolvePath(root, path);
  if (isInside(root, abs) || !path.startsWith("/")) {
    return relativeTo(root, abs);
  }
  return path;
}

// ─── the nickname-join ladder (design note §2) ─────────────────────────────

function basenameNoExt(path: string): string {
  const base = basename(path);
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(0, dot) : base;
}

function stemOf(path: string): string {
  return basenameNoExt(path).replace(DATE_PREFIX_RE, "");
}

function matchesPromptHHMM(atom: string, candidatePath: string): boolean {
  const m = PROMPT_HHMM_RE.exec(atom);
  if (!m) return false;
  const hhmm = m[1] as string;
  return new RegExp(`^\\d{4}-\\d{2}-\\d{2}-${hhmm}(?:-|$)`).test(basenameNoExt(candidatePath));
}

function matchesProposalMMDD(atom: string, candidatePath: string): boolean {
  const m = PROPOSAL_MMDD_RE.exec(atom);
  if (!m) return false;
  const mm = m[1] as string;
  const dd = m[2] as string;
  return new RegExp(`\\d{4}-${mm}-${dd}(?:-|$|\\.)`).test(basenameNoExt(candidatePath));
}

interface Candidate {
  readonly entry: SourceEntry;
  readonly resolvedPath: string;
}

type LadderRung = "exact" | "stem" | "slug";

function rungCandidates(rung: LadderRung, atom: string, pool: readonly Candidate[]): readonly Candidate[] {
  if (rung === "exact") return pool.filter((c) => basenameNoExt(c.resolvedPath) === atom);
  if (rung === "stem") {
    return pool.filter(
      (c) => stemOf(c.resolvedPath) === atom || matchesPromptHHMM(atom, c.resolvedPath) || matchesProposalMMDD(atom, c.resolvedPath),
    );
  }
  const atomSlug = slugify(atom);
  // {<Rung 3 is substring containment, so a very short atom matches almost any
  //  basename and resolves confidently to the wrong file. The renown grammar
  //  makes this reachable: it drops a trailing digit from a rag name, so
  //  `^source(t1)` parses as the atom `t`. An atom must therefore be at least
  //  four characters or carry a hyphen before it may use this rung; shorter
  //  bare atoms fall through to `unresolved`, which is the honest gap the
  //  design note prefers. ^decision ^hazard ^why>}
  if (atomSlug.length < 4 && !atomSlug.includes("-")) return [];
  return pool.filter((c) => slugify(basenameNoExt(c.resolvedPath)).includes(atomSlug));
}

function joinNickname(atom: string, pool: readonly Candidate[]): { readonly resolution: Resolution; readonly candidate: Candidate | null } {
  for (const rung of ["exact", "stem", "slug"] as const) {
    const matches = rungCandidates(rung, atom, pool);
    if (matches.length === 0) continue;
    if (matches.length === 1) return { resolution: rung, candidate: matches[0] as Candidate };
    return { resolution: "ambiguous", candidate: null };
  }
  return { resolution: "unresolved", candidate: null };
}

// ─── assembling citations for one document ─────────────────────────────────

function sourceEntryCitations(
  document: string,
  header: { readonly recordKind: string | null; readonly schema: string | null },
  root: string,
  raw: string,
  blobs: ReadonlyMap<string, string>,
): { readonly line: number | null; readonly citations: readonly Citation[]; readonly candidates: readonly Candidate[] } {
  const { line, entries } = extractSourceEntries(raw);
  if (line === null) return { line: null, citations: [], candidates: [] };

  const citations: Citation[] = [];
  const candidates: Candidate[] = [];
  for (const entry of entries) {
    if (entry.isProse) {
      citations.push({ document, schema: header.schema, recordKind: header.recordKind, line, kind: "sources-entry", token: entry.token, note: entry.note, resolvedPath: null, resolution: "prose", blob: null, pinned: entry.pinned, pinnable: false });
      continue;
    }
    if (entry.isPlaceholder) {
      citations.push({ document, schema: header.schema, recordKind: header.recordKind, line, kind: "sources-entry", token: entry.token, note: entry.note, resolvedPath: null, resolution: "placeholder", blob: null, pinned: entry.pinned, pinnable: false });
      continue;
    }
    const resolvedPath = resolveEntryPath(root, entry.path as string);
    const blob = blobs.get(resolvedPath) ?? null;
    candidates.push({ entry, resolvedPath });
    citations.push({
      document,
      schema: header.schema,
      recordKind: header.recordKind,
      line,
      kind: "sources-entry",
      token: entry.token,
      note: entry.note,
      resolvedPath,
      resolution: blob !== null ? "exact" : "external",
      blob,
      pinned: entry.pinned,
      pinnable: blob !== null,
    });
  }
  return { line, citations, candidates };
}

function ragAtoms(occurrence: AstOccurrenceRow, occurrenceById: ReadonlyMap<string, AstOccurrenceRow>): readonly string[] {
  return occurrence.metaRags.map((id) => occurrenceById.get(id)?.name).filter((name): name is string => name !== undefined);
}

function ragCitations(
  document: string,
  header: { readonly recordKind: string | null; readonly schema: string | null },
  occurrences: readonly AstOccurrenceRow[],
  candidates: readonly Candidate[],
  blobs: ReadonlyMap<string, string>,
): readonly Citation[] {
  const occurrenceById = new Map(occurrences.map((o) => [o.id, o]));

  const citations: Citation[] = [];
  for (const occurrence of occurrences) {
    if (!RAG_NAMES.has(occurrence.name)) continue;
    const kind = occurrence.name as CitationKind;
    const line = occurrence.span.startLine;
    const atoms = ragAtoms(occurrence, occurrenceById);
    for (const atom of atoms.length > 0 ? atoms : [""]) {
      if (atom === "") continue; // a rag with no meta-rag atom names nothing citable
      if (isPlaceholderAtom(atom)) {
        citations.push({ document, schema: header.schema, recordKind: header.recordKind, line, kind, token: atom, note: null, resolvedPath: null, resolution: "placeholder", blob: null, pinned: null, pinnable: false });
        continue;
      }
      if (SUBJECT_RAG_NAMES.has(kind)) {
        // {<A subject is not a path: report it as `subject` and never join it
        //  against the document's sources. ^decision ^subject-is-not-a-path>}
        citations.push({ document, schema: header.schema, recordKind: header.recordKind, line, kind, token: atom, note: null, resolvedPath: null, resolution: "subject", blob: null, pinned: null, pinnable: false });
        continue;
      }
      const { resolution, candidate } = joinNickname(atom, candidates);
      if (candidate === null) {
        citations.push({ document, schema: header.schema, recordKind: header.recordKind, line, kind, token: atom, note: null, resolvedPath: null, resolution, blob: null, pinned: null, pinnable: false });
        continue;
      }
      const blob = blobs.get(candidate.resolvedPath) ?? null;
      citations.push({
        document,
        schema: header.schema,
        recordKind: header.recordKind,
        line,
        kind,
        token: atom,
        note: null,
        resolvedPath: candidate.resolvedPath,
        resolution,
        blob,
        pinned: candidate.entry.pinned,
        pinnable: blob !== null,
      });
    }
  }
  return citations;
}

function citeDocument(
  document: string,
  root: string,
  raw: string,
  blobs: ReadonlyMap<string, string>,
): { readonly info: DocumentInfo; readonly citations: readonly Citation[] } {
  const header = extractHeader(raw);
  const { line, citations: entryCitations, candidates } = sourceEntryCitations(document, header, root, raw, blobs);

  let occurrences: readonly AstOccurrenceRow[] = [];
  let parseOk = true;
  if (RAG_MARKER_RE.test(raw)) {
    const outcome = astDocument(raw, document, nativeParser(markdownProfile), EMPTY_ENVIRONMENT);
    parseOk = outcome.ok;
    if (outcome.ok) occurrences = outcome.envelope.occurrences;
  }
  const rags = ragCitations(document, header, occurrences, candidates, blobs);
  const citations = [...entryCitations, ...rags].sort((a, b) => a.line - b.line);
  return {
    info: { path: document, schema: header.schema, recordKind: header.recordKind, hasSourcesHeader: line !== null, parseOk, citationCount: citations.length },
    citations,
  };
}

// ─── counts ─────────────────────────────────────────────────────────────────

function computeCounts(documents: readonly DocumentInfo[], citations: readonly Citation[]): CiteCounts {
  const schemaCounts = new Map<string, number>();
  for (const doc of documents) {
    if (doc.schema === null) continue;
    schemaCounts.set(doc.schema, (schemaCounts.get(doc.schema) ?? 0) + 1);
  }
  const topSchemas = [...schemaCounts.entries()]
    .sort((a, b) => (b[1] - a[1]) || a[0].localeCompare(b[0]))
    .slice(0, 10)
    .map(([schema, count]) => ({ schema, count }));

  const subjects = citations.filter((c) => c.resolution === "subject").length;
  const proseOrPlaceholder = citations.filter((c) => c.resolution === "prose" || c.resolution === "placeholder").length;
  const resolvable = citations.length - subjects - proseOrPlaceholder;
  const resolvedOfResolvable = citations.filter((c) => c.resolvedPath !== null && c.resolution !== "subject").length;

  return {
    documents: documents.length,
    documentsWithSourcesHeader: documents.filter((d) => d.hasSourcesHeader).length,
    citationTokens: citations.length,
    resolvedToRealFile: citations.filter((c) => c.resolvedPath !== null).length,
    pinnable: citations.filter((c) => c.pinnable).length,
    authorPinned: citations.filter((c) => c.pinned !== null).length,
    unresolved: citations.filter((c) => c.resolution === "unresolved").length,
    ambiguous: citations.filter((c) => c.resolution === "ambiguous").length,
    parseErrors: documents.filter((d) => !d.parseOk).length,
    subjects,
    proseOrPlaceholder,
    resolvable,
    resolvedOfResolvable,
    topSchemas,
  };
}

// ─── rendering ──────────────────────────────────────────────────────────────

function renderSummary(index: CiteIndex): string {
  const lines: string[] = [];
  lines.push(`fleet cite: ${index.repo}`);
  lines.push(`head: ${index.head ?? "(none)"}`);
  lines.push("");
  lines.push(`${String(index.counts.documents)} documents scanned, ${String(index.counts.documentsWithSourcesHeader)} with a 'sources:' header.`);
  lines.push(`${String(index.counts.citationTokens)} citation token(s): ${String(index.counts.resolvedToRealFile)} resolve to a real file, ${String(index.counts.pinnable)} version-pinnable, ${String(index.counts.authorPinned)} author-pinned.`);
  lines.push(`${String(index.counts.unresolved)} unresolved, ${String(index.counts.ambiguous)} ambiguous.`);
  lines.push(
    `of those tokens, ${String(index.counts.subjects)} name a subject and ${String(index.counts.proseOrPlaceholder)} are prose or placeholder — neither can resolve to a path.`,
  );
  lines.push(
    `resolution among the ${String(index.counts.resolvable)} token(s) that could resolve: ${String(index.counts.resolvedOfResolvable)} (${index.counts.resolvable === 0 ? "n/a" : `${String(Math.round((index.counts.resolvedOfResolvable / index.counts.resolvable) * 100))}%`}).`,
  );
  if (index.counts.parseErrors > 0) lines.push(`${String(index.counts.parseErrors)} document(s) did not parse (rag citations skipped for those).`);
  lines.push("");
  lines.push("top schemas:");
  for (const { schema, count } of index.counts.topSchemas) lines.push(`  ${schema}: ${String(count)}`);
  if (index.citations.length > 0) {
    lines.push("");
    lines.push("| document:line | kind | token | resolution | resolved path |");
    lines.push("| --- | --- | --- | --- | --- |");
    for (const c of index.citations) {
      lines.push(`| ${c.document}:${String(c.line)} | ${c.kind} | ${c.token} | ${c.resolution} | ${c.resolvedPath ?? "—"} |`);
    }
  }
  return `${lines.join("\n")}\n`;
}

// ─── CLI ────────────────────────────────────────────────────────────────────

export async function run(argv: readonly string[]): Promise<number> {
  let values: { repo?: string; json?: boolean; out?: string; "unresolved-only"?: boolean; help?: boolean };
  let positionals: string[];
  try {
    const parsed = parseArgs({
      args: argv as string[],
      options: {
        repo: { type: "string" },
        json: { type: "boolean", default: false },
        out: { type: "string" },
        "unresolved-only": { type: "boolean", default: false },
        help: { type: "boolean", default: false },
      },
      allowPositionals: true,
    });
    values = parsed.values;
    positionals = parsed.positionals;
  } catch (error) {
    process.stderr.write(`fleet cite: ${error instanceof Error ? error.message : "could not parse arguments"}\n`);
    return 2;
  }

  if (values.help) {
    process.stdout.write(USAGE);
    return 0;
  }

  const root = values.repo !== undefined ? resolvePath(values.repo) : REPO_ROOT;

  let files: readonly string[];
  if (positionals.length > 0) {
    files = positionals.map((f) => resolvePath(f));
    for (const file of files) {
      try {
        readFileSync(file);
      } catch (error) {
        process.stderr.write(`fleet cite: ${error instanceof Error ? error.message : `cannot read '${file}'`}\n`);
        return 2;
      }
    }
  } else {
    const found: string[] = [];
    walkRnFiles(root, found);
    files = found;
  }

  const { head, blobs } = readHeadBlobMap(root);

  const documents: DocumentInfo[] = [];
  const citations: Citation[] = [];
  for (const file of files) {
    const documentPath = relativeTo(root, file);
    const raw = readFileSync(file, "utf8");
    const { info, citations: docCitations } = citeDocument(documentPath, root, raw, blobs);
    documents.push(info);
    citations.push(...docCitations);
  }
  documents.sort((a, b) => a.path.localeCompare(b.path));
  citations.sort((a, b) => a.document.localeCompare(b.document) || a.line - b.line);

  const emittedCitations = values["unresolved-only"] ? citations.filter((c) => c.resolution === "unresolved") : citations;

  const index: CiteIndex = {
    generatedAt: new Date().toISOString(),
    repo: root,
    head,
    documents,
    citations: emittedCitations,
    counts: computeCounts(documents, citations),
  };

  if (values.out !== undefined) {
    writeFileSync(resolvePath(values.out), stableJson(index), "utf8");
  }
  if (values.json) {
    process.stdout.write(stableJson(index));
  } else {
    process.stdout.write(renderSummary(index));
  }
  return 0;
}

if (import.meta.main) process.exit(await run(process.argv.slice(2)));
