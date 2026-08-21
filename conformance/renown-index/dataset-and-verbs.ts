/**
 * `@soverain/conformance` — R1 fan-in: the real CLI over the real mixed corpus.
 *
 * Contract: specs/contracts/r1-interfaces.rn §5.2.3 — index the m2 query
 * corpus plus the §5.1 code corpus into a temp `SOVERAIN_HOME` with
 * `--profiles code`, end-to-end over the real CLI (subprocess): every §2
 * verb's envelope validates against its pinned schema string and shape;
 * `export` → `full_pairs` cross-checked against `queryScope` (§2.5.1); the
 * `adopt --write` round-trip property (§2.3); `compile --map` invariants
 * (§2.4); the §2.1.2/.6 not-installed messages, byte-exact; default-walk byte
 * identity vs an m2-only index of the same corpus (§0.4.1). Also owns
 * `checkpoints/r1-demo.sh` and `conformance/node-smoke-r1.mjs`.
 *
 * Every checker returns `null` when its pin holds and a human-readable
 * counterexample otherwise (the M1 `propositions.ts` convention that
 * `selectors.ts`/`reindex.ts` follow).
 *
 * Every session is hermetic: one `mkdtemp` root holds the corpus copy and the
 * `SOVERAIN_HOME` data home, closed by `close()`. Nothing here reads
 * `~/.renown` or writes into the development repo. The corpus is exercised
 * through the real `renown` CLI, spawned as a subprocess exactly as
 * `reindex.ts`'s `checkCliByteIdentity` does — `process.execPath` running
 * `packages/renown-index/src/cli.ts` directly — so a divergence between the
 * library surface and the shipped bin cannot hide behind an in-process call.
 */
import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  openIndex,
  parseSelector,
  queryScope,
  type IndexHandle,
} from "../../packages/renown-index/src/index.ts";
import { QUERY_CORPUS_DIR } from "../fixtures-m2.ts";

/** The §5.1 code corpus this task borrows read-only, via a local constant (§0.5: streams B/C do not share fixtures-r1.ts). */
const PROFILES_CORPUS_DIR = new URL("../fixtures/renown-profiles/", import.meta.url);

/** The three documents §5.2.3 pins as the green outcome of `index --profiles code` over the mixed corpus, already in path order. */
const EXPECTED_FAILED_DOCUMENTS: readonly string[] = [
  "profiles/py/unterminated.py",
  "profiles/ts/unterminated.ts",
  "violations.rn",
];

// ─── The real CLI, spawned as a subprocess (reindex.ts's pattern) ───────────

const UNIFIED_CLI = fileURLToPath(new URL("../../packages/renown-index/src/cli.ts", import.meta.url));
const RUNNER = process.execPath;

interface CliResult {
  readonly status: number;
  readonly stdout: Buffer;
  readonly stderr: Buffer;
}

function spawnCli(args: readonly string[], env?: NodeJS.ProcessEnv): CliResult {
  const options = env === undefined ? { encoding: "buffer" as const } : { encoding: "buffer" as const, env };
  const result = spawnSync(RUNNER, [UNIFIED_CLI, ...args], options);
  if (result.error !== undefined) {
    throw new Error(`could not spawn \`renown ${args.join(" ")}\`: ${result.error.message}`);
  }
  return {
    status: result.status ?? -1,
    stdout: (result.stdout as Buffer | undefined) ?? Buffer.alloc(0),
    stderr: (result.stderr as Buffer | undefined) ?? Buffer.alloc(0),
  };
}

/** A temp `SOVERAIN_HOME` override, explicit rather than mutated `process.env` (§0 purity). */
function envWithHome(home: string): NodeJS.ProcessEnv {
  return { ...process.env, SOVERAIN_HOME: home };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Parses the single JSON envelope line every `--json` verb emits. */
function parseEnvelope(result: CliResult, label: string): Record<string, unknown> {
  const text = result.stdout.toString("utf8").trim();
  if (text.length === 0) {
    throw new Error(`${label}: no JSON on stdout (exit ${result.status}, stderr: ${result.stderr.toString("utf8")})`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (thrown) {
    throw new Error(`${label}: stdout did not parse as JSON: ${(thrown as Error).message}\n  stdout: ${text}`);
  }
  if (!isPlainObject(parsed)) throw new Error(`${label}: envelope is not an object: ${text}`);
  return parsed;
}

function sameStringArray(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

/**
 * §0.5: the root/`renown-index` package.json wiring for `@soverain/renown-profiles-code`
 * lands only at the R1 gate commit, so `packages/renown-index/src/cli.ts`'s
 * `await import("@soverain/renown-profiles-code")` has no dependency edge to
 * resolve through yet — bun's isolated linker never hoists a workspace member
 * into a package's `node_modules` unless it is a declared dependency (m2 §3.4
 * note 4: only a *fake* resolver is exercised inside `renown-index`'s own
 * suite; "the real end-to-end `--profiles code` walk is the fan-in task's
 * job", which is this file). This task is that end-to-end exercise, so it
 * links the package itself — the same effect `bun link`/a future dependency
 * edge would have — as a gitignored `node_modules` entry, never a source or
 * lockfile edit. Idempotent and additive: it only makes a previously-dangling
 * import resolvable, so it cannot regress a suite that depends on the
 * "not yet installed" verdict (none does — that verdict is pinned only for
 * the nine still-nonexistent future packages, §2.1.2).
 */
function ensureRenownProfilesCodeLinked(): void {
  const scopeDir = fileURLToPath(new URL("../../packages/renown-index/node_modules/@soverain/", import.meta.url));
  const linkPath = join(scopeDir, "renown-profiles-code");
  if (existsSync(linkPath)) return;
  const packageDir = fileURLToPath(new URL("../../packages/renown-profiles-code", import.meta.url));
  mkdirSync(scopeDir, { recursive: true });
  symlinkSync(packageDir, linkPath, "dir");
}

// ─── Building the mixed and native-only corpus copies ───────────────────────

/** worked-example.rn, modifiers.rn, violations.rn, renown-registry.json — all at the temp root. */
function buildNativeOnlyCorpusAt(root: string): void {
  cpSync(fileURLToPath(QUERY_CORPUS_DIR), root, { recursive: true });
}

/** The m2 query corpus plus the ENTIRE §5.1 code corpus under `profiles/` (ts/, py/, real-world/ preserved). */
function buildMixedCorpusAt(root: string): void {
  buildNativeOnlyCorpusAt(root);
  cpSync(fileURLToPath(PROFILES_CORPUS_DIR), join(root, "profiles"), { recursive: true });
}

// ─── The session (§5.2.3's `openR1Corpus`) ───────────────────────────────────

export interface R1Document {
  readonly path: string;
  readonly profile: string;
  readonly status: string;
}

export interface R1Session {
  readonly corpusRoot: string;
  readonly home: string;
  readonly dbPath: string;
  readonly handle: IndexHandle;
  documents(): readonly R1Document[];
  close(): void;
}

/**
 * Copies the mixed corpus into a temp root, indexes it via the real CLI
 * subprocess with `--profiles code` under a temp `SOVERAIN_HOME`. The run
 * exits `1` with exactly `EXPECTED_FAILED_DOCUMENTS` failed — that is the
 * green outcome (§5.2.3); anything else is a fixture-environment failure and
 * throws, exactly as `openQueryCorpus` does for a corpus-level RX error.
 */
export function openR1Corpus(): R1Session {
  ensureRenownProfilesCodeLinked();

  const base = mkdtempSync(join(realpathSync(tmpdir()), "soverain-r1-corpus-"));
  const corpusRoot = join(base, "corpus");
  const home = join(base, "home");
  const dbPath = join(home, "index.db");
  const env = envWithHome(home);

  try {
    buildMixedCorpusAt(corpusRoot);

    const indexed = spawnCli(["index", corpusRoot, "--db", dbPath, "--profiles", "code", "--json"], env);
    const payload = parseEnvelope(indexed, "renown index --profiles code");
    const report = payload["report"];
    const failedDocuments = payload["failedDocuments"];
    if (!isPlainObject(report) || typeof report["corpusRoot"] !== "string" || !Array.isArray(failedDocuments)) {
      throw new Error(`renown index --profiles code did not index the corpus at all: ${JSON.stringify(payload)}`);
    }
    const failedPaths = (failedDocuments as readonly Record<string, unknown>[])
      .map((entry) => String(entry["path"]))
      .sort();
    if (indexed.status !== 1 || !sameStringArray(failedPaths, EXPECTED_FAILED_DOCUMENTS)) {
      throw new Error(
        `renown index --profiles code did not fail on exactly the expected documents ` +
          `(exit ${indexed.status}): got [${failedPaths.join(", ")}], expected [${EXPECTED_FAILED_DOCUMENTS.join(", ")}]`,
      );
    }

    const realRoot = report["corpusRoot"] as string;
    const handle = openIndex({ db: dbPath, env });

    return {
      corpusRoot: realRoot,
      home,
      dbPath,
      handle,
      documents(): readonly R1Document[] {
        const corpusRow = handle.db.prepare("SELECT corpus_id FROM corpora WHERE root = ?").get(realRoot);
        if (corpusRow === undefined) return [];
        const corpusId = Number((corpusRow as Record<string, unknown>)["corpus_id"]);
        return handle.db
          .prepare("SELECT path, profile, status FROM documents WHERE corpus_id = ? ORDER BY path")
          .all(corpusId)
          .map((row) => {
            const record = row as Record<string, unknown>;
            return { path: String(record["path"]), profile: String(record["profile"]), status: String(record["status"]) };
          });
      },
      close(): void {
        handle.close();
        rmSync(base, { recursive: true, force: true });
      },
    };
  } catch (thrown) {
    rmSync(base, { recursive: true, force: true });
    throw thrown;
  }
}

// ─── §2.2/.3/.4/.5 envelope shape validators ─────────────────────────────────

function checkSpanShape(span: unknown, label: string): string | null {
  if (!isPlainObject(span)) return `${label}: span is not an object: ${JSON.stringify(span)}`;
  for (const key of ["startByte", "endByte", "startLine", "endLine"]) {
    if (typeof span[key] !== "number") return `${label}: span.${key} is not a number: ${JSON.stringify(span[key])}`;
  }
  return null;
}

function checkAstEnvelope(payload: Record<string, unknown>, expectedPath: string, expectedProfile: string): string | null {
  if (payload["ok"] !== true) return `ast envelope: ok !== true: ${JSON.stringify(payload)}`;
  if (payload["schema"] !== "renown-ast/1") return `ast envelope: schema is ${JSON.stringify(payload["schema"])}, expected renown-ast/1`;

  const document = payload["document"];
  if (!isPlainObject(document) || document["path"] !== expectedPath || document["profile"] !== expectedProfile) {
    return `ast envelope: document mismatch ${JSON.stringify(document)}, expected {path: ${expectedPath}, profile: ${expectedProfile}}`;
  }

  const sequences = payload["sequences"];
  if (!Array.isArray(sequences) || sequences.length === 0) return "ast envelope: sequences is not a non-empty array";
  for (const seq of sequences as unknown[]) {
    if (!isPlainObject(seq)) return `ast envelope: sequence row is not an object: ${JSON.stringify(seq)}`;
    if (typeof seq["id"] !== "string") return "ast envelope: sequence row id is not a string";
    if (seq["parentId"] !== null && typeof seq["parentId"] !== "string") return "ast envelope: sequence row parentId is invalid";
    if (seq["virtualKind"] !== null && seq["virtualKind"] !== "document") {
      return `ast envelope: sequence row virtualKind is invalid: ${JSON.stringify(seq["virtualKind"])}`;
    }
    if (seq["span"] !== null) {
      const problem = checkSpanShape(seq["span"], "ast envelope sequence row");
      if (problem !== null) return problem;
    }
    if (typeof seq["value"] !== "string") return "ast envelope: sequence row value is not a string";
    if (!Array.isArray(seq["rags"]) || !(seq["rags"] as unknown[]).every((r) => typeof r === "string")) {
      return "ast envelope: sequence row rags is not a string array";
    }
  }

  const occurrences = payload["occurrences"];
  if (!Array.isArray(occurrences)) return "ast envelope: occurrences is not an array";
  for (const occ of occurrences as unknown[]) {
    if (!isPlainObject(occ)) return `ast envelope: occurrence row is not an object: ${JSON.stringify(occ)}`;
    if (typeof occ["id"] !== "string" || typeof occ["targetId"] !== "string") return "ast envelope: occurrence row id/targetId invalid";
    if (occ["targetKind"] !== "sequence" && occ["targetKind"] !== "rag") {
      return `ast envelope: occurrence row targetKind invalid: ${JSON.stringify(occ["targetKind"])}`;
    }
    if (typeof occ["name"] !== "string" || typeof occ["lexeme"] !== "string") return "ast envelope: occurrence row name/lexeme invalid";
    const modifier = occ["modifier"];
    if (modifier !== null) {
      if (!isPlainObject(modifier) || !["scalar", "interval", "set"].includes(modifier["kind"] as string)) {
        return `ast envelope: occurrence row modifier invalid: ${JSON.stringify(modifier)}`;
      }
    }
    if (!Array.isArray(occ["metaRags"]) || !(occ["metaRags"] as unknown[]).every((r) => typeof r === "string")) {
      return "ast envelope: occurrence row metaRags is not a string array";
    }
    const problem = checkSpanShape(occ["span"], "ast envelope occurrence row");
    if (problem !== null) return problem;
  }

  const declarationsUsed = payload["declarationsUsed"];
  if (
    !isPlainObject(declarationsUsed) ||
    !isPlainObject(declarationsUsed["tags"]) ||
    !Array.isArray(declarationsUsed["undeclaredNames"])
  ) {
    return `ast envelope: declarationsUsed is malformed: ${JSON.stringify(declarationsUsed)}`;
  }
  if (!Array.isArray(payload["lints"])) return "ast envelope: lints is not an array";
  return null;
}

function checkAdoptEnvelope(payload: Record<string, unknown>): string | null {
  if (payload["ok"] !== true) return `adopt envelope: ok !== true: ${JSON.stringify(payload)}`;
  if (payload["schema"] !== "renown-adopt/1") return `adopt envelope: schema mismatch: ${JSON.stringify(payload["schema"])}`;
  if (typeof payload["written"] !== "boolean") return "adopt envelope: written is not a boolean";

  const files = payload["files"];
  if (!Array.isArray(files) || files.length === 0) return "adopt envelope: files is not a non-empty array";
  for (const file of files as unknown[]) {
    if (!isPlainObject(file)) return `adopt envelope: file report is not an object: ${JSON.stringify(file)}`;
    if (typeof file["path"] !== "string" || typeof file["profile"] !== "string") {
      return "adopt envelope: file report path/profile invalid";
    }
    const collisions = file["collisions"];
    if (!Array.isArray(collisions)) return "adopt envelope: file report collisions is not an array";
    for (const collision of collisions as unknown[]) {
      if (!isPlainObject(collision)) return `adopt envelope: collision is not an object: ${JSON.stringify(collision)}`;
      if (!["open-digraph", "close-digraph", "escape"].includes(collision["kind"] as string)) {
        return `adopt envelope: collision kind invalid: ${JSON.stringify(collision["kind"])}`;
      }
      if (typeof collision["excerpt"] !== "string") return "adopt envelope: collision excerpt is not a string";
      const problem = checkSpanShape(collision["span"], "adopt envelope collision");
      if (problem !== null) return problem;
    }
    if (typeof file["unresolvable"] !== "number") return "adopt envelope: file report unresolvable is not a number";
  }
  return null;
}

function checkLineMapShape(map: unknown): string | null {
  if (!isPlainObject(map)) return `line map is not an object: ${JSON.stringify(map)}`;
  if (map["schema"] !== "renown-linemap/1") return `line map: schema mismatch: ${JSON.stringify(map["schema"])}`;
  if (typeof map["file"] !== "string") return "line map: file is not a string";
  const pairs = map["pairs"];
  if (!Array.isArray(pairs)) return "line map: pairs is not an array";
  for (const pair of pairs as unknown[]) {
    if (!Array.isArray(pair) || pair.length !== 2 || typeof pair[0] !== "number" || typeof pair[1] !== "number") {
      return `line map: pair malformed: ${JSON.stringify(pair)}`;
    }
  }
  return null;
}

function checkCompileEnvelope(payload: Record<string, unknown>): string | null {
  if (payload["ok"] !== true) return `compile envelope: ok !== true: ${JSON.stringify(payload)}`;
  if (payload["schema"] !== "renown-compile/1") return `compile envelope: schema mismatch: ${JSON.stringify(payload["schema"])}`;
  if (typeof payload["output"] !== "string") return "compile envelope: output is not a string";
  const map = payload["map"];
  return map === null ? null : checkLineMapShape(map);
}

function checkExportEnvelope(payload: Record<string, unknown>): string | null {
  if (payload["ok"] !== true) return `export envelope: ok !== true: ${JSON.stringify(payload)}`;
  if (payload["schema"] !== "renown-export/1") return `export envelope: schema mismatch: ${JSON.stringify(payload["schema"])}`;
  if (typeof payload["outDir"] !== "string") return "export envelope: outDir is not a string";
  const formats = payload["formats"];
  if (!Array.isArray(formats) || !(formats as unknown[]).every((f) => f === "sqlite" || f === "jsonl")) {
    return `export envelope: formats invalid: ${JSON.stringify(formats)}`;
  }
  const counts = payload["counts"];
  if (!isPlainObject(counts)) return "export envelope: counts is not an object";
  for (const key of ["documents", "sequences", "occurrences", "fullPairs"]) {
    if (typeof counts[key] !== "number") return `export envelope: counts.${key} is not a number`;
  }
  const failedDocuments = payload["failedDocuments"];
  if (!Array.isArray(failedDocuments) || !(failedDocuments as unknown[]).every((d) => typeof d === "string")) {
    return "export envelope: failedDocuments is not a string array";
  }
  return null;
}

function checkManifest(
  payload: unknown,
  expectedCounts: Readonly<Record<string, number>>,
  expectedFailed: readonly string[],
): string | null {
  if (!isPlainObject(payload)) return `manifest is not an object: ${JSON.stringify(payload)}`;
  if (payload["schema"] !== "renown-dataset/1") return `manifest: schema mismatch: ${JSON.stringify(payload["schema"])}`;
  if (typeof payload["corpusRoot"] !== "string") return "manifest: corpusRoot is not a string";
  if (typeof payload["registryDigest"] !== "string" || !/^[0-9a-f]{64}$/.test(payload["registryDigest"] as string)) {
    return `manifest: registryDigest is not lowercase sha256 hex: ${JSON.stringify(payload["registryDigest"])}`;
  }
  if (payload["parserVersion"] !== "renown-index/m2") return `manifest: parserVersion mismatch: ${JSON.stringify(payload["parserVersion"])}`;

  const counts = payload["counts"];
  if (!isPlainObject(counts)) return "manifest: counts is not an object";
  for (const [key, value] of Object.entries(expectedCounts)) {
    if (counts[key] !== value) return `manifest: counts.${key} = ${JSON.stringify(counts[key])}, expected ${value}`;
  }

  const failedDocuments = payload["failedDocuments"];
  if (!Array.isArray(failedDocuments)) return "manifest: failedDocuments is not an array";
  const sortedFailed = [...(failedDocuments as string[])].sort();
  if (!sameStringArray(sortedFailed, expectedFailed)) {
    return `manifest: failedDocuments mismatch: got [${sortedFailed.join(", ")}], expected [${expectedFailed.join(", ")}]`;
  }

  if (typeof payload["generatedAt"] !== "string" || Number.isNaN(Date.parse(payload["generatedAt"] as string))) {
    return `manifest: generatedAt is not a valid ISO-8601 string: ${JSON.stringify(payload["generatedAt"])}`;
  }
  return null;
}

// ─── checkVerbEnvelopes: ast, adopt, compile, export + the dataset manifest ──

export function checkVerbEnvelopes(session: R1Session): string | null {
  const scratch = mkdtempSync(join(realpathSync(tmpdir()), "soverain-r1-verbs-"));
  try {
    const env = envWithHome(session.home);

    // `ast`: markdown (native) and ts-js (auto-detected via the §2.1.3 lazy seam).
    const astMarkdown = spawnCli(
      ["ast", join(session.corpusRoot, "worked-example.rn"), "--root", session.corpusRoot, "--json"],
      env,
    );
    if (astMarkdown.status !== 0) {
      return `renown ast worked-example.rn: expected exit 0, got ${astMarkdown.status} (stderr: ${astMarkdown.stderr.toString("utf8")})`;
    }
    const astMarkdownProblem = checkAstEnvelope(
      parseEnvelope(astMarkdown, "renown ast worked-example.rn"),
      "worked-example.rn",
      "markdown",
    );
    if (astMarkdownProblem !== null) return astMarkdownProblem;

    const astCode = spawnCli(
      ["ast", join(session.corpusRoot, "profiles/ts/basic.ts"), "--root", session.corpusRoot, "--json"],
      env,
    );
    if (astCode.status !== 0) {
      return `renown ast profiles/ts/basic.ts: expected exit 0, got ${astCode.status} (stderr: ${astCode.stderr.toString("utf8")})`;
    }
    const astCodeProblem = checkAstEnvelope(
      parseEnvelope(astCode, "renown ast profiles/ts/basic.ts"),
      "profiles/ts/basic.ts",
      "ts-js",
    );
    if (astCodeProblem !== null) return astCodeProblem;

    // `adopt`: no --write. worked-example.rn's own digraphs are expected
    // "collisions" from adopt's prose-only viewpoint — the envelope SHAPE is
    // what is under test here, not zero collisions (that is the round-trip
    // checker's job, on a purpose-built file).
    const adopt = spawnCli(["adopt", join(session.corpusRoot, "worked-example.rn"), "--json"], env);
    const adoptProblem = checkAdoptEnvelope(parseEnvelope(adopt, "renown adopt worked-example.rn"));
    if (adoptProblem !== null) return adoptProblem;

    // `compile`: markdown, with --map also writing the file.
    const mapPath = join(scratch, "worked-example.linemap.json");
    const compile = spawnCli(
      ["compile", join(session.corpusRoot, "worked-example.rn"), "--map", mapPath, "--json"],
      env,
    );
    if (compile.status !== 0) {
      return `renown compile worked-example.rn: expected exit 0, got ${compile.status} (stderr: ${compile.stderr.toString("utf8")})`;
    }
    const compilePayload = parseEnvelope(compile, "renown compile worked-example.rn");
    const compileProblem = checkCompileEnvelope(compilePayload);
    if (compileProblem !== null) return compileProblem;
    if (!existsSync(mapPath)) return `renown compile --map did not write ${mapPath}`;
    const writtenMap = JSON.parse(readFileSync(mapPath, "utf8"));
    if (JSON.stringify(writtenMap) !== JSON.stringify(compilePayload["map"])) {
      return "renown compile --map: the written file diverges from the inline envelope map";
    }

    // `export`: default --format all (sqlite + jsonl), over the session's own db.
    const outDir = join(scratch, "export");
    const exportResult = spawnCli(
      ["export", "--out", outDir, "--root", session.corpusRoot, "--db", session.dbPath, "--json"],
      env,
    );
    const exportPayload = parseEnvelope(exportResult, "renown export");
    const exportProblem = checkExportEnvelope(exportPayload);
    if (exportProblem !== null) return exportProblem;

    const failedDocuments = [...(exportPayload["failedDocuments"] as readonly string[])].sort();
    if (!sameStringArray(failedDocuments, EXPECTED_FAILED_DOCUMENTS)) {
      return `renown export: failedDocuments mismatch: got [${failedDocuments.join(", ")}], expected [${EXPECTED_FAILED_DOCUMENTS.join(", ")}]`;
    }
    if (exportResult.status !== 1) return `renown export: expected exit 1 (failed documents exist), got ${exportResult.status}`;

    const manifestPath = join(outDir, "manifest.json");
    if (!existsSync(manifestPath)) return `renown export did not write ${manifestPath}`;
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    const manifestProblem = checkManifest(
      manifest,
      exportPayload["counts"] as Readonly<Record<string, number>>,
      EXPECTED_FAILED_DOCUMENTS,
    );
    if (manifestProblem !== null) return manifestProblem;

    for (const table of ["documents", "sequences", "occurrences", "full_pairs"]) {
      const path = join(outDir, `${table}.jsonl`);
      if (!existsSync(path)) return `renown export did not write ${path}`;
      const text = readFileSync(path, "utf8");
      const lines = text.length === 0 ? [] : text.trimEnd().split("\n");
      for (const line of lines) JSON.parse(line);
    }
    if (!existsSync(join(outDir, "dataset.db"))) return `renown export did not write ${join(outDir, "dataset.db")}`;

    return null;
  } catch (thrown) {
    return `checkVerbEnvelopes: ${(thrown as Error).message}`;
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

// ─── checkFullPairsVsQueryScope: full_pairs ≡ full(v) (§2.5.1 pin 1) ────────

interface ExportedSeq {
  readonly docId: string;
  readonly parentSeq: string | null;
  readonly byteLo: number | null;
}

interface ExportedFullPair {
  readonly seqId: string;
  readonly name: string;
  readonly provenanceOcc: string;
}

function readJsonl(path: string): readonly Record<string, unknown>[] {
  const text = readFileSync(path, "utf8");
  if (text.length === 0) return [];
  return text
    .trimEnd()
    .split("\n")
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}

/** A top-level sequence: its own row is real, and its parent's row is the virtual document root (`byte_lo === null`). */
function isTopSequence(sequences: ReadonlyMap<string, ExportedSeq>, seqId: string): boolean {
  const info = sequences.get(seqId);
  if (info === undefined || info.byteLo === null || info.parentSeq === null) return false;
  const parent = sequences.get(info.parentSeq);
  return parent !== undefined && parent.byteLo === null;
}

export function checkFullPairsVsQueryScope(session: R1Session): string | null {
  const scratch = mkdtempSync(join(realpathSync(tmpdir()), "soverain-r1-fullpairs-"));
  try {
    const env = envWithHome(session.home);
    const outDir = join(scratch, "export");
    const exportResult = spawnCli(
      ["export", "--out", outDir, "--root", session.corpusRoot, "--db", session.dbPath, "--format", "jsonl", "--json"],
      env,
    );
    if (exportResult.status !== 0 && exportResult.status !== 1) {
      return `renown export (full_pairs cross-check): unexpected exit ${exportResult.status} (stderr: ${exportResult.stderr.toString("utf8")})`;
    }

    const sequences = new Map<string, ExportedSeq>();
    for (const row of readJsonl(join(outDir, "sequences.jsonl"))) {
      sequences.set(String(row["seq_id"]), {
        docId: String(row["doc_id"]),
        parentSeq: row["parent_seq"] === null ? null : String(row["parent_seq"]),
        byteLo: row["byte_lo"] === null ? null : Number(row["byte_lo"]),
      });
    }
    const fullPairs: readonly ExportedFullPair[] = readJsonl(join(outDir, "full_pairs.jsonl")).map((row) => ({
      seqId: String(row["seq_id"]),
      name: String(row["name"]),
      provenanceOcc: String(row["provenance_occ"]),
    }));

    // Every level-0 name written on the worked example or the modifiers
    // corpus — a generic sweep rather than a hand-picked few, so a
    // propagation bug anywhere in either fixture surfaces.
    const targetDocs = new Set(["worked-example.rn", "modifiers.rn"]);
    const names = new Set<string>();
    for (const pair of fullPairs) {
      const seq = sequences.get(pair.seqId);
      if (seq !== undefined && targetDocs.has(seq.docId)) names.add(pair.name);
    }
    if (names.size === 0) return "no full_pairs rows over worked-example.rn/modifiers.rn to cross-check";

    for (const name of [...names].sort()) {
      // Bare selector (§6.4): matches every occurrence of `name`, any
      // modifier included — which is exactly what "any full_pairs row with
      // this name" recomputes without needing to replicate exact-key
      // comparison here.
      const recomputed = new Map<string, Set<string>>();
      for (const pair of fullPairs) {
        if (pair.name !== name || !isTopSequence(sequences, pair.seqId)) continue;
        const set = recomputed.get(pair.seqId) ?? new Set<string>();
        set.add(pair.provenanceOcc);
        recomputed.set(pair.seqId, set);
      }

      const parsedSelector = parseSelector(name);
      if (!parsedSelector.ok) return `\`${name}\` (read back from full_pairs) did not parse as a selector`;
      const actual = queryScope(session.handle, session.corpusRoot, parsedSelector.selector);
      if (!actual.ok) return `queryScope(${name}) failed: ${actual.errors.map((e) => e.message).join("; ")}`;

      const recomputedIds = [...recomputed.keys()].sort();
      const actualIds = actual.matches.map((m) => m.sequenceId).slice().sort();
      if (!sameStringArray(recomputedIds, actualIds)) {
        return `scope(${name}): full_pairs recomputes top sequences [${recomputedIds.join(", ")}], queryScope answers [${actualIds.join(", ")}]`;
      }

      for (const match of actual.matches) {
        const recomputedCount = recomputed.get(match.sequenceId)?.size ?? 0;
        if (recomputedCount !== match.contributions.length) {
          return (
            `scope(${name}) at ${match.sequenceId}: full_pairs recomputes ${recomputedCount} contributions, ` +
            `queryScope answers ${match.contributions.length}`
          );
        }
      }
    }

    return null;
  } catch (thrown) {
    return `checkFullPairsVsQueryScope: ${(thrown as Error).message}`;
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

// ─── checkAdoptWriteRoundTrip: §2.3's round-trip property ───────────────────

export function checkAdoptWriteRoundTrip(): string | null {
  const scratch = mkdtempSync(join(realpathSync(tmpdir()), "soverain-r1-adopt-"));
  try {
    const file = join(scratch, "collide.md");
    const original = "Prose with a stray digraph {< right here and a matching close >} in the same line.\n";
    writeFileSync(file, original, "utf8");
    const env = envWithHome(join(scratch, "home"));

    const write = spawnCli(["adopt", file, "--write", "--json"], env);
    const writePayload = parseEnvelope(write, "renown adopt --write");
    if (writePayload["ok"] !== true) return `renown adopt --write did not report ok: ${JSON.stringify(writePayload)}`;
    const files = writePayload["files"];
    if (!Array.isArray(files) || files.length !== 1) return `renown adopt --write reported an unexpected files array: ${JSON.stringify(files)}`;
    const unresolvable = (files[0] as Record<string, unknown>)["unresolvable"];
    if (unresolvable !== 0) return `renown adopt --write left ${JSON.stringify(unresolvable)} unresolvable collisions, expected 0`;

    const check = spawnCli(["check", file, "--json"], env);
    if (check.status !== 0) {
      return `renown check (after adopt --write): expected exit 0, got ${check.status} (stderr: ${check.stderr.toString("utf8")})`;
    }

    const strip = spawnCli(["strip", file], env);
    if (strip.status !== 0) {
      return `renown strip (after adopt --write): expected exit 0, got ${strip.status} (stderr: ${strip.stderr.toString("utf8")})`;
    }
    const stripped = strip.stdout.toString("utf8");
    if (stripped !== original) {
      return (
        `renown strip (after adopt --write) did not reproduce the original bytes:\n` +
        `  original: ${JSON.stringify(original)}\n  stripped: ${JSON.stringify(stripped)}`
      );
    }

    return null;
  } catch (thrown) {
    return `checkAdoptWriteRoundTrip: ${(thrown as Error).message}`;
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

// ─── checkCompileMapInvariants: §2.4's line-map invariants ──────────────────

function checkPairInvariants(pairs: readonly (readonly [number, number])[]): string | null {
  for (let index = 0; index < pairs.length; index++) {
    const pair = pairs[index] as readonly [number, number];
    if (pair[0] !== index + 1) return `pairs[${index}][0] = ${pair[0]}, expected ${index + 1} (outputLine strictly increasing from 1)`;
    if (index > 0) {
      const previous = pairs[index - 1] as readonly [number, number];
      if (pair[1] <= previous[1]) {
        return `pairs[${index}][1] = ${pair[1]} does not strictly increase over pairs[${index - 1}][1] = ${previous[1]}`;
      }
    }
  }
  return null;
}

function isIdentityMap(pairs: readonly (readonly [number, number])[]): boolean {
  return pairs.every(([out, src]) => out === src);
}

function countLinesOf(text: string): number {
  return text.length === 0 ? 0 : text.split("\n").length - (text.endsWith("\n") ? 1 : 0);
}

export function checkCompileMapInvariants(session: R1Session): string | null {
  const scratch = mkdtempSync(join(realpathSync(tmpdir()), "soverain-r1-compile-"));
  try {
    const env = envWithHome(session.home);

    // Markdown: a line holding only the open digraph and one holding only the
    // close digraph are exactly the shape §7.1/H8 collapses — the origin of
    // the contract's own `[1,1],[2,2],[3,5]` example.
    const markdownFile = join(scratch, "collapse.md");
    writeFileSync(markdownFile, "Some prose.\n{<\n  A tagged clause ^deadpan\n>}\nMore prose.\n", "utf8");

    const textFile = join(scratch, "plain.txt");
    writeFileSync(textFile, "First line.\nSecond line.\n", "utf8");

    const codeFile = join(session.corpusRoot, "profiles/ts/basic.ts");
    const codeSourceLineCount = countLinesOf(readFileSync(codeFile, "utf8"));

    const cases: readonly {
      readonly label: string;
      readonly file: string;
      readonly expectIdentity: boolean;
      readonly expectedPairCount: number | null;
    }[] = [
      { label: "markdown", file: markdownFile, expectIdentity: false, expectedPairCount: null },
      { label: "text", file: textFile, expectIdentity: true, expectedPairCount: null },
      { label: "code (ts-js)", file: codeFile, expectIdentity: true, expectedPairCount: codeSourceLineCount },
    ];

    for (const testCase of cases) {
      const result = spawnCli(["compile", testCase.file, "--json"], env);
      if (result.status !== 0) {
        return `renown compile ${testCase.label}: expected exit 0, got ${result.status} (stderr: ${result.stderr.toString("utf8")})`;
      }
      const payload = parseEnvelope(result, `renown compile ${testCase.label}`);
      const shapeProblem = checkLineMapShape(payload["map"]);
      if (shapeProblem !== null) return `renown compile ${testCase.label}: ${shapeProblem}`;

      const pairs = (payload["map"] as Record<string, unknown>)["pairs"] as readonly (readonly [number, number])[];
      const invariantProblem = checkPairInvariants(pairs);
      if (invariantProblem !== null) return `renown compile ${testCase.label}: ${invariantProblem}`;

      const identity = isIdentityMap(pairs);
      if (testCase.expectIdentity && !identity) {
        return `renown compile ${testCase.label}: expected an identity map, got ${JSON.stringify(pairs)}`;
      }
      if (!testCase.expectIdentity && identity) {
        return `renown compile ${testCase.label}: expected a non-identity map (the markdown collapse), got an identity map`;
      }
      if (testCase.expectedPairCount !== null && pairs.length !== testCase.expectedPairCount) {
        return `renown compile ${testCase.label}: expected ${testCase.expectedPairCount} pairs (identity over the source), got ${pairs.length}`;
      }
    }

    return null;
  } catch (thrown) {
    return `checkCompileMapInvariants: ${(thrown as Error).message}`;
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

// ─── checkNotInstalledMessages: §2.1.2/.6's sanctioned dangling lines ───────

const FUTURE_VERBS: readonly (readonly [string, string])[] = [
  ["algebra", "@soverain/renown-algebra"],
  ["entities", "@soverain/renown-identity"],
  ["judge", "@soverain/renown-identity"],
  ["calibrate", "@soverain/renown-calibrate"],
  ["pool", "@soverain/renown-calibrate"],
  ["report", "@soverain/renown-calibrate"],
  ["similar", "@soverain/renown-embed"],
  ["lsp", "@soverain/renown-lsp"],
  ["mcp", "@soverain/renown-mcp"],
];

function checkDangling(label: string, result: CliResult, expected: string): string | null {
  if (result.status !== 2) return `${label}: expected exit 2, got ${result.status}`;
  if (result.stdout.length !== 0) return `${label}: expected empty stdout, got ${JSON.stringify(result.stdout.toString("utf8"))}`;
  const actual = result.stderr.toString("utf8");
  if (actual !== expected) {
    return `${label}: stderr mismatch\n  expected: ${JSON.stringify(expected)}\n  actual:   ${JSON.stringify(actual)}`;
  }
  return null;
}

export function checkNotInstalledMessages(): string | null {
  try {
    for (const [verb, pkg] of FUTURE_VERBS) {
      const result = spawnCli([verb]);
      const expected = `renown ${verb}: not yet installed (provided by ${pkg})\n`;
      const problem = checkDangling(`renown ${verb}`, result, expected);
      if (problem !== null) return problem;
    }

    const identity = spawnCli(["query", "--expand-same-as", "x", "--written", "^y"]);
    const expectedIdentity = "renown query: identity expansion requires @soverain/renown-identity (not yet installed)\n";
    return checkDangling("renown query --expand-same-as", identity, expectedIdentity);
  } catch (thrown) {
    return `checkNotInstalledMessages: ${(thrown as Error).message}`;
  }
}

// ─── checkDefaultWalkByteIdentity: §0.4.1's default-walk theorem ────────────

function normalizeIndexReport(payload: Record<string, unknown>): unknown {
  const clone = JSON.parse(JSON.stringify(payload)) as Record<string, unknown>;
  const report = clone["report"];
  if (isPlainObject(report)) delete report["corpusRoot"];
  return clone;
}

export function checkDefaultWalkByteIdentity(): string | null {
  const baseMixed = mkdtempSync(join(realpathSync(tmpdir()), "soverain-r1-walk-mixed-"));
  const baseNative = mkdtempSync(join(realpathSync(tmpdir()), "soverain-r1-walk-native-"));
  try {
    const mixedRoot = join(baseMixed, "corpus");
    buildMixedCorpusAt(mixedRoot);
    const mixedHome = join(baseMixed, "home");
    const mixedDb = join(mixedHome, "index.db");
    const mixedEnv = envWithHome(mixedHome);

    const nativeRoot = join(baseNative, "corpus");
    buildNativeOnlyCorpusAt(nativeRoot);
    const nativeHome = join(baseNative, "home");
    const nativeDb = join(nativeHome, "index.db");
    const nativeEnv = envWithHome(nativeHome);

    // No `--profiles` flag on either side: the m2 byte-identical default walk.
    const mixedIndex = spawnCli(["index", mixedRoot, "--db", mixedDb, "--json"], mixedEnv);
    const nativeIndex = spawnCli(["index", nativeRoot, "--db", nativeDb, "--json"], nativeEnv);
    if (mixedIndex.status !== nativeIndex.status) {
      return `default-walk index exit codes diverge: mixed corpus ${mixedIndex.status}, native-only corpus ${nativeIndex.status}`;
    }
    const normalizedMixed = normalizeIndexReport(parseEnvelope(mixedIndex, "default-walk index (mixed corpus)"));
    const normalizedNative = normalizeIndexReport(parseEnvelope(nativeIndex, "default-walk index (native-only corpus)"));
    if (JSON.stringify(normalizedMixed) !== JSON.stringify(normalizedNative)) {
      return (
        `default-walk index --json reports diverge (corpusRoot excluded):\n` +
        `  mixed:  ${JSON.stringify(normalizedMixed)}\n  native: ${JSON.stringify(normalizedNative)}`
      );
    }

    const mixedQuery = spawnCli(["query", "--written", "^deadpan", "--root", mixedRoot, "--db", mixedDb, "--json"], mixedEnv);
    const nativeQuery = spawnCli(["query", "--written", "^deadpan", "--root", nativeRoot, "--db", nativeDb, "--json"], nativeEnv);
    if (mixedQuery.status !== nativeQuery.status) {
      return `default-walk query exit codes diverge: mixed corpus ${mixedQuery.status}, native-only corpus ${nativeQuery.status}`;
    }
    // No absolute path ever rides a query answer (ids are corpus-relative), so
    // this is a literal byte comparison — no normalization needed.
    if (!mixedQuery.stdout.equals(nativeQuery.stdout)) {
      return (
        `default-walk query --written '^deadpan' --json output diverges between the mixed corpus's default walk ` +
        `and the native-only corpus:\n  mixed:  ${mixedQuery.stdout.toString("utf8")}\n  native: ${nativeQuery.stdout.toString("utf8")}`
      );
    }

    return null;
  } catch (thrown) {
    return `checkDefaultWalkByteIdentity: ${(thrown as Error).message}`;
  } finally {
    rmSync(baseMixed, { recursive: true, force: true });
    rmSync(baseNative, { recursive: true, force: true });
  }
}
