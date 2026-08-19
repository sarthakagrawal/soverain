/**
 * The M4 conformance invariants for `@soverain/writ-core`.
 *
 * Contract: specs/contracts/m4-interfaces.md §8.2 — snapshot determinism as a
 * fast-check property over generated small repos; membership matching the
 * kernel's `matchGlobV1` ground truth; the desks-never-grant export sweep;
 * `parseMessage ∘ renderMessage` identity; cross-repo atomicity-by-preflight.
 * Normative: authority-model-1.0.md §7 (snapshot consistency — membership is
 * read from HEAD, so two repos holding the same tree hold the same desk).
 *
 * Three habits shape everything below.
 *
 * **Checkers, not assertions.** Every entry point returns `null` when the
 * invariant holds and a counterexample string when it does not, so a
 * fast-check property can carry the failing case out through `throw` while the
 * flat suites read the same value with one `expect`. Nothing here imports
 * `bun:test`, so a counterexample is data rather than a thrown assertion.
 *
 * **Ground truth is the kernel's.** Membership is checked against
 * `matchGlobV1` from `@soverain/soverain-kernel` — glob-v1 is never
 * re-implemented (m4 §9.2). The one thing computed here is the `**`
 * *path-segment* elision that the rule layer documents (`**​/README.md` covers
 * a repo-root `README.md`), and each elision is handed straight back to
 * `matchGlobV1` as a whole pattern. That is an oracle for writ's rule layer,
 * not a second glob engine.
 *
 * **Hermetic.** Every repository built here is a fresh `mkdtemp` scratch repo
 * driven through writ's own `systemGitRunner`, which spawns git with a minimal
 * `PATH`/`HOME` environment (§1 pin 2). No suite here reads or writes the
 * development repo, `~/.renown`, or the network (§9.1).
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import fc from "fast-check";

import { matchGlobV1 } from "../../packages/soverain-kernel/src/index.ts";
import * as WRIT from "../../packages/writ-core/src/index.ts";
import {
  applyDeskCommit,
  desk,
  initLibrary,
  openLibrary,
  parseMessage,
  planDeskCommit,
  renderMessage,
  snapshotDesk,
  systemGitRunner,
  type DeskDefinition,
  type DeskSnapshot,
  type GitResult,
  type Library,
  type WritMessage,
} from "../../packages/writ-core/src/index.ts";

// ─── repo-relative locations this module reads ───────────────────────────────

const REPO_ROOT = new URL("../../", import.meta.url);
const WRIT_CORE_SRC = fileURLToPath(new URL("packages/writ-core/src/", REPO_ROOT));
const WRIT_CORE_MANIFEST = fileURLToPath(new URL("packages/writ-core/package.json", REPO_ROOT));

// ─── scratch repositories ────────────────────────────────────────────────────

interface RepoFile {
  readonly path: string;
  readonly contents: string;
}

/** Everything a generated case needs to build a repo and ask a desk about it. */
interface DeskRepoSpec {
  readonly files: readonly RepoFile[];
  readonly patterns: readonly string[];
  readonly guidance: string;
  /** Which file the governed-byte flip lands on, taken modulo the candidates. */
  readonly mutation: number;
}

/** The desk name every generated case uses — a kernel compound noun (KR004). */
const DESK_NAME = "generated-desk";

/**
 * A git call that is part of the *fixture*, not part of what is under test.
 *
 * It still goes through `systemGitRunner` rather than `spawnSync` so the
 * minimal-environment discipline of §1 pin 2 covers the scaffolding too: git
 * exports an absolute `GIT_DIR` to its hooks, and the pre-commit hook is
 * exactly where these suites run.
 */
function git(root: string, ...args: readonly string[]): GitResult {
  const result = systemGitRunner.run({ args, cwd: root });
  if (result.exitCode !== 0) {
    throw new Error(`fixture git ${args.join(" ")} failed in ${root}: ${result.stderr.trim()}`);
  }
  return result;
}

const IDENTITY: readonly string[] = [
  "-c",
  "user.name=conformance",
  "-c",
  "user.email=conformance@soverain.invalid",
  "-c",
  "commit.gpgsign=false",
];

/**
 * Commits the index at a pinned author date.
 *
 * The date is the lever the determinism property pulls: two builds of the same
 * content differ in commit identity and in nothing else, so a digest that
 * survives them is a digest of the tree rather than of the history.
 */
function commitAll(root: string, subject: string, epoch: number): void {
  git(root, ...IDENTITY, "commit", "--date", `${epoch} +0000`, "-m", subject);
}

function writeFile(root: string, file: RepoFile): void {
  const target = join(root, file.path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, file.contents, "utf8");
}

const holders: string[] = [];

/** A fresh temp directory that later gets cleaned up by `discard`. */
function holder(prefix: string): string {
  const created = mkdtempSync(join(tmpdir(), `writ-conf-${prefix}-`));
  holders.push(created);
  return created;
}

function discard(): void {
  while (holders.length > 0) {
    const created = holders.pop()!;
    try {
      rmSync(created, { recursive: true, force: true });
    } catch {
      // A scratch dir that will not go away is not a conformance failure.
    }
  }
}

/**
 * Builds a scratch library holding exactly `files`.
 *
 * `shaping` decides how the history is *made*, never what it ends at: `"once"`
 * lands every file in a single commit, `"stepwise"` lands them one at a time in
 * reverse order. Both finish with the same tree, which is the whole point.
 */
function buildRepo(
  root: string,
  files: readonly RepoFile[],
  shaping: "once" | "stepwise",
  epoch: number,
): string {
  mkdirSync(root, { recursive: true });
  const opened = initLibrary(root, systemGitRunner);
  if (!opened.ok) throw new Error(`could not init scratch library at ${root}: ${JSON.stringify(opened.errors)}`);

  if (shaping === "once") {
    for (const file of files) writeFile(root, file);
    git(root, "add", "-A");
    commitAll(root, "seed", epoch);
    return root;
  }

  [...files].reverse().forEach((file, index) => {
    writeFile(root, file);
    git(root, "add", "-A");
    commitAll(root, `seed ${index}`, epoch + index * 60);
  });
  return root;
}

function library(root: string): Library {
  const opened = openLibrary(root, systemGitRunner);
  if (!opened.ok) throw new Error(`could not open scratch library at ${root}: ${JSON.stringify(opened.errors)}`);
  return opened.library;
}

function snapshot(root: string, definition: DeskDefinition): DeskSnapshot {
  const outcome = snapshotDesk(library(root), definition);
  if (!outcome.ok) throw new Error(`snapshotDesk failed at ${root}: ${JSON.stringify(outcome.errors)}`);
  return outcome.snapshot;
}

const headOf = (root: string): string => git(root, "rev-parse", "--verify", "HEAD").stdout.trim();

// ─── the generator (§8.2 — "generated small repos") ──────────────────────────

/**
 * The candidate contents. Small on purpose: each drawn case builds two or three
 * real git repositories, and the suite runs the property at `numRuns: 10`.
 * Directory names never collide with file names, so every subset is a legal
 * tree.
 */
const CANDIDATE_FILES: readonly RepoFile[] = Object.freeze([
  Object.freeze({ path: "README.md", contents: "# root\n" }),
  Object.freeze({ path: "notes.txt", contents: "notes\n" }),
  Object.freeze({ path: "docs/README.md", contents: "# docs\n" }),
  Object.freeze({ path: "docs/guide.md", contents: "guide\n" }),
  Object.freeze({ path: "src/code.ts", contents: "export const a = 1;\n" }),
  Object.freeze({ path: "src/deep/code.ts", contents: "export const b = 2;\n" }),
]);

const FILE_BY_PATH: ReadonlyMap<string, RepoFile> = new Map(
  CANDIDATE_FILES.map((file) => [file.path, file] as const),
);

/** glob-v1 patterns spanning the segment forms writ's rule layer has to read. */
const CANDIDATE_PATTERNS: readonly string[] = Object.freeze([
  "**/README.md",
  "**/*.md",
  "*.md",
  "src/**",
  "src/*.ts",
  "docs/**/*.md",
  "**/*",
]);

/**
 * §8.2: small repo contents plus the desk patterns to ask about them. The shape
 * is module-private — the checkers below are the only consumers, and the suite
 * treats it as an opaque `unknown`.
 */
export const arbDeskRepoSpec: fc.Arbitrary<DeskRepoSpec> = fc.record({
  files: fc
    .uniqueArray(
      fc.constantFrom(...CANDIDATE_FILES.map((file) => file.path)),
      { minLength: 1, maxLength: 4 },
    )
    .map((paths) => Object.freeze(paths.map((path) => FILE_BY_PATH.get(path)!))),
  patterns: fc.uniqueArray(fc.constantFrom(...CANDIDATE_PATTERNS), { minLength: 1, maxLength: 2 }),
  guidance: fc.constantFrom("Files of desk generated-desk.", "The generated desk under test."),
  mutation: fc.nat({ max: 32 }),
});

/** Narrows the opaque `unknown` the suite hands back, or says why it cannot. */
function readSpec(value: unknown): DeskRepoSpec | string {
  const candidate = value as Partial<DeskRepoSpec> | null;
  if (candidate === null || typeof candidate !== "object") return "spec is not an object";
  if (!Array.isArray(candidate.files) || candidate.files.length === 0) return "spec carries no files";
  if (!Array.isArray(candidate.patterns) || candidate.patterns.length === 0) return "spec carries no patterns";
  if (typeof candidate.guidance !== "string") return "spec carries no guidance";
  if (typeof candidate.mutation !== "number") return "spec carries no mutation index";
  return candidate as DeskRepoSpec;
}

const describeSpec = (spec: DeskRepoSpec): string =>
  `files=[${spec.files.map((file) => file.path).join(", ")}] patterns=[${spec.patterns.join(", ")}]`;

function definitionOf(spec: DeskRepoSpec): DeskDefinition {
  return desk({ name: DESK_NAME, pattern: spec.patterns, guidance: spec.guidance });
}

// ─── §8.2 snapshot determinism ───────────────────────────────────────────────

/**
 * The M4 acceptance criterion: the same tree twice ⇒ the same
 * `DeskSnapshot.digest`; one governed byte moved ⇒ a different one.
 *
 * "The same tree twice" is built as hostilely as content allows — different
 * temp roots, different author clocks, a single seeding commit against a
 * stepwise one in reverse order — so the two repositories agree on nothing but
 * their final tree. Anything of the commit, the clock or the path that leaked
 * into the digest would show up as an inequality here.
 */
export function checkSnapshotDeterminism(spec: unknown): string | null {
  const read = readSpec(spec);
  if (typeof read === "string") return read;
  const where = describeSpec(read);

  try {
    const base = holder("determinism");
    const definition = definitionOf(read);

    const first = buildRepo(join(base, "first"), read.files, "once", 1_700_000_000);
    const second = buildRepo(join(base, "second"), read.files, "stepwise", 1_500_000_000);

    const left = snapshot(first, definition);
    const right = snapshot(second, definition);

    if (headOf(first) === headOf(second)) {
      return `${where}: the two builds share a commit id, so the property would be vacuous`;
    }
    if (left.treeRef !== right.treeRef) {
      return `${where}: identical content produced different trees (${left.treeRef} vs ${right.treeRef})`;
    }
    if (left.digest !== right.digest) {
      return (
        `${where}: same tree, different digest — ${left.digest} at ${first} vs ${right.digest} at ${second}; ` +
        `members ${JSON.stringify(left.members)} vs ${JSON.stringify(right.members)}`
      );
    }
    if (JSON.stringify(left.members) !== JSON.stringify(right.members)) {
      return `${where}: equal digests over unequal members — the digest does not cover membership`;
    }

    // One governed byte: a member's blob where the desk has members, and
    // otherwise the tree the snapshot names. Both are inputs to the digest.
    const target =
      left.members.length > 0
        ? left.members[read.mutation % left.members.length]!.path
        : read.files[read.mutation % read.files.length]!.path;
    const original = read.files.find((file) => file.path === target);
    if (original === undefined) return `${where}: member ${target} is not one of the generated files`;

    const flipped = read.files.map((file) =>
      file.path === target ? { path: file.path, contents: `${file.contents}!` } : file,
    );
    const third = buildRepo(join(base, "third"), flipped, "once", 1_700_000_000);
    const moved = snapshot(third, definition);

    if (moved.digest === left.digest) {
      return `${where}: flipping a governed byte in ${target} left the digest at ${left.digest}`;
    }
    if (left.members.length > 0 && JSON.stringify(moved.members) === JSON.stringify(left.members)) {
      return `${where}: flipping a governed byte in member ${target} left the member list unchanged`;
    }
    return null;
  } finally {
    discard();
  }
}

// ─── §8.2 membership ground truth ────────────────────────────────────────────

/**
 * Whether a track/desk pattern selects `path`, decided by the kernel.
 *
 * `matchGlobV1` is the only matcher; the recursion adds nothing to glob-v1 and
 * only enumerates the documented `**` *path-segment* elisions (a `**` segment
 * standing for zero directories), handing each whole elided pattern back to the
 * kernel. This mirrors what writ's rule layer promises without re-deriving how
 * `*`, `?`, `{…}` or `**` themselves match (m4 §9.2).
 */
function selects(pattern: string, path: string): boolean {
  if (matchGlobV1(pattern, path)) return true;
  const segments = pattern.split("/");
  for (let i = 0; i < segments.length - 1; i += 1) {
    if (segments[i] !== "**") continue;
    if (selects([...segments.slice(0, i), ...segments.slice(i + 1)].join("/"), path)) return true;
  }
  return false;
}

/**
 * §8.2: the desk's members are exactly the committed blobs the kernel's glob
 * selects — no more (the desk does not quietly widen) and no fewer (it does not
 * quietly drop a file), each carrying the blob git actually holds.
 *
 * The working tree is deliberately not consulted: membership is HEAD's blobs
 * (authority-model-1.0 §7), which is what makes the plan/apply fence in §5
 * comparable at all.
 */
export function checkMembershipGroundTruth(spec: unknown): string | null {
  const read = readSpec(spec);
  if (typeof read === "string") return read;
  const where = describeSpec(read);

  try {
    const root = buildRepo(join(holder("membership"), "repo"), read.files, "once", 1_600_000_000);
    const taken = snapshot(root, definitionOf(read));

    const expected = read.files
      .filter((file) => read.patterns.some((pattern) => selects(pattern, file.path)))
      .map((file) => file.path)
      .sort();
    const actual = taken.members.map((member) => member.path);

    if (JSON.stringify(actual) !== JSON.stringify(expected)) {
      return `${where}: members ${JSON.stringify(actual)} but matchGlobV1 selects ${JSON.stringify(expected)}`;
    }
    if (JSON.stringify([...actual].sort()) !== JSON.stringify(actual)) {
      return `${where}: members are not in path order: ${JSON.stringify(actual)}`;
    }
    for (const member of taken.members) {
      const held = git(root, "rev-parse", "--verify", `HEAD:${member.path}`).stdout.trim();
      if (held !== member.blobSha) {
        return `${where}: member ${member.path} carries ${member.blobSha} but HEAD holds ${held}`;
      }
    }
    return null;
  } finally {
    discard();
  }
}

// ─── §8.2 desks never grant ──────────────────────────────────────────────────

/**
 * The root surface of `@soverain/writ-core`, exactly as m4 §1–§5 declares it.
 *
 * Runtime names only — `export type` erases — and pinned as a set rather than a
 * prefix rule so that *adding* an export is as loud as removing one. The
 * package's own header calls this out: the seam helpers `invoke`, `captured`
 * and `issue` are shared inside the package and must stop at the boundary, and
 * `src/cli.ts` is a bin rather than API (§6).
 */
const CONTRACT_EXPORTS: readonly string[] = Object.freeze([
  // §1 git.ts
  "WritError",
  "systemGitRunner",
  "openLibrary",
  "initLibrary",
  "libraryState",
  // §2 track.ts
  "parseTrackRules",
  "planTracking",
  "applyTracking",
  "renderMessage",
  "parseMessage",
  // §3 desk.ts
  "desk",
  "deskDefinitionDigest",
  "snapshotDesk",
  "snapshotDeskAt",
  "fileAtom",
  // §4 codegen.ts
  "DESK_STORE_PATH",
  "DESKS_MODULE_PATH",
  "readDeskStore",
  "writeDeskStore",
  "upsertDesk",
  "generateDesksModule",
  // §5 cross-repo.ts
  "planDeskCommit",
  "applyDeskCommit",
  // ADR-0020 additive read/history delta
  "readBlobText",
  "stagedEntries",
  "commitPaths",
  "deskHistory",
]);

/**
 * The vocabulary a desk may never speak. A desk is a typed view over files; the
 * moment its package can say `allows` or hand back a `scope`, the M6 lift has
 * been pre-empted by a convenience export (m4 §0).
 */
const AUTHORITY_VOCABULARY = /allow|ground|grant|scope|permit|authorize|authorise/i;

/** Every `.ts` file under a directory, recursively. */
function sourceFiles(directory: string): readonly string[] {
  const found: string[] = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) found.push(...sourceFiles(path));
    else if (entry.name.endsWith(".ts")) found.push(path);
  }
  return found.sort();
}

/**
 * §8.2: the export sweep. Three independent readings of the same boundary —
 * what the module object actually carries, what the manifest declares, and what
 * the sources import — because each can erode without the others noticing.
 */
export function checkDeskNeverGrants(): string | null {
  const actual = Object.keys(WRIT as Record<string, unknown>).sort();
  const expected = [...CONTRACT_EXPORTS].sort();

  const extra = actual.filter((name) => !expected.includes(name));
  if (extra.length > 0) {
    return `writ-core's root exports ${JSON.stringify(extra)}, which the m4 contract does not declare`;
  }
  const missing = expected.filter((name) => !actual.includes(name));
  if (missing.length > 0) {
    return `writ-core's root does not export ${JSON.stringify(missing)}, which the m4 contract declares`;
  }
  const speaking = actual.filter((name) => AUTHORITY_VOCABULARY.test(name));
  if (speaking.length > 0) {
    return `writ-core's root exports authority vocabulary ${JSON.stringify(speaking)}; desks never grant (m4 §0)`;
  }

  let manifest: { dependencies?: Record<string, string>; peerDependencies?: Record<string, string> };
  try {
    manifest = JSON.parse(readFileSync(WRIT_CORE_MANIFEST, "utf8")) as typeof manifest;
  } catch (thrown) {
    return `cannot read ${WRIT_CORE_MANIFEST}: ${thrown instanceof Error ? thrown.message : String(thrown)}`;
  }
  const declared = [...Object.keys(manifest.dependencies ?? {}), ...Object.keys(manifest.peerDependencies ?? {})];
  const harknessDeps = declared.filter((name) => name.startsWith("@soverain/harkness"));
  if (harknessDeps.length > 0) {
    return `packages/writ-core/package.json declares ${JSON.stringify(harknessDeps)}; writ never depends on harkness`;
  }

  if (!existsSync(WRIT_CORE_SRC)) return `${WRIT_CORE_SRC} does not exist`;
  for (const file of sourceFiles(WRIT_CORE_SRC)) {
    const text = readFileSync(file, "utf8");
    const lines = text.split("\n");
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index]!;
      if (!/harkness/.test(line)) continue;
      // A prose mention of the boundary is the point of the boundary; only an
      // actual module edge is a violation.
      if (/\b(?:import|export|require)\b[^\n]*harkness/.test(line)) {
        return `${file}:${index + 1} imports harkness: ${line.trim()}`;
      }
    }
  }
  return null;
}

// ─── §8.2 message round-trip ─────────────────────────────────────────────────

/** Rendered bytes whose meta is not what `renderMessage` would have written. */
const NON_WRIT_MESSAGES: readonly string[] = Object.freeze([
  "",
  "fix(writ): an ordinary conventional commit\n",
  "writ(track): no meta line at all\n",
  "writ(track): a subject\n\nWrit-Meta: \n",
  'writ(desk): an unknown verb\n\nWrit-Meta: {}\n',
  'writ(track): a subject\n\nWrit-Meta: {"b":"2","a":"1"}\n',
  'writ(track): a subject\n\nWrit-Meta: { "a": "1" }\n',
  'writ(track): a subject\n\nWrit-Meta: ["a"]\n',
  'writ(track): a subject\n\nWrit-Meta: {"a":1}\n',
  'writ(track): a subject\n\nWrit-Meta: {}\ntrailing\n',
  'Writ(track): a subject\n\nWrit-Meta: {}\n',
]);

const ROUND_TRIP_MESSAGES: readonly WritMessage[] = [
  { verb: "track", subject: "track desk readmes", meta: {} },
  {
    verb: "desk-commit",
    subject: "land the readmes desk",
    meta: { writId: "a".repeat(64), desk: "readmes", definitionDigest: "b".repeat(64) },
  },
  // Deliberately unsorted keys, and values carrying every byte the encoding has
  // to survive: a quote, a backslash, a newline, a non-ASCII code point.
  {
    verb: "desk-commit",
    subject: 'quotes " and \\ backslash and ✓',
    meta: { zeta: "last", alpha: 'a "quoted" value', middle: "line\nbreak", "ω": "non-ascii key" },
  },
  { verb: "track", subject: "x".repeat(72), meta: { empty: "" } },
];

/**
 * §8.2: `parseMessage ∘ renderMessage` is the identity, non-writ text is
 * `null`, and the meta line is canonical — sorted keys, no insignificant
 * whitespace — so that bytes which merely *decode* to the same object but were
 * not written by `renderMessage` are refused rather than accepted.
 */
export function checkMessageRoundTrip(): string | null {
  for (const message of ROUND_TRIP_MESSAGES) {
    let rendered: string;
    try {
      rendered = renderMessage(message);
    } catch (thrown) {
      return `renderMessage threw on ${JSON.stringify(message)}: ${thrown instanceof Error ? thrown.message : String(thrown)}`;
    }
    if (/\n[^\n]/.test(rendered.slice(rendered.indexOf("Writ-Meta:")))) {
      return `renderMessage put more than one line after Writ-Meta: ${JSON.stringify(rendered)}`;
    }

    const parsed = parseMessage(rendered);
    if (parsed === null) return `parseMessage rejected its own rendering: ${JSON.stringify(rendered)}`;
    if (parsed.verb !== message.verb) return `verb ${parsed.verb} !== ${message.verb}`;
    if (parsed.subject !== message.subject) {
      return `subject ${JSON.stringify(parsed.subject)} !== ${JSON.stringify(message.subject)}`;
    }
    if (JSON.stringify(parsed.meta) !== JSON.stringify(sorted(message.meta))) {
      return `meta ${JSON.stringify(parsed.meta)} !== ${JSON.stringify(sorted(message.meta))}`;
    }

    // Canonical ordering, read off the bytes rather than the decoded object:
    // sorted keys, `JSON.stringify` escaping, no insignificant whitespace.
    const metaText = rendered.slice(rendered.indexOf("Writ-Meta: ") + "Writ-Meta: ".length, rendered.length - 1);
    const canonical = `{${Object.keys(message.meta)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${JSON.stringify(message.meta[key])}`)
      .join(",")}}`;
    if (metaText !== canonical) {
      return `Writ-Meta is ${metaText}, not the canonical ${canonical}`;
    }
    if (parseMessage(rendered.slice(0, -1)) !== null) {
      return `parseMessage accepted a message missing its trailing newline: ${JSON.stringify(rendered)}`;
    }
  }

  for (const text of NON_WRIT_MESSAGES) {
    const parsed = parseMessage(text);
    if (parsed !== null) {
      return `parseMessage accepted a non-writ message ${JSON.stringify(text)} as ${JSON.stringify(parsed)}`;
    }
  }

  // Programmer misuse throws rather than returning a message (§0 error style).
  try {
    renderMessage({ verb: "grant" as WritMessage["verb"], subject: "nope", meta: {} });
    return "renderMessage accepted an unknown verb";
  } catch {
    // expected
  }
  return null;
}

function sorted(meta: Readonly<Record<string, string>>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of Object.keys(meta).sort()) out[key] = meta[key]!;
  return out;
}

// ─── §8.2 cross-repo atomicity by preflight ──────────────────────────────────

const LANDING_FILES: readonly RepoFile[] = Object.freeze([
  Object.freeze({ path: "README.md", contents: "# landing\n" }),
  Object.freeze({ path: "docs/README.md", contents: "# nested\n" }),
  Object.freeze({ path: "src/code.ts", contents: "export const a = 1;\n" }),
]);

const readmesDesk = (): DeskDefinition =>
  desk({ name: "readmes", pattern: "**/README.md", guidance: "Files of desk readmes." });

const commitCount = (root: string): number => Number(git(root, "rev-list", "--count", "HEAD").stdout.trim());

/**
 * §8.2, both halves of atomicity-by-preflight.
 *
 * *Preflight* is the only place writ is atomic, and that is deliberate: a
 * refusal costs nothing, so a dirty repo anywhere in the landing must stop the
 * whole thing before a single commit exists. Once applying has begun there is
 * no rollback — a repo that goes stale mid-landing leaves the earlier repos
 * committed, the later ones untouched, and `complete: false` saying so. The
 * check therefore proves *zero* commits in the first case and *exactly the
 * earlier* commits in the second.
 */
export function checkCrossRepoAtomicity(): string | null {
  try {
    const dirty = checkDirtyPreflight();
    if (dirty !== null) return dirty;
    return checkStaleFence();
  } finally {
    discard();
  }
}

/** A dirty second repo ⇒ WR005 naming it, and zero commits anywhere. */
function checkDirtyPreflight(): string | null {
  const base = holder("preflight");
  const first = buildRepo(join(base, "r1"), LANDING_FILES, "once", 1_710_000_000);
  const second = buildRepo(join(base, "r2"), LANDING_FILES, "once", 1_710_000_000);

  const before = [first, second].map((root) => ({ root, head: headOf(root), commits: commitCount(root) }));
  writeFileSync(join(second, "README.md"), "# dirtied in the working tree\n", "utf8");

  const planned = planDeskCommit([{ root: first }, { root: second }], readmesDesk(), systemGitRunner);
  if (planned.ok) return `planDeskCommit accepted a dirty worktree at ${second}`;
  if (!planned.errors.some((rejected) => rejected.code === "WR005")) {
    return `a dirty worktree produced ${JSON.stringify(planned.errors.map((e) => e.code))} rather than WR005`;
  }
  if (!planned.errors.some((rejected) => rejected.message.includes(second))) {
    return `the WR005 refusal does not name the dirty repo ${second}`;
  }

  for (const state of before) {
    if (headOf(state.root) !== state.head) return `preflight moved HEAD at ${state.root}`;
    if (commitCount(state.root) !== state.commits) {
      return `preflight added a commit at ${state.root} (${state.commits} → ${commitCount(state.root)})`;
    }
    if (existsSync(join(state.root, WRIT.DESK_STORE_PATH))) {
      return `preflight wrote ${WRIT.DESK_STORE_PATH} into ${state.root}`;
    }
  }
  return null;
}

/**
 * A snapshot that goes stale between plan and apply ⇒ that repo `failed`, the
 * one after it `skipped`, the one before it committed, `complete: false`.
 */
function checkStaleFence(): string | null {
  const base = holder("fence");
  const roots = ["r1", "r2", "r3"].map((name) => buildRepo(join(base, name), LANDING_FILES, "once", 1_720_000_000));
  const [first, second, third] = roots as [string, string, string];
  const before = roots.map((root) => ({ root, head: headOf(root), commits: commitCount(root) }));

  const planned = planDeskCommit(
    roots.map((root) => ({ root })),
    readmesDesk(),
    systemGitRunner,
  );
  if (!planned.ok) return `planDeskCommit refused three clean repos: ${JSON.stringify(planned.errors)}`;
  if (JSON.stringify(planned.plan.repos.map((repo) => repo.root)) !== JSON.stringify(roots)) {
    return `plan order ${JSON.stringify(planned.plan.repos.map((r) => r.root))} is not sorted-root order`;
  }

  // The injection: the middle repo's desk moves after it was planned, exactly
  // the race the §5 pin 3 fence exists to catch.
  writeFile(second, { path: "extra/README.md", contents: "# arrived after the plan\n" });
  git(second, "add", "-A");
  commitAll(second, "a member arrives after the plan", 1_720_000_100);

  const applied = applyDeskCommit(planned.plan, "land the readmes desk", systemGitRunner);
  if (applied.ok) return "applyDeskCommit reported success over a stale repo";
  const report = applied.report;
  if (report === null) return "applyDeskCommit returned no report for a partial landing";
  if (report.complete) return "a partial landing reported complete: true";
  if (report.writId !== planned.plan.writId) return "the report carries a different writId than the plan";

  const status = new Map(report.results.map((entry) => [entry.root, entry] as const));
  const expected: readonly [string, string][] = [
    [first, "committed"],
    [second, "failed"],
    [third, "skipped"],
  ];
  for (const [root, want] of expected) {
    const entry = status.get(root);
    if (entry === undefined) return `the report says nothing about ${root}`;
    if (entry.status !== want) return `${root} is ${entry.status}, expected ${want}`;
  }
  if (status.get(first)!.commitId === null) return `${first} is committed without a commit id`;
  if (status.get(second)!.commitId !== null) return `${second} failed but carries a commit id`;
  if (!status.get(second)!.detail.includes("WR006")) {
    return `the stale repo's detail does not name WR006: ${status.get(second)!.detail}`;
  }
  if (!applied.errors.some((rejected) => rejected.code === "WR006")) {
    return `a stale snapshot produced ${JSON.stringify(applied.errors.map((e) => e.code))} without WR006`;
  }
  if (!applied.errors.some((rejected) => rejected.code === "WR008")) {
    return `a partial landing produced ${JSON.stringify(applied.errors.map((e) => e.code))} without WR008`;
  }

  // The earlier repo is committed *and complete*: both writ paths, nothing else.
  const [firstBefore, , thirdBefore] = before as [
    { root: string; head: string; commits: number },
    unknown,
    { root: string; head: string; commits: number },
  ];
  if (headOf(first) === firstBefore.head) return `${first} reports committed but HEAD did not move`;
  if (commitCount(first) !== firstBefore.commits + 1) return `${first} gained more than one commit`;
  const landed = git(first, "show", "--name-only", "--format=", "HEAD").stdout.trim().split("\n").sort();
  if (JSON.stringify(landed) !== JSON.stringify([WRIT.DESK_STORE_PATH, WRIT.DESKS_MODULE_PATH])) {
    return `${first} landed ${JSON.stringify(landed)} rather than exactly the two writ paths`;
  }
  const message = parseMessage(git(first, "log", "-1", "--format=%B", "HEAD").stdout.replace(/\n+$/, "\n"));
  if (message === null) return `${first}'s landing commit is not a structured writ message`;
  if (message.meta["writId"] !== planned.plan.writId) {
    return `${first}'s landing commit names writId ${message.meta["writId"]}, not ${planned.plan.writId}`;
  }

  // The skipped repo was never opened for writing.
  if (headOf(third) !== thirdBefore.head) return `${third} was skipped but HEAD moved`;
  if (existsSync(join(third, WRIT.DESK_STORE_PATH))) {
    return `${third} was skipped but ${WRIT.DESK_STORE_PATH} was written into it`;
  }
  // The stale repo is refused *before* the write, so it acquires nothing either.
  if (existsSync(join(second, WRIT.DESK_STORE_PATH))) {
    return `${second} failed the fence but ${WRIT.DESK_STORE_PATH} was written into it`;
  }
  return null;
}
