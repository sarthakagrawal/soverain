/**
 * Desks as kernel Books, and their deterministic snapshots.
 *
 * Contract: specs/contracts/m4-interfaces.rn §3 — a desk *is* a kernel Book
 * (kernel-1.0 §5.2: Desk requires a Book), its name doubling as the Book atom's
 * compound noun; `pattern` sugar compiling to `glob("resource", p)` or an
 * order-preserving `any(glob(…))`; rules restricted to the scalar field
 * `resource` in M4; membership read from HEAD rather than the working tree
 * (authority-model-1.0 §7 snapshot consistency); the pinned `fileAtom`
 * embedding (§3.2); and the content-addressed snapshot digest (§3.3) —
 * plus §7 (WR004).
 *
 * Two things this module deliberately does *not* do. It never grants: a
 * `DeskDefinition` and a `DeskSnapshot` carry no authority vocabulary, and
 * lifting a snapshot into a resource rule is `soverain-lifts`' named job (M6).
 * And it never re-implements glob or rule evaluation: membership is decided by
 * the kernel's `evaluateForm`, and every git effect flows through
 * `library.runner` (§0 purity).
 */
import { createHash } from "node:crypto";
import {
  KernelError,
  any as anyRule,
  book as bookForm,
  encodeFormExprCanonical,
  evaluateForm,
  glob,
  type Book,
  type CompoundNoun,
  type FormExpr,
  type Rule,
  type ScalarField,
  type WorkAtom,
} from "@soverain/soverain-kernel";
import { WritError, captured, invoke, issue, type Library, type WrIssue } from "./git.js";
import { projectGitHistory, type AdoptedCommit } from "./git-bridge.js";
import { MemoryShelf } from "./shelf.js";

// ─── §3.1 construction ───────────────────────────────────────────────────────

/** kernel-1.0 §5.2: a desk is exactly a Book, nothing beside it. */
export interface DeskDefinition {
  readonly name: string;
  readonly book: Book;
}

export interface DeskInput {
  readonly name: string;
  readonly pattern?: string | readonly string[];
  readonly rule?: Rule;
  readonly guidance: string;
}

/** In M4 a desk may speak about the resource field and nothing else (§3 pin 1). */
const DESK_FIELD: ScalarField = "resource";

/**
 * Returns the reason the rule tree is not a legal M4 desk rule, or `null`.
 *
 * Label and evidence Books arrive with later milestones, so a `has` rule — the
 * only way to reach a set field — is out of range here just as surely as an
 * `eq` on `operation` is.
 */
function deskRuleViolation(rule: unknown, path: string): string | null {
  if (rule === null || typeof rule !== "object" || Array.isArray(rule)) {
    return `desk rule at ${path} is not a rule object`;
  }
  const node = rule as Record<string, unknown>;
  switch (node["op"]) {
    case "always":
    case "never":
      return null;
    case "eq":
    case "in":
    case "glob":
    case "prefix":
    case "has":
      return node["field"] === DESK_FIELD
        ? null
        : `desk rule at ${path} references ${JSON.stringify(node["field"])}; only ${JSON.stringify(DESK_FIELD)} is available in M4`;
    case "all":
    case "any": {
      const rules = node["rules"];
      if (!Array.isArray(rules)) return `desk rule at ${path} has no operand list`;
      for (let index = 0; index < rules.length; index += 1) {
        const violation = deskRuleViolation(rules[index], `${path}.rules[${index}]`);
        if (violation !== null) return violation;
      }
      return null;
    }
    case "not":
      return deskRuleViolation(node["rule"], `${path}.rule`);
    default:
      return `desk rule at ${path} has unknown op ${JSON.stringify(node["op"])}`;
  }
}

/** `pattern` sugar: one glob, or an order-preserving `any` over the list (§3 pin 1). */
function ruleFromPatterns(pattern: string | readonly string[]): Rule {
  const patterns = typeof pattern === "string" ? [pattern] : [...pattern];
  if (patterns.length === 0) {
    throw new WritError("WR004", "desk pattern list is empty; give at least one glob-v1 pattern");
  }
  const globs = patterns.map((candidate) => {
    if (typeof candidate !== "string") {
      throw new WritError("WR004", `desk pattern must be a string, got ${typeof candidate}`);
    }
    try {
      // glob-v1 is validated and matched by the kernel, never here (m4 §9.2).
      return glob(DESK_FIELD, candidate);
    } catch (thrown) {
      throw new WritError(
        "WR004",
        thrown instanceof KernelError
          ? `invalid desk pattern (${thrown.code}): ${thrown.message}`
          : `invalid desk pattern: ${String(thrown)}`,
      );
    }
  });
  return globs.length === 1 ? globs[0]! : anyRule(...globs);
}

/**
 * Exactly one of `pattern` | `rule`; a name in the kernel compound-noun grammar
 * that doubles as the Book atom's noun; non-empty guidance. Every violation —
 * including the kernel's own KR004 (bad noun) and KR005 (empty guidance) —
 * surfaces as WR004 (§7).
 */
export function desk(input: DeskInput): DeskDefinition {
  if (input === null || typeof input !== "object") {
    throw new WritError("WR004", "desk input must be an object");
  }
  const hasPattern = input.pattern !== undefined;
  const hasRule = input.rule !== undefined;
  if (hasPattern === hasRule) {
    throw new WritError(
      "WR004",
      hasPattern
        ? "desk takes exactly one of pattern or rule, not both"
        : "desk takes exactly one of pattern or rule, and neither was given",
    );
  }

  const rule = hasPattern ? ruleFromPatterns(input.pattern!) : input.rule!;
  const violation = deskRuleViolation(rule, "rule");
  if (violation !== null) throw new WritError("WR004", violation);

  let book: Book;
  try {
    book = bookForm({ noun: input.name as CompoundNoun, rule, guidance: input.guidance });
  } catch (thrown) {
    throw new WritError(
      "WR004",
      thrown instanceof KernelError ? `invalid desk (${thrown.code}): ${thrown.message}` : `invalid desk: ${String(thrown)}`,
    );
  }
  return Object.freeze({ name: input.name, book });
}

const sha256Hex = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex");

/** The definition's identity: sha256 of the kernel's canonical Book encoding. */
export function deskDefinitionDigest(definition: DeskDefinition): string {
  return sha256Hex(encodeFormExprCanonical(definition.book));
}

// ─── §3.2 the pinned embedding ───────────────────────────────────────────────

/**
 * How a committed blob appears to the kernel — pinned field for field by §3.2.
 * `before: null` with `after: blobSha` reads the file as brought into being at
 * this tree; labels and evidence are empty because git alone knows nothing else
 * about it.
 */
export function fileAtom(path: string, blobSha: string): WorkAtom {
  return Object.freeze({
    id: `file:${path}`,
    process: "writ",
    resource: path,
    operation: "exists",
    method: "git",
    before: null,
    after: blobSha,
    labels: new Set<string>(),
    evidence: new Set<string>(),
  }) as unknown as WorkAtom;
}

// ─── membership ──────────────────────────────────────────────────────────────

/**
 * The `**` *path segment* reading, shared with `track.ts`: `**` between
 * separators stands for zero or more directories, so `**​/README.md` covers a
 * repo-root `README.md` as well as `docs/README.md`. glob-v1 itself is left
 * exactly as the kernel defines it — each elision is a whole pattern handed
 * straight back to `matchGlobV1` through an ordinary `glob` rule.
 */
function patternVariants(pattern: string): readonly string[] {
  const variants: string[] = [];
  const seen = new Set<string>();
  const walk = (candidate: string): void => {
    if (seen.has(candidate)) return;
    seen.add(candidate);
    variants.push(candidate);
    const segments = candidate.split("/");
    for (let i = 0; i < segments.length - 1; i += 1) {
      if (segments[i] !== "**") continue;
      walk([...segments.slice(0, i), ...segments.slice(i + 1)].join("/"));
    }
  };
  walk(pattern);
  return variants;
}

function expandRule(rule: Rule): Rule {
  switch (rule.op) {
    case "glob": {
      const variants = patternVariants(rule.pattern);
      if (variants.length === 1) return rule;
      return anyRule(...variants.map((pattern) => glob(rule.field, pattern)));
    }
    case "all":
    case "any":
      return Object.freeze({ op: rule.op, rules: Object.freeze(rule.rules.map(expandRule)) });
    case "not":
      return Object.freeze({ op: "not", rule: expandRule(rule.rule) });
    default:
      return rule;
  }
}

/**
 * The definition's Book with its glob patterns' segment elisions made explicit.
 * The desk's own Book is never rewritten — `definitionDigest` still hashes the
 * rule as authored; this expansion exists only so the kernel decides membership
 * under the same reading of `**` that track rules use.
 */
function membershipForm(book: Book): FormExpr {
  const expand = (expr: FormExpr): FormExpr => {
    switch (expr.op) {
      case "atom":
        return Object.freeze({
          op: "atom",
          value: Object.freeze({ ...expr.value, rule: expandRule(expr.value.rule) }),
        });
      case "all":
      case "any":
        return Object.freeze({ op: expr.op, forms: Object.freeze(expr.forms.map(expand)) });
      case "not":
        return Object.freeze({ op: "not", form: expand(expr.form) });
    }
  };
  return expand(book);
}

// ─── §3.2/§3.3 snapshots ─────────────────────────────────────────────────────

export interface DeskMember {
  readonly path: string;
  readonly blobSha: string;
}

export interface DeskSnapshot {
  readonly schemaVersion: "writ/snapshot@1";
  readonly desk: string;
  readonly definitionDigest: string;
  readonly treeRef: string;
  readonly members: readonly DeskMember[];
  readonly digest: string;
}

export type SnapshotOutcome =
  | { readonly ok: true; readonly snapshot: DeskSnapshot }
  | { readonly ok: false; readonly errors: readonly WrIssue[] };

const SCHEMA_VERSION = "writ/snapshot@1" as const;

/** An unborn HEAD is a legal, empty desk rather than an error (§3 pin 2). */
const UNBORN = "unborn";

/**
 * Canonical JSON (§3.3): keys sorted recursively, `JSON.stringify` escaping,
 * no insignificant whitespace, a single line.
 */
function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry)}`);
    return `{${entries.join(",")}}`;
  }
  return JSON.stringify(value);
}

/** `<mode> <type> <object>\t<path>`, NUL-terminated so paths arrive unquoted. */
function parseLsTree(stdout: string): readonly DeskMember[] {
  const entries: DeskMember[] = [];
  for (const entry of stdout.split("\0")) {
    if (entry.length === 0) continue;
    const tab = entry.indexOf("\t");
    if (tab === -1) continue;
    const fields = entry.slice(0, tab).split(" ").filter((field) => field.length > 0);
    if (fields[1] !== "blob") continue;
    const blobSha = fields[2];
    if (blobSha === undefined) continue;
    entries.push({ path: entry.slice(tab + 1), blobSha });
  }
  return entries;
}

function snapshotFromMembers(
  definition: DeskDefinition,
  treeRef: string,
  candidates: readonly DeskMember[],
): DeskSnapshot {
  const form = membershipForm(definition.book);
  const members = candidates
    .filter((entry) => evaluateForm(form, fileAtom(entry.path, entry.blobSha)))
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
    .map((entry) => Object.freeze({ path: entry.path, blobSha: entry.blobSha }));
  const governed = {
    schemaVersion: SCHEMA_VERSION,
    desk: definition.name,
    definitionDigest: deskDefinitionDigest(definition),
    treeRef,
    members: members.map((member) => ({ path: member.path, blobSha: member.blobSha })),
  };
  return Object.freeze({
    ...governed,
    members: Object.freeze(members),
    digest: sha256Hex(canonicalJson(governed)),
  });
}

export function snapshotDeskFromVersionCommit(definition: DeskDefinition, commit: AdoptedCommit | null): DeskSnapshot {
  return snapshotFromMembers(
    definition,
    commit?.treeOid ?? UNBORN,
    commit?.files.map((file) => Object.freeze({ path: file.path, blobSha: file.blobOid })) ?? [],
  );
}

/**
 * Read-only over the repository: two plumbing reads, no index refresh, no
 * write of any kind. Membership is HEAD's blobs — a working-tree edit or an
 * untracked file is simply not part of the desk until it is committed
 * (authority-model-1.0 §7).
 */
function snapshotDeskFromTree(library: Library, definition: DeskDefinition, requestedTree: string | null): SnapshotOutcome {
  const { root, runner } = library;

  const revision = requestedTree === null ? "HEAD^{tree}" : `${requestedTree}^{tree}`;
  const tree = invoke(runner, root, ["rev-parse", "--verify", "--quiet", revision]);
  const born = tree.exitCode === 0 && tree.stdout.trim() !== "";
  if (!born) {
    if (requestedTree !== null) {
      return {
        ok: false,
        errors: [issue("WR002", ["treeish"], `git cannot resolve tree ${JSON.stringify(requestedTree)}: ${captured(tree)}`)],
      };
    }
    const inside = invoke(runner, root, ["rev-parse", "--is-inside-work-tree"]);
    if (inside.exitCode !== 0 || inside.stdout.trim() !== "true") {
      return {
        ok: false,
        errors: [issue("WR002", ["library"], `git rev-parse failed at ${root}: ${captured(tree)}`)],
      };
    }
  }
  const treeRef = born ? tree.stdout.trim() : UNBORN;

  let members: readonly DeskMember[] = [];
  if (born) {
    const listed = invoke(runner, root, ["ls-tree", "-r", "-z", treeRef]);
    if (listed.exitCode !== 0) {
      return {
        ok: false,
        errors: [issue("WR002", ["library"], `git ls-tree failed at ${root}: ${captured(listed)}`)],
      };
    }
    members = parseLsTree(listed.stdout);
  }
  return { ok: true, snapshot: snapshotFromMembers(definition, treeRef, members) };
}

export function snapshotDesk(library: Library, definition: DeskDefinition): SnapshotOutcome {
  try {
    const shelf = new MemoryShelf();
    const projection = projectGitHistory(library, shelf, definition.name);
    const head = shelf.head(projection.ruleId);
    if (head === null) return { ok: true, snapshot: snapshotDeskFromVersionCommit(definition, null) };
    const commit = projection.commits.find((entry) => entry.deskId === head);
    if (commit === undefined) return { ok: false, errors: [issue("WR002", ["library"], `version head ${head} has no Git projection`)] };
    return { ok: true, snapshot: snapshotDeskFromVersionCommit(definition, commit) };
  } catch (cause) {
    return { ok: false, errors: [issue("WR002", ["library"], `cannot project Git history as versions: ${cause instanceof Error ? cause.message : String(cause)}`)] };
  }
}

/** Read the same deterministic desk projection at an explicit commit or tree. [ADR-0020] */
export function snapshotDeskAt(library: Library, definition: DeskDefinition, treeish: string): SnapshotOutcome {
  if (typeof treeish !== "string" || treeish.length === 0 || treeish.startsWith("-")) {
    return { ok: false, errors: [issue("WR002", ["treeish"], "treeish must be a non-empty revision name")] };
  }
  const tree = invoke(library.runner, library.root, ["rev-parse", "--verify", "--quiet", `${treeish}^{tree}`]);
  if (tree.exitCode !== 0 || tree.stdout.trim() === "") return snapshotDeskFromTree(library, definition, treeish);
  try {
    const shelf = new MemoryShelf();
    const projection = projectGitHistory(library, shelf, definition.name);
    const commit = projection.commits.find((entry) => entry.treeOid === tree.stdout.trim());
    return commit === undefined
      ? snapshotDeskFromTree(library, definition, treeish)
      : { ok: true, snapshot: snapshotDeskFromVersionCommit(definition, commit) };
  } catch (cause) {
    return { ok: false, errors: [issue("WR002", ["treeish"], `cannot project Git history as versions: ${cause instanceof Error ? cause.message : String(cause)}`)] };
  }
}
