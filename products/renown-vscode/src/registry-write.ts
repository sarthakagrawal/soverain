/**
 * `src/registry-write.ts` — the corpus write path for coined rags and
 * versioned definition edits (design_questions/20260818_rn-authoring-sugar-
 * and-resolution-panel.md, "Decided").
 *
 * Two operations, both fail-closed and both atomic per file:
 *
 *   - `coinRag` — a phrase became a rag name with no definition yet. Writes
 *     the card FIRST (`entities/<handle>.rn`, definition literally
 *     `undefined`, no version atom at all -- there is nothing to mint a
 *     version against yet), then the registry entry. Card-before-registry
 *     means a failure between the two steps leaves an orphan card, never a
 *     registry entry that points at a card that does not exist.
 *   - `mintDefinitionVersion` — an author wrote or rewrote a rag's meaning.
 *     Operates on the card's RAW TEXT at the section level ("Current
 *     definition:" / "History:"), not on a re-derived parse: the version
 *     that stops being active gets its `^def-vN(active)` modifier rewritten
 *     to carry `superseded_by(def-v{N+1})`, and every byte before and after
 *     that one modifier -- every already-historical entry, every word of
 *     prose -- is copied verbatim. This is what "no existing version atom
 *     is ever mutated" means operationally: the ONE transition a version
 *     atom is allowed to undergo (active -> superseded) happens exactly
 *     once, at the moment the next version is minted, and never again.
 *
 * Every write goes through `writeFileAtomic`: content lands in a sibling
 * temp file, then an `fs.renameSync` (atomic on the same filesystem) puts
 * it in place. A crash or a permissions failure mid-write leaves either the
 * old bytes or the new bytes at the real path -- never a partial file. Every
 * failure mode returns a `WriteFailure` with a named reason and an
 * actionable message; nothing in this module throws into the extension
 * host.
 *
 * No change to `packages/renown-core`. `ragNamePattern` is imported, never
 * redefined.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ragNamePattern } from "../../../packages/renown-core/src/types.ts";
import { runSemanticWrite } from "./semantic-write.js";

export type WriteFailureReason =
  | "invalid-name"
  | "name-collision"
  | "registry-unreadable"
  | "registry-malformed"
  | "registry-unwritable"
  | "card-unreadable"
  | "card-unwritable"
  | "not-a-directory";

export interface WriteFailure {
  readonly ok: false;
  readonly reason: WriteFailureReason;
  /** Named and actionable: safe to hand straight to `window.showErrorMessage`. */
  readonly message: string;
}

export interface CoinResult {
  readonly ok: true;
  readonly handle: string;
  /** Absolute path to the written card. */
  readonly cardPath: string;
  /** Corpus-relative path, as recorded in the registry (`entities.<handle>.card`). */
  readonly cardRelPath: string;
}

export type CoinOutcome = CoinResult | WriteFailure;

export interface VersionMintResult {
  readonly ok: true;
  readonly handle: string;
  /** The newly-minted version number, e.g. `2` for `def-v2`. */
  readonly version: number;
  readonly cardPath: string;
  /** `null` when this was the rag's first real definition (no prior active version to supersede). */
  readonly supersededVersion: number | null;
}

export type VersionMintOutcome = VersionMintResult | WriteFailure;

export interface DefinitionDriftJudgment {
  readonly kind: string;
  readonly likelihood: string;
  readonly judge: string;
  readonly basis?: string | null;
}

interface RegistryFileShape {
  schemaVersion?: string;
  dimensions?: Record<string, unknown>;
  tags?: Record<string, unknown>;
  entities?: Record<string, { card: string; kind?: string }>;
  propositions?: Record<string, unknown>;
  adapters?: Record<string, unknown>;
  poolPolicies?: Record<string, unknown>;
}

function describeError(error: unknown): string {
  if (error instanceof Error) {
    const code = (error as NodeJS.ErrnoException).code;
    return code !== undefined ? `${code}: ${error.message}` : error.message;
  }
  return String(error);
}

function registryPathFor(corpusRoot: string): string {
  return join(corpusRoot, "renown-registry.json");
}

function readRegistry(corpusRoot: string): { ok: true; registry: RegistryFileShape } | WriteFailure {
  const path = registryPathFor(corpusRoot);
  // The registryFileSchemaV2 arktype schema (renown-index/src/registry.ts) rejects
  // unknown keys and REQUIRES `dimensions` and `tags` even when empty -- a registry
  // file this module creates from nothing must satisfy that schema on the next
  // real read (loadRegistryEnvironment), not just round-trip through this module's
  // own JSON.parse. Confirmed by driving a real coinRag -> loadRegistryEnvironment
  // round trip during this build: omitting these two keys produced an RX008 the
  // first version of this function did not catch.
  if (!existsSync(path)) return { ok: true, registry: { schemaVersion: "renown/registry@2", dimensions: {}, tags: {} } };
  let raw: string;
  try {
    raw = readFileSync(path, "utf8");
  } catch (error) {
    return {
      ok: false,
      reason: "registry-unreadable",
      message: `Renown: could not read "${path}" (${describeError(error)}).`,
    };
  }
  try {
    return { ok: true, registry: JSON.parse(raw) as RegistryFileShape };
  } catch (error) {
    return {
      ok: false,
      reason: "registry-malformed",
      message: `Renown: "${path}" is not valid JSON (${describeError(error)}); fix it by hand before Renown can write to it.`,
    };
  }
}

/**
 * Coins a rag: writes `entities/<handle>.rn` (definition literally
 * `undefined`, no version atom) and then the registry entry pointing at it.
 * Fails on an invalid name, a name already declared as a tag or entity, or
 * an existing file at the card path -- coining never overwrites.
 */
export function coinRag(corpusRoot: string, handle: string, kind: string | null): CoinOutcome {
  if (!ragNamePattern.test(handle)) {
    return {
      ok: false,
      reason: "invalid-name",
      message: `Renown: "${handle}" is not a valid rag name (letters, digits, and single hyphens/underscores between letter/digit groups only); it was not coined.`,
    };
  }
  if (!existsSync(corpusRoot)) {
    return {
      ok: false,
      reason: "not-a-directory",
      message: `Renown: corpus root "${corpusRoot}" does not exist; "${handle}" was not coined.`,
    };
  }

  const read = readRegistry(corpusRoot);
  if (!read.ok) return read;
  const { registry } = read;

  const entities = registry.entities ?? {};
  const tags = registry.tags ?? {};
  const propositions = registry.propositions ?? {};
  if (handle in entities || handle in tags || handle in propositions) {
    return {
      ok: false,
      reason: "name-collision",
      message: `Renown: "${handle}" is already declared in the registry; it was not recoined.`,
    };
  }

  const cardRelPath = `entities/${handle}.rn`;
  const cardAbsPath = join(corpusRoot, "entities", `${handle}.rn`);
  if (existsSync(cardAbsPath)) {
    return {
      ok: false,
      reason: "name-collision",
      message: `Renown: a file already exists at "${cardRelPath}"; "${handle}" was not recoined.`,
    };
  }

  // "the meaning is owed, not the syntax" -- literal `undefined`, no version
  // atom until a real definition is minted.
  const cardSource = `# ${handle}\n\nCurrent definition:\n\nundefined\n`;
  const proposition = handle.startsWith("prop_");
  const nextRegistry: RegistryFileShape = proposition
    ? {
        ...registry,
        schemaVersion: registry.schemaVersion ?? "renown/registry@2",
        propositions: { ...propositions, [handle]: { card: cardRelPath } },
      }
    : {
        ...registry,
        schemaVersion: registry.schemaVersion ?? "renown/registry@2",
        entities: { ...entities, [handle]: kind === null ? { card: cardRelPath } : { card: cardRelPath, kind } },
      };
  const transaction = runSemanticWrite(corpusRoot, {
    operation: proposition ? "register-proposition" : "register-entity",
    subject: `chore(renown): register ${handle}`,
    writes: [
      { path: cardRelPath, contents: cardSource, role: "card" },
      { path: "renown-registry.json", contents: `${JSON.stringify(nextRegistry, null, 2)}\n`, role: "registry" },
    ],
    metadata: { handle, kind: proposition ? "proposition" : kind },
  });
  if (!transaction.ok) {
    return {
      ok: false,
      reason: "registry-unwritable",
      message: transaction.message,
    };
  }
  return { ok: true, handle, cardPath: cardAbsPath, cardRelPath };
}

const ACTIVE_ATOM = /\^(def-v(\d+))\(active\)/;
const ANY_DEF_VERSION = /\^def-v(\d+)\(/g;

/** The highest `def-vN` atom anywhere in the card's text; `0` when the card has none yet (still `undefined`). */
function highestVersion(source: string): number {
  let max = 0;
  for (const match of source.matchAll(ANY_DEF_VERSION)) {
    const n = Number(match[1]);
    if (n > max) max = n;
  }
  return max;
}

function splitCardSections(source: string): { readonly before: string; readonly current: string; readonly after: string } {
  const marker = "Current definition:";
  const markerIndex = source.indexOf(marker);
  if (markerIndex === -1) {
    // Not a recognizable card yet -- treat the whole thing as "before", no current block.
    return { before: source, current: "", after: "" };
  }
  const afterMarker = markerIndex + marker.length;
  const historyIndex = source.indexOf("\nHistory:", afterMarker);
  const before = source.slice(0, afterMarker);
  const current = historyIndex === -1 ? source.slice(afterMarker) : source.slice(afterMarker, historyIndex);
  const after = historyIndex === -1 ? "" : source.slice(historyIndex);
  return { before, current: current.trim(), after };
}

/**
 * Mints a new definition version for `handle`, whose card lives at
 * `cardRelPath` (the registry's `entities.<handle>.card`, corpus-relative).
 * `editKind` defaults to `"clarify"`, the one edit kind `edits.ts`'s lint
 * accepts with no `drift(…)` subtree -- this module writes no drift
 * judgment, so a caller-supplied `editKind` that needs one is the caller's
 * responsibility to pair with a drift annotation before saving.
 */
export function buildMintedCardSource(
  source: string,
  definitionText: string,
  editKind: "clarify" | "narrow" | "widen" | "split" | "merge" | null = "clarify",
  drift: DefinitionDriftJudgment | null = null,
): { readonly source: string; readonly version: number; readonly supersededVersion: number | null } {
  const nextN = highestVersion(source) + 1;
  const { before, current, after } = splitCardSections(source);

  const activeMatch = ACTIVE_ATOM.exec(current);
  let historyAddition: string | null = null;
  let supersededVersion: number | null = null;
  if (activeMatch !== null) {
    supersededVersion = Number(activeMatch[2]);
    const driftMeta = drift === null
      ? ""
      : `,drift(${drift.kind}[${drift.likelihood}](judge(${drift.judge})${drift.basis === null || drift.basis === undefined ? "" : `,basis(${drift.basis})`}))`;
    const meta = editKind === null ? `superseded_by(def-v${nextN})` : `superseded_by(def-v${nextN}),edit(${editKind})${driftMeta}`;
    historyAddition = current.replace(ACTIVE_ATOM, `^${activeMatch[1]}(${meta})`);
  }

  const newCurrent = `{<${definitionText} ^def-v${nextN}(active)>}`;
  const priorHistoryBody = after.length > 0 ? after.replace(/^\nHistory:\s*\n*/, "").trim() : "";
  const historyEntries = [historyAddition, priorHistoryBody].filter((entry): entry is string => entry !== null && entry.length > 0);
  const sections = [`${before.trim()}\n\n${newCurrent}\n`];
  if (historyEntries.length > 0) sections.push(`\nHistory:\n\n${historyEntries.join("\n\n")}\n`);
  return { source: sections.join(""), version: nextN, supersededVersion };
}

export function mintDefinitionVersion(
  corpusRoot: string,
  handle: string,
  cardRelPath: string,
  definitionText: string,
  editKind: "clarify" | "narrow" | "widen" | "split" | "merge" | null = "clarify",
  drift: DefinitionDriftJudgment | null = null,
): VersionMintOutcome {
  const cardAbsPath = join(corpusRoot, cardRelPath);
  let source: string;
  try {
    source = existsSync(cardAbsPath) ? readFileSync(cardAbsPath, "utf8") : `# ${handle}\n\nCurrent definition:\n\nundefined\n`;
  } catch (error) {
    return {
      ok: false,
      reason: "card-unreadable",
      message: `Renown: could not read the card for "${handle}" at "${cardRelPath}" (${describeError(error)}); no version was minted.`,
    };
  }

  const minted = buildMintedCardSource(source, definitionText, editKind, drift);
  const transaction = runSemanticWrite(corpusRoot, {
    operation: "revise-definition",
    subject: `${minted.supersededVersion === null ? "feat" : "refactor"}(renown): define ${handle}`,
    writes: [{ path: cardRelPath, contents: minted.source, role: "card" }],
    metadata: {
      handle,
      from: minted.supersededVersion === null ? "undefined" : `def-v${String(minted.supersededVersion)}`,
      to: `def-v${String(minted.version)}`,
      editKind,
      driftKind: drift?.kind ?? null,
    },
  });
  if (!transaction.ok) {
    return {
      ok: false,
      reason: "card-unwritable",
      message: transaction.message,
    };
  }
  return { ok: true, handle, version: minted.version, cardPath: cardAbsPath, supersededVersion: minted.supersededVersion };
}
