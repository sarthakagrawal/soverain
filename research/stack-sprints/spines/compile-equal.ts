import { existsSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { isAbsolute, join, resolve } from "node:path";

import { runSpine, sha256, type SpineArgs, type SpineReport } from "../harness/evidence.ts";
import { compileEqual } from "../../../scripts/compile-equal.ts";

/**
 * compile-equal — the probe for a class of document this repository has started producing and
 * had no instrument for: an annotation of somebody else's file. Layer zero of the d2f plan
 * wraps Sarthak's own d2f.rn in sequences and hangs a handle on each; the property that makes
 * it citable is that compiling it returns his bytes unchanged, and the plan's own second
 * attempt lost a trailing space to a handle placed at the tail of a sequence.
 *
 * {<The instrument is scripts/compile-equal.ts, called in process. For every declared pair the
 * spine compiles both sides, drops each side's own grammar-directive line, and compares the
 * bytes. The metric is the number of pairs NOT demonstrably equal, which counts three
 * different failures together — a real mismatch, a file the checker refused, and a source this
 * machine cannot read — because all three mean the same thing to a reader: the claim that the
 * annotation carries his bytes is not standing today. The three are told apart by evidence
 * tags, never by the number. ^contract ^what-counts ^three-ways-to-fail>}
 *
 * {<The pair list is declared here and overridden with `--pairs <json>` for tests, the shape
 * notation-errors uses for `--files`. A source path may be absolute and outside this
 * repository — his writing repository is, and is read-only — so on any other machine the
 * reading is one unreadable pair with the `source-unreadable` tag, and the tissue says plainly
 * that this is a blind instrument and not a drifted annotation. ^contract ^pairs ^outside-the-repository>}
 *
 * {<The summary carries counts and the sorted names of the pairs that are not equal, and never
 * a digest, a timing or a path that varies by machine: two runs over one state must print the
 * same bytes or every run mints a fresh judge key. The exact digests go to the reading, and
 * the inputs digest covers the comparison core's own bytes as well as the pairs — sprint-core
 * pins the spine file and nothing it imports, so a changed core would otherwise be invisible
 * to the ratchet's count of distinct states. ^contract ^canonical ^pin-the-core>}
 */

export interface Pair {
  readonly annotated: string;
  readonly source: string;
}

/** The pairs this repository maintains today. Repository-relative unless absolute. */
export const PAIRS: readonly Pair[] = Object.freeze([
  Object.freeze({ annotated: "plans/d2f/layer0-his-words.rn", source: "/Users/atlantic-01/svrn-sarthak/d2f.rn" }),
]);

export type Verdict = "equal" | "mismatch" | "diagnostics" | "unreadable";

export interface PairResult {
  /** The declared path, never the resolved one, so the summary is machine-independent. */
  readonly annotated: string;
  readonly source: string;
  readonly verdict: Verdict;
  /** Digests when there are digests; a stable phrase when there are not. */
  readonly detail: string;
}

export const CORE = "scripts/compile-equal.ts";

/** The sha256 of the comparison core's bytes, or `none` when it cannot be read. */
export function coreDigest(repoRoot = resolve(import.meta.dir, "..", "..", "..")): string {
  const path = join(repoRoot, CORE);
  if (!existsSync(path)) return "none";
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

export function loadPairs(path: string): Pair[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    throw new Error(`--pairs ${path} is not readable JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!Array.isArray(parsed)) throw new Error(`--pairs ${path} must hold a JSON array of {annotated, source}`);
  return parsed.map((entry, index) => {
    const row = entry as Partial<Pair>;
    if (typeof row?.annotated !== "string" || typeof row?.source !== "string") {
      throw new Error(`--pairs ${path}: entry ${index} needs a string 'annotated' and a string 'source'`);
    }
    return { annotated: row.annotated, source: row.source };
  });
}

/** {<Remove resolved paths before bounding stable diagnostic evidence. ^invariant ^diagnostic-code>} */
function diagnosticDetail(path: string, line: string | undefined): string {
  if (line === undefined) return "diagnostics";
  const prefix = `${path}:`;
  return (line.startsWith(prefix) ? line.slice(prefix.length).trimStart() : line).slice(0, 200);
}

export function judgePair(pair: Pair, root: string): PairResult {
  const annotated = isAbsolute(pair.annotated) ? pair.annotated : join(root, pair.annotated);
  const source = isAbsolute(pair.source) ? pair.source : join(root, pair.source);
  const outcome = compileEqual(annotated, source);
  const declared = { annotated: pair.annotated, source: pair.source };
  switch (outcome.kind) {
    case "equal":
      return { ...declared, verdict: "equal", detail: outcome.annotated.digest };
    case "differ":
      return { ...declared, verdict: "mismatch", detail: `${outcome.annotated.digest} ${outcome.source.digest}` };
    case "diagnostics":
      return { ...declared, verdict: "diagnostics", detail: diagnosticDetail(outcome.path, outcome.lines[0]) };
    case "unreadable":
      return { ...declared, verdict: "unreadable", detail: "a path could not be read on this machine" };
  }
}

/** The pure report builder: no IO, so a test can hand it synthetic results. */
export function report(results: readonly PairResult[], core: string): SpineReport {
  const count = (verdict: Verdict): number => results.filter((r) => r.verdict === verdict).length;
  const notEqual = results.filter((r) => r.verdict !== "equal");

  const evidence = ["measured"];
  if (count("mismatch") > 0) evidence.push("mismatch-present");
  if (count("diagnostics") > 0) evidence.push("diagnostics-present");
  if (count("unreadable") > 0) evidence.push("source-unreadable");

  const fields: Record<string, string | number> = {
    pairs: results.length,
    equal: count("equal"),
    mismatched: count("mismatch"),
    failing: count("diagnostics"),
    unreadable: count("unreadable"),
    "core-digest": core,
  };
  results.slice(0, 10).forEach((r, index) => {
    fields[`pair-${index + 1}`] = `${r.annotated} against ${r.source}: ${r.verdict} ${r.detail}`;
  });

  return {
    sprint: "compile-equal",
    metric: "annotated-files-not-compile-equal",
    value: notEqual.length,
    unit: "count",
    direction: "lower",
    fields,
    summary: {
      pairs: results.length,
      equal: count("equal"),
      mismatched: count("mismatch"),
      failing: count("diagnostics"),
      unreadable: count("unreadable"),
      "not-equal": notEqual.map((r) => r.annotated).sort().join(" ") || "none",
    },
    evidence,
    inputsDigest: sha256([core, ...results.flatMap((r) => [r.annotated, r.source, r.verdict, r.detail])]),
    precision: 0,
  };
}

export function measure(args: SpineArgs): SpineReport {
  if (!existsSync(args.root)) throw new Error(`root ${args.root} does not exist`);
  const pairsArg = args.rest["pairs"];
  const pairs =
    pairsArg === undefined ? PAIRS : loadPairs(isAbsolute(pairsArg) ? pairsArg : resolve(args.root, pairsArg));
  if (pairs.length === 0) throw new Error("no pairs declared; the spine has nothing to compare");
  return report(
    pairs.map((pair) => judgePair(pair, args.root)),
    coreDigest(),
  );
}

if (import.meta.main) {
  process.exit(await runSpine(process.argv.slice(2), "research/stack-sprints/readings/compile-equal.rn", measure));
}
