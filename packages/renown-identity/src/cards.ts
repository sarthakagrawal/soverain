/**
 * `@soverain/renown-identity` — entity cards: an identity reading of an
 * ordinary renown document.
 *
 * Contract: specs/contracts/r2-interfaces.rn §2.1 (canonical card layout in
 * the frozen grammar — modifier immediately after the name, one meta-tree
 * after it, per the §8 deviation record), §2.8 (the drift vocabulary these
 * cards validate against), §5 (RI codes). Cards are ordinary renown documents
 * at the registry-declared path: they parse and RN006-check exactly like any
 * other corpus file (`@soverain/renown-core` `parseDocument` +
 * `@soverain/renown-index` `checkDeclarations`); this module adds nothing to
 * that pipeline except a *reading* of the resulting tag structure.
 *
 * Subtask 1 of 2 (§2.1): `readCard` + `scaffoldCardSource` + the card
 * structure rules. Subtask 2 (`.renown/lock.json`, `renown-lock/1`) lands in
 * a later commit.
 */
import { createHash } from "node:crypto";
import {
  markdownProfile,
  metaTree,
  parseDocument,
  validateGraph,
  writtenTags,
  type DocumentId,
  type Modifier,
  type RagName,
  type RagTree,
  type RenownDiagnostic,
  type RenownGraph,
  type SequenceId,
  type SourceSpan,
  type WrittenPair,
} from "@soverain/renown-core";
import { checkDeclarations, type RegistryEnvironment } from "@soverain/renown-index";

// ─── Card structure surface (r2-interfaces §2.1) ─────────────────────────────

export type EditKind = "clarify" | "narrow" | "widen" | "split" | "merge";

export interface DriftAnnotation {
  readonly kind: string;
  readonly likelihood: string /* canonical decimal */;
  readonly judge: string | null;
  readonly basis: string | null;
}

export interface DefinitionVersion {
  readonly n: number;
  readonly atom: string;
  readonly text: string;
  readonly sequenceId: string;
  readonly active: boolean;
  readonly supersededBy: number | null;
  readonly editKind: EditKind | null;
  readonly drift: readonly DriftAnnotation[];
}

export interface IdentityClass {
  readonly label: string;
  readonly members: readonly string[];
}

export interface SameAsJudgment {
  readonly target: RagName;
  readonly likelihood: string;
  readonly judge: string | null;
  readonly basis: string | null;
}

export interface SplitJudgment {
  readonly targets: readonly RagName[];
  readonly effective: string;
}

export interface MergeJudgment {
  readonly target: RagName;
  readonly effective: string;
}

export interface BindsJudgment {
  readonly version: string;
  readonly likelihood: string;
  readonly judge: string | null;
  readonly ragId: string | null;
}

export interface EntityCard {
  readonly handle: RagName;
  readonly path: string;
  readonly sha256: string;
  readonly versions: readonly DefinitionVersion[];
  readonly classes: readonly IdentityClass[];
  readonly sameAs: readonly SameAsJudgment[];
  readonly splitInto: SplitJudgment | null;
  readonly mergedInto: MergeJudgment | null;
  readonly binds: readonly BindsJudgment[];
  readonly frozen: boolean;
}

/**
 * Closed set of pinned violation kinds (§2.1 rules 1–5, restated for
 * `edits.ts`'s lint table, §2.2): `unclassified-edit`, `missing-drift`,
 * `bad-supersession`, and `split-without-freeze` are checkable purely from
 * card structure and are the kinds `readCard` itself can emit. `parse-failed`
 * and `declaration-violation` cover the parse/RN006 prerequisite this module
 * is layered on top of. The remaining kinds are corpus/occurrence-grained and
 * belong to `lintIdentity` (§2.2).
 */
export type CardFindingKind =
  | "parse-failed"
  | "declaration-violation"
  | "unclassified-edit"
  | "missing-drift"
  | "bad-supersession"
  | "split-without-freeze"
  | "frozen-handle-use"
  | "invalid-pin"
  | "handle-without-card"
  | "card-without-declaration"
  | "stale-lock"
  | "vocabulary-missing";

export interface CardFinding {
  readonly kind: CardFindingKind;
  readonly severity: "error" | "warning";
  readonly handle: RagName;
  readonly path: string;
  readonly span: SourceSpan | null;
  readonly message: string;
}

export type CardOutcome =
  | { readonly ok: true; readonly card: EntityCard; readonly findings: readonly CardFinding[] }
  | { readonly ok: false; readonly findings: readonly CardFinding[] };

// ─── Grammar helpers ──────────────────────────────────────────────────────────

const EDIT_KINDS: ReadonlySet<string> = new Set(["clarify", "narrow", "widen", "split", "merge"]);
/** §2.1 rule 5: the pinned pattern for a `binds` judgment's subject occurrence id. */
const RAG_ID_IN_PROSE = /\S+#b\d+-\d+/;

/**
 * `def-v<N>` lexemes: the name grammar's maximal munch stops at `def-v`
 * (`v1` is not a valid name segment — mixed letters and digits), so the
 * lexer parses every `def-vN` atom as the pure name `def-v` carrying the
 * bare-integer modifier `N` (renown-core `types.ts`'s `model_year1996`
 * precedent). `N` is therefore read from the modifier, never the name.
 */
const DEF_V_NAME = "def-v";
const BARE_POSITIVE_INTEGER = /^[1-9][0-9]*$/;

function defVersionNumber(name: string, modifier: Modifier | null): number | null {
  if (name !== DEF_V_NAME || modifier === null || modifier.kind !== "scalar") return null;
  return BARE_POSITIVE_INTEGER.test(modifier.value) ? Number(modifier.value) : null;
}

function defVersionAtom(n: number): string {
  return `def-v${String(n)}`;
}

/** The def-vN number named by a node's first child (`superseded_by(def-v2)`, `effective(def-v2)`). */
function childVersionNumber(node: RagTree | undefined): number | null {
  if (node === undefined) return null;
  const child = node.children[0];
  return child === undefined ? null : defVersionNumber(child.name, child.modifier);
}

function findChild(children: readonly RagTree[], name: string): RagTree | undefined {
  return children.find((child) => child.name === name);
}

/** `judge(<atom>)`/`basis(<atom>)`: the payload is the single child's bare name. */
function atomChildName(node: RagTree | undefined): string | null {
  if (node === undefined) return null;
  const child = node.children[0];
  return child === undefined ? null : child.name;
}

function scalarLikelihood(modifier: Modifier | null): string {
  return modifier !== null && modifier.kind === "scalar" ? modifier.value : "";
}

// ─── Reading judgments (§2.1 rule 5) ─────────────────────────────────────────

function readDrift(driftNode: RagTree): readonly DriftAnnotation[] {
  return driftNode.children.map((kindNode) => ({
    kind: kindNode.name,
    likelihood: scalarLikelihood(kindNode.modifier),
    judge: atomChildName(findChild(kindNode.children, "judge")),
    basis: atomChildName(findChild(kindNode.children, "basis")),
  }));
}

function readSameAs(pair: WrittenPair, tree: RagTree): SameAsJudgment {
  const target = tree.children[0];
  return {
    target: (target === undefined ? "" : target.name) as RagName,
    likelihood: scalarLikelihood(pair.modifier),
    judge: atomChildName(findChild(tree.children, "judge")),
    basis: atomChildName(findChild(tree.children, "basis")),
  };
}

function effectiveVersionAtom(node: RagTree | undefined): string {
  const n = childVersionNumber(node);
  return n === null ? "" : defVersionAtom(n);
}

function readBinds(pair: WrittenPair, tree: RagTree, prose: string): BindsJudgment {
  const n = defVersionNumber(tree.children[0]?.name ?? "", tree.children[0]?.modifier ?? null);
  const match = RAG_ID_IN_PROSE.exec(prose);
  return {
    version: n === null ? "" : defVersionAtom(n),
    likelihood: scalarLikelihood(pair.modifier),
    judge: atomChildName(findChild(tree.children, "judge")),
    ragId: match === null ? null : match[0],
  };
}

function readSplit(tree: RagTree): SplitJudgment {
  const targets: RagName[] = [];
  let effective = "";
  for (const child of tree.children) {
    if (child.name === "effective") effective = effectiveVersionAtom(child);
    else targets.push(child.name as RagName);
  }
  return { targets, effective };
}

function readMerge(tree: RagTree): MergeJudgment {
  let target: RagName = "" as RagName;
  let effective = "";
  for (const child of tree.children) {
    if (child.name === "effective") effective = effectiveVersionAtom(child);
    else target = child.name as RagName;
  }
  return { target, effective };
}

// ─── Reading definition versions (§2.1 rules 1–3) ────────────────────────────

function buildVersion(pair: WrittenPair, tree: RagTree, prose: string): DefinitionVersion {
  const n = defVersionNumber(pair.name, pair.modifier) ?? Number.NaN;
  let active = false;
  let supersededBy: number | null = null;
  let editKind: EditKind | null = null;
  let editCount = 0;
  const drift: DriftAnnotation[] = [];

  for (const child of tree.children) {
    if (child.name === "active") {
      active = true;
    } else if (child.name === "superseded_by") {
      supersededBy = childVersionNumber(child);
    } else if (child.name === "edit") {
      editCount += 1;
      const kind = child.children[0]?.name;
      if (kind !== undefined && EDIT_KINDS.has(kind)) editKind = kind as EditKind;
    } else if (child.name === "drift") {
      drift.push(...readDrift(child));
    }
  }
  // §2.1 rule 3 / §2.2 `unclassified-edit`: exactly one `edit(<kind>)` record
  // is required. Zero already reads as `editKind === null`; a well-formed
  // single record must not be masked by additional edit(...) siblings, so any
  // count other than one collapses to unclassified rather than last-wins.
  if (editCount !== 1) editKind = null;

  return {
    n,
    atom: defVersionAtom(n),
    text: prose,
    sequenceId: pair.occurrence,
    active,
    supersededBy,
    editKind,
    drift,
  };
}

// ─── Identity classes (§2.1 rule 4) ──────────────────────────────────────────

/**
 * A maximal run of versions connected by `clarify` edits, labeled by the
 * earliest member. The frozen card's latest version is always its own class:
 * its `edit(split|merge)` describes the freeze itself, not a def-vN
 * continuation, so it never extends a preceding `clarify` run even when the
 * edge into it was one.
 */
function computeClasses(versions: readonly DefinitionVersion[], frozen: boolean): readonly IdentityClass[] {
  const sorted = [...versions].sort((a, b) => a.n - b.n);
  const latestN = sorted.length === 0 ? 0 : (sorted[sorted.length - 1] as DefinitionVersion).n;
  const classes: { label: string; members: string[] }[] = [];
  let current: { label: string; members: string[] } | null = null;

  for (const version of sorted) {
    const isTerminalFrozen = frozen && version.n === latestN;
    if (current !== null && !isTerminalFrozen) {
      current.members.push(version.atom);
    } else {
      if (current !== null) classes.push(current);
      current = { label: version.atom, members: [version.atom] };
    }
    const continues = version.editKind === "clarify" && !isTerminalFrozen;
    if (!continues) {
      classes.push(current);
      current = null;
    }
  }
  if (current !== null) classes.push(current);

  return classes;
}

// ─── Card structure rules (§2.1 rules 1–3, 5) ────────────────────────────────

function spanFor(graph: RenownGraph, version: DefinitionVersion): SourceSpan | null {
  return graph.sequences.get(version.sequenceId as SequenceId)?.span ?? null;
}

function validateStructure(
  graph: RenownGraph,
  handle: RagName,
  path: string,
  versions: readonly DefinitionVersion[],
  frozen: boolean,
  splitInto: SplitJudgment | null,
  mergedInto: MergeJudgment | null,
): readonly CardFinding[] {
  const findings: CardFinding[] = [];
  const err = (kind: CardFindingKind, message: string, span: SourceSpan | null): void => {
    findings.push({ kind, severity: "error", handle, path, span, message });
  };

  const sorted = [...versions].sort((a, b) => a.n - b.n);

  // Rule 1: def-v1..def-vN contiguous.
  for (let index = 0; index < sorted.length; index++) {
    const version = sorted[index] as DefinitionVersion;
    if (version.n !== index + 1) {
      err(
        "bad-supersession",
        `version sequence is not contiguous 1..N (found \`${version.atom}\` where \`def-v${String(index + 1)}\` was expected)`,
        spanFor(graph, version),
      );
      break;
    }
  }

  const latestN = sorted.length === 0 ? 0 : (sorted[sorted.length - 1] as DefinitionVersion).n;
  const activeCount = sorted.filter((version) => version.active).length;
  if (frozen && activeCount !== 0) {
    err("bad-supersession", "a frozen handle must carry zero active versions", null);
  } else if (!frozen && activeCount !== 1) {
    err(
      "bad-supersession",
      `exactly one version must be active on an unfrozen handle (found ${String(activeCount)})`,
      null,
    );
  }

  for (const version of sorted) {
    const isTerminalFrozen = frozen && version.n === latestN;
    if (version.active) {
      if (version.supersededBy !== null) {
        err("bad-supersession", `\`${version.atom}\` is active and must not carry \`superseded_by\``, spanFor(graph, version));
      }
    } else if (isTerminalFrozen) {
      if (version.supersededBy !== null) {
        err(
          "bad-supersession",
          `\`${version.atom}\` is the frozen handle's latest version and must not carry \`superseded_by\``,
          spanFor(graph, version),
        );
      }
    } else if (version.supersededBy !== version.n + 1) {
      err(
        "bad-supersession",
        `\`${version.atom}\` must carry \`superseded_by(def-v${String(version.n + 1)})\``,
        spanFor(graph, version),
      );
    }

    // Rule 3: every non-active version carries exactly one edit(kind), and a
    // non-clarify kind requires at least one drift(...) subtree.
    if (!version.active) {
      if (version.editKind === null) {
        err("unclassified-edit", `\`${version.atom}\` must carry exactly one \`edit(<kind>)\``, spanFor(graph, version));
      } else if (version.editKind !== "clarify" && version.drift.length === 0) {
        err(
          "missing-drift",
          `\`${version.atom}\`'s edit kind \`${version.editKind}\` requires a \`drift(…)\` subtree`,
          spanFor(graph, version),
        );
      }
    }
  }

  const latest = sorted.find((version) => version.n === latestN) ?? null;
  if (latest !== null && !frozen) {
    if (latest.editKind === "split" && splitInto === null) {
      err(
        "split-without-freeze",
        `\`${latest.atom}\` carries a \`split\` edit but the card has no \`split-into\` judgment`,
        spanFor(graph, latest),
      );
    } else if (latest.editKind === "merge" && mergedInto === null) {
      err(
        "split-without-freeze",
        `\`${latest.atom}\` carries a \`merge\` edit but the card has no \`merged-into\` judgment`,
        spanFor(graph, latest),
      );
    }
  }

  return findings;
}

// ─── The public surface (r2-interfaces §2.1) ─────────────────────────────────

/**
 * Reads an entity card: an ordinary renown document (parse + RN006, §2.1)
 * whose top-level tag structure is then read per the card structure rules.
 * Fails closed — a bad parse, an RN006 violation, or a structure rule
 * violation all yield `ok: false` with the findings that explain why.
 */
export function readCard(
  source: string,
  path: string,
  handle: RagName,
  environment: RegistryEnvironment,
): CardOutcome {
  const sha256 = createHash("sha256").update(source, "utf8").digest("hex");
  const documentId = path as DocumentId;

  const parsed = parseDocument(source, { documentId, profile: markdownProfile });
  if (!parsed.ok) {
    const findings: CardFinding[] = parsed.diagnostics.map((diagnostic: RenownDiagnostic) => ({
      kind: "parse-failed",
      severity: "error",
      handle,
      path,
      span: diagnostic.span,
      message: diagnostic.message,
    }));
    return { ok: false, findings };
  }

  const graphViolations = validateGraph(parsed.graph);
  if (graphViolations.length > 0) {
    const findings: CardFinding[] = graphViolations.map((violation) => ({
      kind: "parse-failed",
      severity: "error",
      handle,
      path,
      span: null,
      message: `${violation.invariant}: ${violation.message}`,
    }));
    return { ok: false, findings };
  }

  const diagnostics = checkDeclarations(parsed.graph, environment);
  if (diagnostics.length > 0) {
    const findings: CardFinding[] = diagnostics.map((diagnostic) => ({
      kind: "declaration-violation",
      severity: "error",
      handle,
      path,
      span: diagnostic.span,
      message: diagnostic.message,
    }));
    return { ok: false, findings };
  }

  const graph = parsed.graph;
  const topLevel = [...graph.sequences.values()]
    .filter((record) => record.virtualKind === null && record.sequence[0] === parsed.documentRootId)
    .sort((a, b) => (a.span?.startByte ?? 0) - (b.span?.startByte ?? 0));

  const versions: DefinitionVersion[] = [];
  const sameAs: SameAsJudgment[] = [];
  const binds: BindsJudgment[] = [];
  let splitInto: SplitJudgment | null = null;
  let mergedInto: MergeJudgment | null = null;

  for (const record of topLevel) {
    const prose = record.sequence[1];
    for (const pair of writtenTags(graph, record.id)) {
      const tree = metaTree(graph, pair.occurrence);
      if (defVersionNumber(pair.name, pair.modifier) !== null) {
        versions.push(buildVersion(pair, tree, prose));
      } else if (pair.name === "same-as") {
        sameAs.push(readSameAs(pair, tree));
      } else if (pair.name === "binds") {
        binds.push(readBinds(pair, tree, prose));
      } else if (pair.name === "split-into") {
        splitInto = readSplit(tree);
      } else if (pair.name === "merged-into") {
        mergedInto = readMerge(tree);
      }
      // Every other written tag is undeclared card vocabulary: m2 §2.2.3
      // — undeclared tags never violate, and they carry no card semantics.
    }
  }

  const frozen = splitInto !== null || mergedInto !== null;
  const structureFindings = validateStructure(graph, handle, path, versions, frozen, splitInto, mergedInto);
  if (structureFindings.length > 0) return { ok: false, findings: structureFindings };

  const card: EntityCard = {
    handle,
    path,
    sha256,
    versions,
    classes: computeClasses(versions, frozen),
    sameAs,
    splitInto,
    mergedInto,
    binds,
    frozen,
  };
  return { ok: true, card, findings: [] };
}

/**
 * {<Every scaffolded card is born incomplete by construction: the placeholder
 * definition it writes is a literal `TODO`, never a guessed or synthesized
 * meaning, so a scaffolded card is indistinguishable from a stub until a human
 * or agent supplies the real definition text. ^incomplete>}
 */
/** Template: title + one `def-v1(active)` placeholder definition. */
export function scaffoldCardSource(handle: RagName, kind: string | null): string {
  const noun = kind === null ? "entity" : kind;
  return `#!renown/1.1\n# ${handle}\n\nCurrent definition:\n\n{<TODO: define this ${noun}. ^def-v1(active)>}\n`;
}

// ─── `.renown/lock.json` (§2.1 subtask 2) ────────────────────────────────────
// Pinned on this module's public surface by r2-interfaces.md §2.1; the
// implementation lives in `./lock.ts` so this file's card-reading surface
// (subtask 1) stays untouched.
export {
  computeLock,
  encodeLock,
  parseLock,
  readLockFile,
  writeLockFile,
  type LockClass,
  type LockFile,
  type LockHandleEntry,
  type LockOutcome,
} from "./lock.js";
