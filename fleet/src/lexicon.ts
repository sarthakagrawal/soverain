/**
 * `fleet lexicon` — his coinages as a seed registry (PLAN_portrait-one-shot_
 * 20260902.rn, Track A, portrait §4 "His lexicon as the seed registry").
 * `fleet lexicon [--out-dir portraits/lexicon] [--json]` scans every file he
 * is understood to have authored, collects the rag tokens (`^name`,
 * `^name(meta)`, `^name[x]`) and reckon-style `#project`/`@context` tokens
 * they contain, and writes three deterministic files: a `renown/registry@1`
 * JSON, a flat rag list for a phone's autocomplete, and an explanatory `.rn`.
 *
 * {<This file is plain regex over raw text, never `astDocument`. Two reasons.
 * First, `prompts/*.md` files are undecorated prose with no `{<...>}`
 * sequence delimiters at all — confirmed empirically during development
 * (`renown ast` on a real prompt reports one empty document sequence, zero
 * occurrences) — so a structural parse would silently find NOTHING in the
 * one bucket the brief names first, even where a caret-token genuinely
 * appears in his dictated text. Second, "the rag tokens... in the `answer:`
 * lines of design-questions/*.rn" needs tokens found on ONE FIELD's text
 * specifically, not the record's sequence as a whole (a design-question
 * record is one `{<...>}` sequence per FORMAT.rn, with `answer:` just a
 * `key: value` line inside its prose) — `cascade.ts` reads the same records
 * the same way, by field line, for the same reason. A uniform lexeme regex
 * applied to whatever text span is in scope (a whole file, or one isolated
 * field's value) serves both cases without two different code paths.
 * ^decision ^why>}
 *
 * {<The lexeme regex recognizes exactly the three shapes the brief names —
 * `^name`, `^name(meta)`, `^name[x]` — and deliberately NOT `{set}`, which
 * the brief's own enumeration omits; a rag written with brace-set syntax
 * (none exist in this corpus today) is simply not recognized as a coinage
 * here, matching the brief's own list rather than the fuller grammar
 * `renown-core` supports. `^name5` (a digit fused onto the base name, no
 * hyphen) is not a distinct FORM to detect — the name-character class already
 * admits it, which is exactly the point (renown 1.1 forbids it going
 * forward; this scan reads what was actually written, including
 * pre-1.1-style names like `tasks/*.rn`'s `^completion0`/`^due20697`).
 * ^decision ^why>}
 *
 * {<Parens are META-RAG nesting (`^quote(sarthak)`, `^primitive(renown)`), not
 * a value modifier — confirmed against `parse.ts`'s own meta-tree branch —
 * so only a BRACKET suffix is examined for "scalar or interval" (the
 * dimensions-entry test); a bracket's content classifies as scalar (a signed
 * decimal), interval (contains `..`), or neither (left unclassified: the rag
 * still gets a `tags` entry, just no `dimensions` entry, per the brief's own
 * "for every rag that appears with a scalar or interval modifier" — bare and
 * meta-only rags never do). ^decision ^why>}
 *
 * {<A dimension's inferred `scale` is `probability` when EVERY observed
 * scalar value for that rag lies in [0,1] (`^confidence[0.85]`,
 * `^salience[0.45]` throughout this corpus), else `ratio` — a cheap,
 * evidence-based, no-guessing default rather than asserting a domain this
 * scan has no authority to declare; no `domain`/`encoding`/`integersOnly` is
 * ever written, so an out-of-range value from a FUTURE file never becomes an
 * RX006 violation against a boundary this file invented. ^decision ^why>}
 *
 * {<`sarthak.registry.json`'s `tags`/`dimensions` sections include only
 * rag names that pass `isRagNameForVersion(name, "renown/1.1")` — a registry
 * consumer (`parseRegistryFile`) rejects a non-1.1 name outright (RX008), so
 * a pre-1.1 name like `completion0` would make the WHOLE registry file
 * unloadable if included. `sarthak.rags.txt` has no such consumer and keeps
 * every discovered token verbatim, non-compliant ones included — a phone's
 * autocomplete benefits from knowing what he actually typed more than it
 * needs 1.1 conformance. ^decision ^hazard>}
 *
 * {<"Any file whose git author is `0f`" is read from `git log --all
 * --name-only`, restricted to paths that (a) still exist at HEAD, (b) end in
 * `.rn` or `.md` — every OTHER named bucket in the brief is prose, and a
 * blind sweep of every script/config/binary `0f` ever committed pulls in
 * nothing resembling coinage — and (c) are not under a fixtures/conformance
 * directory or shaped like a content-addressed generated filename
 * (`--[0-9a-f]{6,}\.` — `fleet/nativeization/*.rnd.parts/*.rn`'s hash-suffixed
 * shard files being the concrete case this excludes). This is the one bucket
 * where "authored by him" and "git-committed by him" diverge most, and the
 * residual imprecision (a normative spec he ratified but did not personally
 * draft every sentence of, say) is real; `README.rn` says so, because a
 * "first-seen source" that cannot be trusted at face value must say it
 * cannot. ^decision ^hazard>}
 *
 * {<Reckon-style `#project`/`@context` tokens are read ONLY from
 * `prompts/*.md` (the brief's own placement, "from the prompts"), with a
 * word-boundary guard (`(?<![a-zA-Z0-9_])`) and a lowercase-start requirement
 * on the captured name. Both guards are load-bearing, not decorative: this
 * corpus's one naive `@[A-Za-z]` match is `atlantic-01@Mac`, a pasted shell
 * prompt line (`prompts/2026-08-29-0620-...md`), which the boundary guard
 * excludes (preceded by a digit) and the case guard excludes a second way
 * (capital M) — so the second section is legitimately empty today, not a
 * bug in the scan. ^decision ^hazard>}
 *
 * {<`--repo <path>` mirrors `attest.ts`'s own addition for the identical
 * reason: this verb shells out to `git log`, and `run(argv)` has no other
 * channel for a hermetic test to supply a scratch repository. ^decision
 * ^why>}
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve as resolvePath } from "node:path";
import { parseArgs } from "node:util";

import { isRagNameForVersion } from "../../packages/renown-core/src/index.ts";
import { REPO_ROOT } from "./util.ts";

const USAGE = `fleet lexicon [--out-dir portraits/lexicon] [--json]

Exports his coinages (rag tokens, and reckon #project/@context tokens from
prompts/) as a seed registry, a flat autocomplete list, and an explanation.

  --out-dir  where to write the three files (default: portraits/lexicon)
  --repo     the repository root to scan (default: the repository the verb runs in)
  --json     emit {ok, outDir, files, ragCount, reckonTokenCount} instead of prose
  --help     print this message
`;

// ─── the lexeme scan ────────────────────────────────────────────────────────────

const RAG_TOKEN = /\^([a-zA-Z][a-zA-Z0-9-]*)(?:\(([^()]*)\)|\[([^[\]]*)\])?/g;
const SCALAR_PATTERN = /^-?\d+(?:\.\d+)?$/;

type BracketKind = "scalar" | "interval" | "other";

function classifyBracket(content: string): BracketKind {
  const trimmed = content.trim();
  if (SCALAR_PATTERN.test(trimmed)) return "scalar";
  if (trimmed.includes("..")) return "interval";
  return "other";
}

interface RagEntry {
  readonly name: string;
  count: number;
  firstSeenSource: string;
  readonly bracketKinds: Set<"scalar" | "interval">;
  readonly scalarValues: number[];
}

function recordRag(registry: Map<string, RagEntry>, name: string, sourceLabel: string): RagEntry {
  let entry = registry.get(name);
  if (entry === undefined) {
    entry = { name, count: 0, firstSeenSource: sourceLabel, bracketKinds: new Set(), scalarValues: [] };
    registry.set(name, entry);
  }
  entry.count++;
  return entry;
}

function scanText(text: string, sourceLabel: string, registry: Map<string, RagEntry>): void {
  for (const match of text.matchAll(RAG_TOKEN)) {
    const name = match[1];
    if (name === undefined) continue;
    const entry = recordRag(registry, name, sourceLabel);
    const bracket = match[3];
    if (bracket === undefined) continue;
    const kind = classifyBracket(bracket);
    if (kind === "scalar") {
      entry.bracketKinds.add("scalar");
      entry.scalarValues.push(Number(bracket.trim()));
    } else if (kind === "interval") {
      entry.bracketKinds.add("interval");
    }
  }
}

// ─── reckon-style #project / @context tokens (prompts/ only) ──────────────────

const RECKON_PROJECT = /(?<![a-zA-Z0-9_#])#([a-z][a-z0-9-]*)/g;
const RECKON_CONTEXT = /(?<![a-zA-Z0-9_@])@([a-z][a-z0-9-]*)/g;

function scanReckonTokens(text: string, sourceLabel: string, registry: Map<string, RagEntry>): void {
  for (const match of text.matchAll(RECKON_PROJECT)) {
    const name = match[1];
    if (name !== undefined) recordRag(registry, `#${name}`, sourceLabel);
  }
  for (const match of text.matchAll(RECKON_CONTEXT)) {
    const name = match[1];
    if (name !== undefined) recordRag(registry, `@${name}`, sourceLabel);
  }
}

// ─── gathering the authored sources, in the brief's own listed order ──────────

function listExt(dir: string, ext: string): readonly string[] {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith(ext))
      .map((entry) => entry.name)
      .sort((a, b) => a.localeCompare(b));
  } catch {
    return [];
  }
}

function readIfExists(path: string): string | null {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}

function extractAnswerLine(text: string): string | null {
  const match = /^answer:[ \t]*(.*)$/m.exec(text);
  if (match === undefined || match === null) return null;
  const value = match[1]?.trim() ?? "";
  return value.length === 0 ? null : value;
}

const HASH_SUFFIXED = /--[0-9a-f]{6,}\.[^/]+$/;
/**
 * {<`design_questions/` (the underscore tree, distinct from the hyphenated
 * `design-questions/` ADR queue handled above) joins the exclusion list on
 * the same evidence as `specs/`: its own `contributions-and-conjectures.rn`
 * states plainly, in its own header sequence, "requested by Sarthak on
 * 2026-08-20 and authored by Fable against that snapshot" — an explicit,
 * in-file admission that this tree is analyst output he commissioned, not
 * his own prose, confirmed while auditing exactly this kind of noise
 * (`^against1`/`^against2`/`^against3` are that file's own section labels).
 * ^decision ^why>}
 *
 * {<`specs/` joins the exclusion list alongside fixtures/conformance:
 * `specs/normative/renown-spec-1.0.md`/`renown-types-1.0.md` use `wink`,
 * `wink2`, `wink5`, `happy4`, `platonic9`, bare `^a`/`^b`/`^c` as GRAMMAR
 * EXAMPLE placeholder names (confirmed by reading them during development —
 * "I went {<to the store ^wink5 today>}"), not vocabulary he uses to state
 * real facts or judgments; a normative spec is reference material by its own
 * name, the closest thing in this sweep to the code files ADR-0030 already
 * governs on different terms, and it is a protected path (§1) for the same
 * reason. Explicitly NAMED buckets (`readme-renown-deprecated-aspirational.rn`
 * etc.) are scanned regardless of what they contain — this exclusion applies
 * only to the unbounded "any file `0f` ever authored" catch-all. ^decision
 * ^why>}
 */
const NOISE_DIR = /(^|\/)(conformance|fixtures?|specs|design_questions|\.codex|\.claude|\.git|node_modules|dist)(\/|$)/;

/** `git log --all --name-only`, restricted to `.rn`/`.md` paths ever authored by "0f". */
function gitAuthoredFiles(root: string, author: string): readonly string[] {
  const HEADER = 0x01;
  let stdout: Buffer;
  try {
    const result = execFileSync("git", ["-C", root, "log", "--all", "--format=\x01%an", "--name-only"], { maxBuffer: 256 * 1024 * 1024 });
    stdout = result as Buffer;
  } catch {
    return [];
  }
  const files = new Set<string>();
  let currentAuthor = "";
  for (const line of stdout.toString("utf8").split("\n")) {
    if (line.length > 0 && line.charCodeAt(0) === HEADER) {
      currentAuthor = line.slice(1);
      continue;
    }
    if (line.trim().length === 0) continue;
    if (currentAuthor === author) files.add(line);
  }
  return [...files].sort((a, b) => a.localeCompare(b));
}

interface Gathered {
  readonly registry: Map<string, RagEntry>;
  readonly reckonTokens: Map<string, RagEntry>;
  readonly sourcesScanned: number;
}

function gatherLexicon(root: string): Gathered {
  const registry = new Map<string, RagEntry>();
  const reckonTokens = new Map<string, RagEntry>();
  const seen = new Set<string>();
  let sourcesScanned = 0;

  function scanWholeFile(relPath: string): void {
    if (seen.has(relPath)) return;
    seen.add(relPath);
    const text = readIfExists(join(root, relPath));
    if (text === null) return;
    sourcesScanned++;
    scanText(text, relPath, registry);
  }

  // 1. prompts/*.md, not the dataset's own README.
  const promptFiles = listExt(join(root, "prompts"), ".md").filter((name) => name !== "README.md");
  for (const name of promptFiles) {
    const relPath = `prompts/${name}`;
    scanWholeFile(relPath);
    const text = readIfExists(join(root, relPath));
    if (text !== null) scanReckonTokens(text, relPath, reckonTokens);
  }

  // 2. design-questions/*.rn — the answer: line only. Marked `seen`
  // unconditionally (even with no answer yet) so bucket 9 below never
  // falls back to scanning the WHOLE record — title/question/recommendation
  // are Fable's drafting per FORMAT.rn, not his words, which is exactly why
  // the brief restricts this bucket to the one field that is.
  for (const name of listExt(join(root, "design-questions"), ".rn")) {
    const relPath = `design-questions/${name}`;
    seen.add(relPath);
    const text = readIfExists(join(root, relPath));
    if (text === null) continue;
    const answer = extractAnswerLine(text);
    if (answer === null) continue;
    sourcesScanned++;
    scanText(answer, `${relPath}#answer`, registry);
  }

  // 3. tasks/*.rn
  for (const name of listExt(join(root, "tasks"), ".rn")) scanWholeFile(`tasks/${name}`);

  // 4-7. the four named files, in the brief's own order.
  for (const relPath of ["README.md", "READMEv2.md", "readme-renown-deprecated-aspirational.rn", "agent-instructions-for-renown.rn"]) {
    scanWholeFile(relPath);
  }

  // 8. fleet/visions/*.rn
  for (const name of listExt(join(root, "fleet/visions"), ".rn")) scanWholeFile(`fleet/visions/${name}`);

  // 9. any remaining .rn/.md file whose git author is "0f" (prose only, no fixtures/generated shards).
  for (const relPath of gitAuthoredFiles(root, "0f")) {
    if (seen.has(relPath)) continue;
    if (!/\.(rn|md)$/.test(relPath)) continue;
    if (NOISE_DIR.test(relPath) || HASH_SUFFIXED.test(relPath)) continue;
    scanWholeFile(relPath);
  }

  return { registry, reckonTokens, sourcesScanned };
}

// ─── building the three outputs ────────────────────────────────────────────────

function inferScale(entry: RagEntry): "probability" | "ratio" {
  if (entry.scalarValues.length === 0) return "ratio";
  return entry.scalarValues.every((value) => value >= 0 && value <= 1) ? "probability" : "ratio";
}

function buildRegistry(registry: ReadonlyMap<string, RagEntry>): { readonly json: string; readonly compliantCount: number; readonly skipped: readonly string[] } {
  const compliant = [...registry.values()]
    .filter((entry) => isRagNameForVersion(entry.name, "renown/1.1"))
    .sort((a, b) => a.name.localeCompare(b.name));
  const skipped = [...registry.keys()].filter((name) => !isRagNameForVersion(name, "renown/1.1")).sort((a, b) => a.localeCompare(b));

  const dimensions: Record<string, { readonly scale: "probability" | "ratio" }> = {};
  const tags: Record<string, { readonly dimension: string; readonly modifierKinds?: readonly ("scalar" | "interval")[] }> = {};
  for (const entry of compliant) {
    const kinds = [...entry.bracketKinds].sort((a, b) => a.localeCompare(b));
    tags[entry.name] = kinds.length > 0 ? { dimension: entry.name, modifierKinds: kinds } : { dimension: entry.name };
    if (kinds.includes("scalar") || kinds.includes("interval")) dimensions[entry.name] = { scale: inferScale(entry) };
  }

  const shape = { schemaVersion: "renown/registry@1", dimensions, tags };
  return { json: `${JSON.stringify(shape, null, 2)}\n`, compliantCount: compliant.length, skipped };
}

function buildRagsTxt(registry: ReadonlyMap<string, RagEntry>, reckonTokens: ReadonlyMap<string, RagEntry>): string {
  const names = [...new Set([...registry.keys(), ...reckonTokens.keys()])].sort((a, b) => a.localeCompare(b));
  return `${names.join("\n")}\n`;
}

function printHeader(name: string, from: readonly string[], by: string): string {
  return [`{<print: ${name}`, `provenance: derived`, `from: ${from.join(", ")}`, `by: ${by}`, `^print ^derived>}`].join("\n");
}

const FROM_CATEGORIES = [
  "prompts/*.md",
  "design-questions/*.rn (answer: lines)",
  "tasks/*.rn",
  "README.md",
  "READMEv2.md",
  "readme-renown-deprecated-aspirational.rn",
  "agent-instructions-for-renown.rn",
  "fleet/visions/*.rn",
  "git log --all (files ever authored by 0f)",
];

function buildReadme(
  registry: ReadonlyMap<string, RagEntry>,
  reckonTokens: ReadonlyMap<string, RagEntry>,
  skipped: readonly string[],
  argv: readonly string[],
): string {
  const rows = [...registry.values()].sort((a, b) => a.name.localeCompare(b.name) || a.firstSeenSource.localeCompare(b.firstSeenSource));
  const reckonRows = [...reckonTokens.values()].sort((a, b) => a.name.localeCompare(b.name));

  const lines: string[] = [];
  lines.push("#!renown/1.1");
  lines.push(printHeader("sarthak-lexicon-readme", FROM_CATEGORIES, `fleet lexicon ${argv.join(" ")}`.trim()));
  lines.push("");
  lines.push("# His lexicon — a seed registry");
  lines.push("");
  lines.push(
    "{<This directory is the rag tokens (`^name`, `^name(meta)`, `^name[x]`) and reckon-style `#project`/`@context` tokens found in every file he is understood to have authored — portrait §4 \"His lexicon as the seed registry\". `sarthak.registry.json` is a `renown/registry@1` file; `sarthak.rags.txt` is the same vocabulary as one bare token per line. ^fact ^what-this-is>}",
  );
  lines.push("");
  lines.push(
    "{<How a weak on-device model uses it: reckon on a phone cannot afford a large model to write good renown prose, but it CAN afford to autocomplete from a fixed word list — `sarthak.rags.txt` loaded into the keyboard's own suggestion bar lets a small or on-device model complete `^conf` to `^confidence[` and `#ren` to `#renown` from vocabulary he has actually used, rather than inventing new spellings. `sarthak.registry.json` additionally lets a stricter tool validate a rag's modifier shape before it is ever sent anywhere. ^judgment ^confidence[0.75] ^phone-autocomplete>}",
  );
  lines.push("");
  lines.push(
    "{<Caveat, stated once: a rag's \"first seen\" names the FILE it was found in, not a claim about who personally typed that word. Most buckets are unambiguous (a prompt is his dictation, whole); the last bucket — any `.rn`/`.md` file ever git-committed under his author identity `0f` — is weaker, since a commit under his identity can carry text an agent drafted and he ratified rather than composed himself (a normative spec, say). Fixture, conformance, and content-addressed generated files are excluded from that bucket for exactly this reason, but the residual imprecision is real and this is the one place in the lexicon it lives. ^judgment ^confidence[0.6] ^epistemic-boundary>}",
  );
  if (skipped.length > 0) {
    lines.push("");
    lines.push(
      `{<${String(skipped.length)} discovered token(s) are NOT renown 1.1-compliant names (a digit fused onto a name with no hyphen segment, mostly \`tasks/*.rn\`'s reckon-internal fields) and are therefore present in \`sarthak.rags.txt\` but absent from \`sarthak.registry.json\`'s \`tags\`/\`dimensions\`, whose consumer rejects a non-compliant name outright: ${skipped.map((name) => `\`${name}\``).join(", ")}. ^fact ^non-1.1-names>}`,
    );
  }
  lines.push("");
  lines.push("## Per-rag count and first-seen source");
  lines.push("");
  lines.push("| rag | count | first seen |");
  lines.push("| --- | --- | --- |");
  for (const entry of rows) lines.push(`| ^${entry.name} | ${String(entry.count)} | ${entry.firstSeenSource} |`);
  lines.push("");
  lines.push("## Reckon-style #project / @context tokens");
  lines.push("");
  if (reckonRows.length === 0) {
    lines.push(
      "{<None found. The current prompts corpus contains no genuine reckon-style `#project`/`@context` token — the only naive `@[A-Za-z]` match, `atlantic-01@Mac`, is a pasted shell prompt line, excluded by the word-boundary and lowercase-start guards this scan applies. An honest empty section, not a scan failure. ^fact ^empty-section>}",
    );
  } else {
    lines.push("| token | count | first seen |");
    lines.push("| --- | --- | --- |");
    for (const entry of reckonRows) lines.push(`| ${entry.name} | ${String(entry.count)} | ${entry.firstSeenSource} |`);
  }
  lines.push("");
  return `${lines.join("\n")}\n`;
}

// ─── CLI ────────────────────────────────────────────────────────────────────────

export async function run(argv: readonly string[]): Promise<number> {
  let values: { "out-dir"?: string; repo?: string; json?: boolean; help?: boolean };
  try {
    const parsed = parseArgs({
      args: argv as string[],
      options: {
        "out-dir": { type: "string" },
        repo: { type: "string" },
        json: { type: "boolean", default: false },
        help: { type: "boolean", default: false },
      },
      allowPositionals: true,
    });
    values = parsed.values;
    if (parsed.positionals.length > 0) {
      process.stderr.write(`fleet lexicon: unexpected operand '${parsed.positionals[0]}'\n`);
      return 2;
    }
  } catch (error) {
    process.stderr.write(`fleet lexicon: ${error instanceof Error ? error.message : "could not parse arguments"}\n`);
    return 2;
  }

  if (values.help) {
    process.stdout.write(USAGE);
    return 0;
  }

  const root = values.repo !== undefined ? resolvePath(values.repo) : REPO_ROOT;
  const outDir = resolvePath(root, values["out-dir"] ?? "portraits/lexicon");

  const { registry, reckonTokens, sourcesScanned } = gatherLexicon(root);
  const { json: registryJson, compliantCount, skipped } = buildRegistry(registry);
  const ragsTxt = buildRagsTxt(registry, reckonTokens);
  const readmeRn = buildReadme(registry, reckonTokens, skipped, argv);

  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, "sarthak.registry.json"), registryJson, "utf8");
  writeFileSync(join(outDir, "sarthak.rags.txt"), ragsTxt, "utf8");
  writeFileSync(join(outDir, "README.rn"), readmeRn, "utf8");

  if (values.json) {
    process.stdout.write(
      `${JSON.stringify({
        ok: true,
        outDir,
        sourcesScanned,
        ragCount: registry.size,
        compliantRagCount: compliantCount,
        skippedNonCompliant: skipped,
        reckonTokenCount: reckonTokens.size,
        files: ["sarthak.registry.json", "sarthak.rags.txt", "README.rn"],
      })}\n`,
    );
    return 0;
  }

  process.stdout.write(
    `wrote ${outDir}/{sarthak.registry.json,sarthak.rags.txt,README.rn}: ${String(registry.size)} rag(s) from ${String(sourcesScanned)} source(s) (${String(compliantCount)} renown-1.1-compliant), ${String(reckonTokens.size)} reckon token(s).\n`,
  );
  return 0;
}
