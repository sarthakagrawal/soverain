/**
 * `fleet writer` — the single-file writer's undo.
 *
 * {<`deskHistory` serves a single file's history on main once the desk it is
 * given is scoped to that one exact path: `desk({ pattern: <path> })` with no
 * glob wildcard matches only that path (proven in-tree by
 * `packages/writ-core/test/codegen.test.ts`'s `pattern: "README.md"`), and
 * `products/reckon/src/history.ts`'s `completionHistory` already reads a rag
 * off every version of one record this exact way — desk history, filter
 * `entry.changes` to one path, `readBlobText` the survivor. This module
 * follows that validated pattern rather than shelling out to `git log`
 * directly. ^decision ^deskhistory-suffices>}
 *
 * {<The desk's own `name` is the constant `"writer-target"`, never derived
 * from the file path: a desk name must be a kernel `CompoundNoun`
 * (lowercase-letter segments, digits in their own segment), which an
 * arbitrary repository path — dots, slashes, mixed digit runs — will not
 * generally satisfy, and nothing about desk HISTORY depends on the name once
 * `pattern` alone decides membership. One constant name sidesteps a whole
 * class of path-to-noun escaping bugs for free. ^decision ^desk-name>}
 *
 * {<`<file>` is read as repository-relative when given as a relative path,
 * and made repository-relative (refused if it escapes) when given as
 * absolute — never resolved against the CURRENT WORKING DIRECTORY. A
 * cwd-relative reading would make the same invocation mean different things
 * from different shells, which breaks the byte-identical-replay contract
 * this verb otherwise honours (its output is a pure function of repository
 * history plus the cursor file, never of process state). ^decision
 * ^path-contract>}
 *
 * {<Completion is read from the FIRST sequence in document order (sorted by
 * source span, not graph/insertion order, though today they coincide) that
 * carries a `^completion[x]` rag with a SCALAR modifier — an interval, set,
 * or bare name with no modifier is not a completion reading and the scan
 * continues past it. A version whose text fails to parse, or that carries no
 * such rag at all, has `completion: null` and is simply invisible to `open
 * --completion`; it is never guessed at (the same discipline reckon's
 * `completionHistory` documents for its own unparseable versions).
 * ^decision ^completion-read>}
 *
 * {<`open`, `rewind` and `forward` all move a CURSOR FILE stored beside the
 * repository — `<parent-of-repo>/.<repo-basename>.writer-cursor/<hash>.json`
 * — never inside it: the plan is explicit that undo state must never enter
 * the user's own history, and a file under the repo root risks exactly that
 * (an untracked file a later `git add -A` sweeps in, or one the desk pattern
 * could even match). `list` only READS the cursor, never writes it.
 * ^invariant ^cursor-outside-history>}
 *
 * {<Index 0 is always the NEWEST version (matching `deskHistory`'s own
 * newest-first order and `git log`/`HEAD~n` intuition): `rewind n` moves the
 * cursor to a LARGER index (further into the past), `forward n` to a smaller
 * one, both clamped to the version list's bounds rather than erroring at the
 * edge. ^decision ^cursor-direction>}
 *
 * {<A version whose desk-history change is a deletion (`afterBlobSha: null`)
 * is dropped from the navigable list entirely — there is no content to open,
 * rewind to, or read a completion from. If the target path was ever deleted
 * and re-created, only the surviving (non-deletion) commits are versions;
 * this is a narrower guarantee than "every commit that touched the path" and
 * is stated here so it is not mistaken for the latter. ^decision ^deletions>}
 */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, basename, isAbsolute, join, relative, resolve, sep } from "node:path";
import { parseArgs } from "node:util";
import {
  desk,
  deskHistory,
  openLibrary,
  readBlobText,
  systemGitRunner,
  type DeskDefinition,
  type GitResult,
  type GitRunner,
  type Library,
} from "../../packages/writ-core/src/index.ts";
import {
  markdownProfile,
  parseDocument,
  parseRagLexeme,
  profileForPath,
  type DocumentId,
  type SourceSpan,
} from "../../packages/renown-core/src/index.ts";
import { stableJson } from "./util.ts";

const USAGE =
  "fleet writer <file> --repo <path> list|rewind <n>|forward <n>|open --completion <x> [--json]\n" +
  "  list                 every version of <file>, newest first, with its completion\n" +
  "  rewind <n>            move the cursor <n> versions into the past (default 1)\n" +
  "  forward <n>           move the cursor <n> versions toward the present (default 1)\n" +
  "  open --completion <x> the latest version whose completion is at least <x>\n" +
  "  --repo <path>          the file's repository (required)\n" +
  "  --json                 machine-readable output\n";

// ─── path and repo resolution ───────────────────────────────────────────────

function normalizeSlashes(path: string): string {
  return path.split(sep).join("/");
}

/** The public-surface equivalent of writ-core's own internal `invoke`/`captured` seam (see galley.ts). */
function runGit(runner: GitRunner, cwd: string, args: readonly string[]): GitResult {
  return runner.run({ args: Object.freeze([...args]), cwd });
}

function captured(result: GitResult): string {
  const stderr = result.stderr.trim();
  return stderr === "" ? `exit ${String(result.exitCode)}` : `exit ${String(result.exitCode)}: ${stderr}`;
}

export function repoRelativePath(repoRoot: string, file: string): string {
  if (isAbsolute(file)) {
    const rel = normalizeSlashes(relative(repoRoot, resolve(file)));
    if (rel === ".." || rel.startsWith("../")) {
      throw new Error(`${file} is not inside repository ${repoRoot}`);
    }
    return rel;
  }
  return normalizeSlashes(file.replace(/^(\.\/)+/, ""));
}

function openRepo(repoPath: string): Library {
  const opened = openLibrary(repoPath, systemGitRunner);
  if (!opened.ok) {
    throw new Error(`${repoPath} is not a git repository (pass --repo): ${opened.errors.map((issue) => issue.message).join("; ")}`);
  }
  return opened.library;
}

function resolveTopLevel(repoPath: string): string {
  const library = openRepo(repoPath);
  const top = runGit(library.runner, library.root, ["rev-parse", "--show-toplevel"]);
  if (top.exitCode !== 0) throw new Error(`git rev-parse --show-toplevel failed: ${captured(top)}`);
  return top.stdout.trim();
}

// ─── versions ────────────────────────────────────────────────────────────

export interface WriterVersion {
  readonly index: number; // 0 = newest
  readonly commitId: string;
  readonly authoredAt: string;
  readonly subject: string;
  readonly blobSha: string;
  readonly completion: number | null;
}

function targetDesk(relPath: string): DeskDefinition {
  return desk({ name: "writer-target", pattern: relPath, guidance: "The single file the writer verb is undoing through." });
}

/** The first document-order sequence carrying a scalar `^completion[x]` rag, or null. */
export function completionOf(text: string, relPath: string): number | null {
  const profile = profileForPath(relPath) ?? markdownProfile;
  const outcome = parseDocument(text, { documentId: relPath as DocumentId, profile });
  if (!outcome.ok) return null;
  const { graph } = outcome;

  const ordered = [...graph.sequences.values()]
    .filter((record): record is typeof record & { span: SourceSpan } => record.span !== null)
    .sort((a, b) => a.span.startByte - b.span.startByte);

  for (const record of ordered) {
    const [, , ragIds] = record.sequence;
    for (const ragId of ragIds) {
      const ragRecord = graph.sequences.get(ragId);
      if (ragRecord === undefined) continue;
      const parsed = parseRagLexeme(ragRecord.sequence[1]);
      if (parsed !== null && parsed.name === "completion" && parsed.modifier !== null && parsed.modifier.kind === "scalar") {
        const value = Number(parsed.modifier.value);
        if (Number.isFinite(value)) return value;
      }
    }
  }
  return null;
}

/** Newest first, matching `deskHistory`'s own order — index 0 is the current version. */
export function readVersions(library: Library, relPath: string): readonly WriterVersion[] {
  const history = deskHistory(library, targetDesk(relPath), 10_000);
  if (!history.ok) {
    const first = history.errors[0];
    throw new Error(`could not read history of ${relPath}${first === undefined ? "" : `: ${first.code} ${first.message}`}`);
  }
  const versions: WriterVersion[] = [];
  for (const entry of history.entries) {
    const change = entry.changes.find((candidate) => candidate.path === relPath);
    if (change === undefined || change.afterBlobSha === null) continue; // a deletion: no content to version
    const blob = readBlobText(library, change.afterBlobSha);
    versions.push(
      Object.freeze({
        index: versions.length,
        commitId: entry.commitId,
        authoredAt: entry.authoredAt,
        subject: entry.subject,
        blobSha: change.afterBlobSha,
        completion: blob.ok ? completionOf(blob.text, relPath) : null,
      }),
    );
  }
  return Object.freeze(versions);
}

// ─── the cursor file, beside the repository ─────────────────────────────

interface CursorFile {
  readonly schemaVersion: "writer-cursor@1";
  readonly repo: string;
  readonly path: string;
  readonly index: number;
  readonly commitId: string;
}

function cursorPath(repoRoot: string, relPath: string): string {
  const key = createHash("sha256").update(relPath, "utf8").digest("hex").slice(0, 16);
  return join(dirname(repoRoot), `.${basename(repoRoot)}.writer-cursor`, `${key}.json`);
}

function readCursor(repoRoot: string, relPath: string): number | null {
  try {
    const parsed = JSON.parse(readFileSync(cursorPath(repoRoot, relPath), "utf8")) as Partial<CursorFile>;
    return typeof parsed.index === "number" && Number.isInteger(parsed.index) ? parsed.index : null;
  } catch {
    return null;
  }
}

function writeCursor(repoRoot: string, relPath: string, version: WriterVersion): void {
  const target = cursorPath(repoRoot, relPath);
  mkdirSync(dirname(target), { recursive: true, mode: 0o700 });
  const record: CursorFile = { schemaVersion: "writer-cursor@1", repo: repoRoot, path: relPath, index: version.index, commitId: version.commitId };
  writeFileSync(target, `${JSON.stringify(record, null, 2)}\n`, "utf8");
}

// ─── rendering ───────────────────────────────────────────────────────────

function renderVersionTable(versions: readonly WriterVersion[], cursorIndex: number | null): string {
  const headers = ["", "INDEX", "COMMIT", "DATE", "COMPLETION", "SUBJECT"];
  const lines = versions.map((version) => [
    version.index === cursorIndex ? "*" : "",
    String(version.index),
    version.commitId.slice(0, 12),
    version.authoredAt,
    version.completion === null ? "-" : version.completion.toFixed(2),
    version.subject,
  ]);
  const widths = headers.map((header, column) => Math.max(header.length, ...lines.map((line) => (line[column] ?? "").length)));
  const renderRow = (cells: readonly string[]): string => cells.map((cell, column) => cell.padEnd(widths[column] ?? 0)).join("  ").trimEnd();
  return `${[renderRow(headers), ...lines.map(renderRow)].join("\n")}\n`;
}

function printVersion(library: Library, version: WriterVersion, total: number, json: boolean): number {
  const blob = readBlobText(library, version.blobSha);
  if (!blob.ok) {
    process.stderr.write(`fleet writer: could not read blob ${version.blobSha}: ${blob.errors.map((issue) => issue.message).join("; ")}\n`);
    return 1;
  }
  if (json) {
    process.stdout.write(stableJson({ ...version, total, content: blob.text }));
    return 0;
  }
  const completionText = version.completion === null ? "(none)" : version.completion.toFixed(2);
  process.stdout.write(
    `version ${String(version.index + 1)} of ${String(total)} — commit ${version.commitId.slice(0, 12)} — ${version.authoredAt} — completion ${completionText} — ${JSON.stringify(version.subject)}\n----\n`,
  );
  process.stdout.write(blob.text);
  if (!blob.text.endsWith("\n")) process.stdout.write("\n");
  return 0;
}

// ─── the verb ────────────────────────────────────────────────────────────

export async function run(argv: readonly string[]): Promise<number> {
  const parsed = parseArgs({
    args: [...argv],
    allowPositionals: true,
    strict: true,
    options: {
      repo: { type: "string" },
      completion: { type: "string" },
      json: { type: "boolean", default: false },
      help: { type: "boolean", default: false },
    },
  });
  if (parsed.values.help) {
    process.stdout.write(USAGE);
    return 0;
  }

  const [filePositional, subcommand, amountPositional] = parsed.positionals;
  if (filePositional === undefined || subcommand === undefined) {
    process.stderr.write(USAGE);
    return 2;
  }
  if (parsed.values.repo === undefined) {
    process.stderr.write(`fleet writer requires --repo <path>.\n${USAGE}`);
    return 2;
  }
  const json = parsed.values.json === true;

  try {
    const repoRoot = resolveTopLevel(resolve(parsed.values.repo));
    const relPath = repoRelativePath(repoRoot, filePositional);
    const library = openRepo(repoRoot);
    const versions = readVersions(library, relPath);

    switch (subcommand) {
      case "list": {
        const cursorIndex = readCursor(repoRoot, relPath);
        if (json) {
          process.stdout.write(stableJson({ path: relPath, cursorIndex, versions }));
          return 0;
        }
        process.stdout.write(
          versions.length === 0 ? `${relPath} has no versions.\n` : renderVersionTable(versions, cursorIndex),
        );
        return 0;
      }

      case "open": {
        const thresholdText = parsed.values.completion;
        if (thresholdText === undefined) {
          process.stderr.write(`fleet writer open requires --completion <x>.\n${USAGE}`);
          return 2;
        }
        const threshold = Number(thresholdText);
        if (!Number.isFinite(threshold)) {
          process.stderr.write(`--completion must be a number, got ${JSON.stringify(thresholdText)}\n`);
          return 2;
        }
        const found = versions.find((version) => version.completion !== null && version.completion >= threshold);
        if (found === undefined) {
          process.stderr.write(`fleet writer: no version of ${relPath} has completion >= ${String(threshold)}.\n`);
          return 1;
        }
        writeCursor(repoRoot, relPath, found);
        return printVersion(library, found, versions.length, json);
      }

      case "rewind":
      case "forward": {
        if (versions.length === 0) {
          process.stderr.write(`fleet writer: ${relPath} has no versions.\n`);
          return 1;
        }
        const amount = amountPositional === undefined ? 1 : Number(amountPositional);
        if (!Number.isInteger(amount) || amount < 0) {
          process.stderr.write(`fleet writer ${subcommand} <n> requires a non-negative integer, got ${JSON.stringify(amountPositional)}\n`);
          return 2;
        }
        const current = readCursor(repoRoot, relPath) ?? 0;
        const delta = subcommand === "rewind" ? amount : -amount;
        const targetIndex = Math.min(versions.length - 1, Math.max(0, current + delta));
        const version = versions[targetIndex];
        if (version === undefined) {
          process.stderr.write("fleet writer: no such version.\n");
          return 1;
        }
        writeCursor(repoRoot, relPath, version);
        return printVersion(library, version, versions.length, json);
      }

      default:
        process.stderr.write(`fleet writer: unknown subcommand ${JSON.stringify(subcommand)}.\n${USAGE}`);
        return 2;
    }
  } catch (thrown) {
    process.stderr.write(`fleet writer: ${thrown instanceof Error ? thrown.message : String(thrown)}\n`);
    return 2;
  }
}
