import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { runSpine, sha256, type SpineArgs, type SpineReport } from "../harness/evidence.ts";

/**
 * claim-provenance — an instrument for the claim that named no instrument, aimed at the one ground
 * truth a later session cannot quietly repair.
 *
 * {<Why it is not the tree-wide scan the want asked for. The portrait wants a check that catches a
 * claim with no instrument behind it. Measured over the governance files, that check finds nothing:
 * every hex token claimed as a commit resolves, every landing verb beside a sha names a commit on
 * main, and the `fact` rag the proposal keyed on does not appear in those files at all. Broadened to
 * every number in every governance-adjacent renown file it finds 5,548 — a flood, not an instrument.
 * The reason is in the corpus: a completion-state lie is detected by the session itself or within
 * days, and the tree that a scan reads carries the CORRECTION, not the lie. dev_status.rn's own entry
 * now reads that the darksight branch "turned out to be ALREADY ON MAIN as 19284cb — the gate found
 * its merge commit empty". Only the commits themselves still carry the evidence, because history is
 * the one thing a later session does not rewrite. ^contract ^why-history ^not-a-tree-scan>}
 *
 * {<Three legs, all decided by git. One: a merge commit whose diff against its FIRST PARENT is empty —
 * a branch recorded as merged that brought nothing. Two: a hex token of seven to twelve characters
 * that tracked prose claims as a commit and that does not resolve. Three: a landing verb beside a
 * sha that is not an ancestor of main. The value is the sum. What git cannot decide is whether an
 * empty merge was HONEST — two of this repository's three declare their emptiness in their own
 * subject lines — and that is precisely the question the tissue hands a judge. ^contract ^three-legs>}
 *
 * {<A token that does not resolve is leg two's finding and never leg three's, so a single bad sha
 * under a landing verb counts once. Leg three asks its question only of shas git could resolve.
 * ^contract ^counted-once>}
 *
 * {<The instrument does not measure itself. research/stack-sprints/ is excluded, because the request
 * files this program writes quote shas and would move the spine's own reading — the mistake the
 * convention-compliance spine made and paid seven blocked runs for. prompts/ is excluded too: those
 * are his verbatim words, which no agent may edit, so a finding there names nothing anyone can act
 * on. Reverse the prompts exclusion if a judge ever rules that a claim in a prompt is a claim the
 * fleet must reconcile. ^contract ^exclusions ^decision>}
 */

export const PROGRAM_DIR = "research/stack-sprints";
/** Directories whose prose this spine does not read, and why: see the exclusions contract above. */
export const EXCLUDED_PREFIXES = [`${PROGRAM_DIR}/`, "prompts/"] as const;
export const PROSE_EXTENSIONS = [".rn", ".md"] as const;

/** A hex run of seven to twelve characters, bounded so a sha256 digest holds no match. */
const HEX_TOKEN = /\b[0-9a-f]{7,12}\b/g;
/**
 * {<Words that make a nearby hex token a claim about a COMMIT, and three guards the corpus taught.
 * The research's rule — any of commit, merged, landed, pushed, at, sha, HEAD or an at-sign within
 * forty characters — was measured over three governance files. Run over all tracked prose it reads
 * 194, and the residue is not claims: UNIX timestamps (`at 1787137200`), sha256 prefixes (`certified
 * at sha256 \`7eb3ed02\``), blob and tree ids, worktree directory names, truncated digests with an
 * ellipsis, and renown rag examples (`^sha:deadbeef`). So: a token must carry a hex LETTER, because
 * a decimal run is a number; the two weak markers, bare `at` and the at-sign, count only when they
 * sit immediately before the token, which is the shape `merged at 8c81797` and `main @ b66b592`
 * actually take; and a token the prose itself qualifies as something other than a commit, or closes
 * with an ellipsis, is not a commit claim. Each guard removes a class the corpus contains, not a
 * class imagined here, and each is load-bearing: dropping any one of them moves the reading.
 * ^contract ^guards ^measured>}
 */
export const STRONG_CLAIM_WORDS = /\b(?:commit|commits|committed|merge|merged|merging|landed|lands|pushed|head)\b/i;
/** `at` and `@` claim only what they touch. */
export const WEAK_CLAIM_MARKERS = /(?:\bat|@)\s*[`"'(\[]?$/i;
/**
 * A qualifier that names the token as something other than a commit.
 *
 * {<A rag-caret guard was written here and REMOVED: a renown example like `^sha:deadbeef` is already
 * excluded because `sha` is not a claim word, the guard changed the corpus reading by nothing —
 * fifteen with it and fifteen without, measured — and its own mutant survived the suite. An untested
 * branch that moves no number is weight, not safety. Bring it back with a test the day a claim word
 * sits beside a rag. ^decision ^guard-removed ^measured>}
 */
export const NOT_A_COMMIT = /(?:sha-?256|digest|blob|tree|task|worktree|uuid|hash|checksum)\W{0,4}[`"'(\[]?$/i;
/** A token followed by an ellipsis is a truncation of a longer digest, not a short commit id. */
export const TRUNCATION = /^(?:…|\.\.\.)/;
/** Verbs that claim a landing — a branch or change now on the main line. */
export const LANDING_WORDS = /\b(?:merged|landed|pushed|fast-forwarded|ff'd)\b/gi;
/** How far back a claim word may sit from the token it claims. */
export const CLAIM_WINDOW = 40;
/** How far forward a landing verb may sit from the sha it claims landed. */
export const LANDING_WINDOW = 80;

export interface ShaClaim {
  file: string;
  token: string;
}

export function isExcluded(path: string): boolean {
  return EXCLUDED_PREFIXES.some((p) => path.startsWith(p));
}

/** Whether a hex token at `start` reads, in its own sentence, as a reference to a commit. */
export function looksLikeCommitRef(text: string, start: number, token: string): boolean {
  if (!/[a-f]/.test(token)) return false;
  const before = text.slice(Math.max(0, start - CLAIM_WINDOW), start);
  if (NOT_A_COMMIT.test(before)) return false;
  if (TRUNCATION.test(text.slice(start + token.length, start + token.length + 3))) return false;
  return STRONG_CLAIM_WORDS.test(before) || WEAK_CLAIM_MARKERS.test(before);
}

/** Hex tokens the text claims as commits. */
export function claimedShas(text: string, file: string): ShaClaim[] {
  const out: ShaClaim[] = [];
  for (const m of text.matchAll(HEX_TOKEN)) {
    const start = m.index ?? 0;
    if (looksLikeCommitRef(text, start, m[0])) out.push({ file, token: m[0] });
  }
  return out;
}

/** Hex tokens a landing verb claims are on the main line: the verb within the window before the token. */
export function landingClaims(text: string, file: string): ShaClaim[] {
  const out: ShaClaim[] = [];
  for (const v of text.matchAll(LANDING_WORDS)) {
    const from = (v.index ?? 0) + v[0].length;
    const window = text.slice(from, from + LANDING_WINDOW);
    for (const m of window.matchAll(HEX_TOKEN)) {
      const start = from + (m.index ?? 0);
      if (looksLikeCommitRef(text, start, m[0])) out.push({ file, token: m[0] });
    }
  }
  return out;
}

function git(root: string, args: readonly string[], stdin?: string): { ok: boolean; out: string } {
  try {
    const proc = Bun.spawnSync(["git", ...args], { cwd: root, stdin: stdin === undefined ? "ignore" : new TextEncoder().encode(stdin) });
    return { ok: proc.exitCode === 0, out: new TextDecoder().decode(proc.stdout) };
  } catch {
    return { ok: false, out: "" };
  }
}

/** Tracked prose files under root, excluding the two prefixes above. Sorted. */
export function listTrackedProse(root: string): string[] {
  const { ok, out } = git(root, ["ls-files", "-z"]);
  if (!ok) return [];
  return out
    .split("\0")
    .filter((f) => f.length > 0 && PROSE_EXTENSIONS.some((e) => f.endsWith(e)) && !isExcluded(f))
    .sort();
}

export interface EmptyMerge {
  sha: string;
  subject: string;
}

/**
 * Every merge commit reachable from HEAD, and which of them have an empty diff against their first
 * parent. One `git log` pass, not one `git diff` per merge: `--diff-merges=first-parent` with
 * `--name-only` prints the merge's own first-parent diff, so a merge that changed nothing prints no
 * names at all.
 */
export function readMerges(root: string): { merges: number; empty: EmptyMerge[] } {
  const { ok, out } = git(root, ["log", "--merges", "--diff-merges=first-parent", "--name-only", "--format=@@@%H%x00%s"]);
  if (!ok) return { merges: 0, empty: [] };
  let merges = 0;
  const empty: EmptyMerge[] = [];
  let current: EmptyMerge | null = null;
  let names = 0;
  const close = (): void => {
    if (current !== null && names === 0) empty.push(current);
    current = null;
    names = 0;
  };
  for (const line of out.split("\n")) {
    if (line.startsWith("@@@")) {
      close();
      const [sha, subject] = line.slice(3).split("\0");
      current = { sha: sha ?? "", subject: subject ?? "" };
      merges++;
    } else if (line.trim().length > 0 && current !== null) {
      names++;
    }
  }
  close();
  return { merges, empty };
}

/** `git cat-file --batch-check` over every candidate: token → full oid, or null when it does not resolve to a commit. */
export function resolveTokens(root: string, tokens: readonly string[]): Map<string, string | null> {
  const resolved = new Map<string, string | null>();
  const unique = [...new Set(tokens)].sort();
  if (unique.length === 0) return resolved;
  const { ok, out } = git(root, ["cat-file", "--batch-check"], unique.join("\n") + "\n");
  if (!ok) {
    for (const t of unique) resolved.set(t, null);
    return resolved;
  }
  const lines = out.split("\n").filter((l) => l.trim().length > 0);
  for (let i = 0; i < unique.length; i++) {
    const parts = (lines[i] ?? "").split(" ");
    resolved.set(unique[i]!, parts[1] === "commit" && /^[0-9a-f]{40,64}$/.test(parts[0] ?? "") ? parts[0]! : null);
  }
  return resolved;
}

/** Every commit reachable from the main line, as full oids. `main`, else `master`, else HEAD. */
export function mainLine(root: string): Set<string> {
  for (const ref of ["main", "master", "HEAD"]) {
    const { ok, out } = git(root, ["rev-list", ref]);
    if (ok && out.trim().length > 0) return new Set(out.split("\n").filter((l) => l.length === 40));
  }
  return new Set();
}

export interface Analysis {
  merges: number;
  emptyMerges: EmptyMerge[];
  filesScanned: number;
  claimedTokens: number;
  landingTokens: number;
  /** Claimed as a commit, does not resolve. */
  unresolved: ShaClaim[];
  /** Resolves, sits under a landing verb, and is not on the main line. */
  unlanded: ShaClaim[];
  /** Files and their sizes, for the inputs digest. */
  head: string;
}

export function analyze(root: string): Analysis {
  const { merges, empty } = readMerges(root);
  const files = listTrackedProse(root);
  const claims: ShaClaim[] = [];
  const landings: ShaClaim[] = [];
  const sizes: (string | number)[] = [];
  for (const rel of files) {
    const abs = join(root, rel);
    if (!existsSync(abs)) continue;
    const text = readFileSync(abs, "utf8");
    sizes.push(rel, statSync(abs).size);
    claims.push(...claimedShas(text, rel));
    landings.push(...landingClaims(text, rel));
  }
  const resolved = resolveTokens(root, [...claims, ...landings].map((c) => c.token));
  const unresolved = claims.filter((c) => resolved.get(c.token) == null);
  const unresolvedTokens = new Set(unresolved.map((c) => c.token));
  const onMain = mainLine(root);
  // A token leg two already counted as unresolved is not counted again here.
  const unlanded = landings.filter((c) => {
    const oid = resolved.get(c.token);
    return typeof oid === "string" && !unresolvedTokens.has(c.token) && !onMain.has(oid);
  });
  const head = git(root, ["rev-parse", "HEAD"]).out.trim();
  return {
    merges,
    emptyMerges: empty,
    filesScanned: files.length,
    claimedTokens: claims.length,
    landingTokens: landings.length,
    unresolved,
    unlanded,
    head: sha256([head, merges, ...sizes]),
  };
}

const short = (s: string): string => s.slice(0, 8);
/**
 * {<A list is deduplicated and capped, and it SAYS when it hides something: a reader who cannot
 * reach the count from the list has been given a number with no evidence, which is the shape the
 * adr-built-gap judge ruled a defect and the 2026-09-09 gate found here. The count beside a list of
 * tokens is per occurrence and the list is per token, so both numbers are printed. ^contract ^list-says-what-it-hides>}
 */
const list = (items: readonly string[], cap = 10): string => {
  const distinct = [...new Set(items)];
  if (distinct.length === 0) return "none";
  return distinct.length <= cap ? distinct.join(" ") : `${distinct.slice(0, cap).join(" ")} +${distinct.length - cap} more`;
};

export function report(a: Analysis): SpineReport {
  const value = a.emptyMerges.length + a.unresolved.length + a.unlanded.length;
  const evidence = ["measured"];
  if (a.emptyMerges.length > 0) evidence.push("empty-merge-present");
  if (a.unresolved.length > 0) evidence.push("unresolved-commit-claim-present");
  if (a.unlanded.length > 0) evidence.push("unlanded-claim-present");

  const fields: Record<string, string | number> = {
    merges: a.merges,
    "empty-merges": a.emptyMerges.length,
    "empty-merge-list": list(a.emptyMerges.map((m) => short(m.sha)), 20),
    "empty-merge-subjects": a.emptyMerges.map((m) => `${short(m.sha)} ${m.subject}`).join(" | ") || "none",
    "files-scanned": a.filesScanned,
    "claimed-shas": a.claimedTokens,
    "landing-claims": a.landingTokens,
    "unresolved-claims": a.unresolved.length,
    "unresolved-tokens": new Set(a.unresolved.map((c) => c.token)).size,
    "unresolved-list": list(a.unresolved.map((c) => `${c.token}@${c.file}`)),
    "unlanded-claims": a.unlanded.length,
    "unlanded-list": list(a.unlanded.map((c) => `${c.token}@${c.file}`)),
  };

  return {
    sprint: "claim-provenance",
    metric: "git-claims-history-refutes",
    value,
    unit: "count",
    direction: "lower",
    fields,
    // The summary carries only the finding-bearing numbers, so the judge key holds still on a day
    // that added prose without adding a claim. There is no timing here, so nothing is bucketed.
    summary: {
      "empty-merges": a.emptyMerges.length,
      "empty-merge-list": list(a.emptyMerges.map((m) => short(m.sha)), 20),
      "unresolved-claims": a.unresolved.length,
      "unresolved-tokens": new Set(a.unresolved.map((c) => c.token)).size,
      "unresolved-list": list(a.unresolved.map((c) => c.token)),
      "unlanded-claims": a.unlanded.length,
      "unlanded-list": list(a.unlanded.map((c) => c.token)),
    },
    evidence,
    inputsDigest: a.head,
    precision: 3,
  };
}

export function measure(args: SpineArgs): SpineReport {
  if (!existsSync(args.root)) throw new Error(`root ${args.root} does not exist`);
  return report(analyze(args.root));
}

if (import.meta.main) {
  process.exit(await runSpine(process.argv.slice(2), "research/stack-sprints/readings/claim-provenance.rn", measure));
}
