/**
 * `src/registry-write.ts` — the corpus write path for coined rags and
 * versioned definition edits (design_questions/20260818_rn-authoring-sugar-
 * and-resolution-panel.md, "Decided").
 *
 * Two compatibility operations, both fail-closed through the repository
 * semantic-write coordinator:
 *
 *   - `coinRag` — compatibility wrapper over the unified, journaled
 *     ensureCanonicalDefinitionCards batch. Cards, registry, and lock land in
 *     one commit or are all rolled back.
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
 * Every failure mode returns a named, actionable result rather than throwing
 * into the extension host.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { loadRegistryEnvironment } from "../../../packages/renown-index/src/registry.ts";
import { ensureCanonicalDefinitionCards } from "./definition-repair.js";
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
  /** Commit created by the semantic-write transaction. */
  readonly commit: string;
}

export type VersionMintOutcome = VersionMintResult | WriteFailure;

export interface DefinitionDriftJudgment {
  readonly kind: string;
  readonly likelihood: string;
  readonly judge: string;
  readonly basis?: string | null;
}

function describeError(error: unknown): string {
  if (error instanceof Error) {
    const code = (error as NodeJS.ErrnoException).code;
    return code !== undefined ? `${code}: ${error.message}` : error.message;
  }
  return String(error);
}

/**
 * Compatibility wrapper for the unified canonical-definition transaction.
 * A tag declaration is deliberately not a collision: typed rags still owe a
 * canonical entity/proposition card.
 */
export function coinRag(corpusRoot: string, handle: string, kind: string | null): CoinOutcome {
  if (!existsSync(corpusRoot)) {
    return {
      ok: false,
      reason: "not-a-directory",
      message: `Renown: corpus root "${corpusRoot}" does not exist; "${handle}" was not coined.`,
    };
  }

  const transaction = ensureCanonicalDefinitionCards(corpusRoot, [{ handle, kind }], {
    operation: handle.startsWith("prop_") ? "register-proposition" : "register-entity",
    subject: `chore(renown): register ${handle}`,
    metadata: { handle, kind: handle.startsWith("prop_") ? "proposition" : kind },
  });
  if (!transaction.ok) {
    return {
      ok: false,
      reason: transaction.reason === "invalid-name"
        ? "invalid-name"
        : transaction.reason === "conflict"
          ? "name-collision"
          : transaction.reason === "invalid-registry"
            ? "registry-malformed"
            : "registry-unwritable",
      message: transaction.message,
    };
  }
  const loaded = loadRegistryEnvironment(corpusRoot, process.env);
  if (!loaded.ok) return { ok: false, reason: "registry-unreadable", message: `Renown: could not reload the canonical path for "${handle}".` };
  const cardRelPath = loaded.environment.entities.get(handle as never)?.card
    ?? loaded.environment.propositions.get(handle as never)?.card
    ?? `entities/${handle}.rn`;
  const cardAbsPath = join(corpusRoot, cardRelPath);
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
    source = existsSync(cardAbsPath)
      ? readFileSync(cardAbsPath, "utf8")
      : `#!renown/1.1\n# ${handle}\n\nCurrent definition:\n\nundefined\n`;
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
  return { ok: true, handle, version: minted.version, cardPath: cardAbsPath, supersededVersion: minted.supersededVersion, commit: transaction.commit };
}

/**
 * Publishes an inline meaning through the appropriate semantic path. A rag
 * whose card does not exist yet is registered and receives def-v1(active) in
 * the same registry/card/lock commit. Existing cards retain the append-only
 * revision path above.
 */
export function writeDefinition(
  corpusRoot: string,
  handle: string,
  definitionText: string,
  editKind: "clarify" | "narrow" | "widen" = "clarify",
): VersionMintOutcome {
  if (definitionText.trim().length === 0) {
    return { ok: false, reason: "card-unwritable", message: `Renown: the meaning for "${handle}" is empty; no definition was written.` };
  }
  const loaded = loadRegistryEnvironment(corpusRoot, process.env);
  if (!loaded.ok) {
    return { ok: false, reason: "registry-unreadable", message: `Renown: could not load the registry for "${handle}".` };
  }
  const declaration = loaded.environment.entities.get(handle as never)
    ?? loaded.environment.propositions.get(handle as never);
  const cardRelPath = declaration?.card ?? `entities/${handle}.rn`;
  const cardAbsPath = join(corpusRoot, cardRelPath);
  if (existsSync(cardAbsPath)) {
    if (declaration === undefined || declaration.card === null) {
      return { ok: false, reason: "name-collision", message: `Renown: "${cardRelPath}" already exists and cannot be silently adopted for "${handle}".` };
    }
    return mintDefinitionVersion(corpusRoot, handle, cardRelPath, definitionText, editKind);
  }

  const transaction = ensureCanonicalDefinitionCards(corpusRoot, [{ handle }], {
    operation: "define-missing",
    subject: `feat(renown): define ${handle}`,
    metadata: { handle, from: "missing-card", to: "def-v1", editKind: null },
    initialDefinitions: { [handle]: definitionText },
  });
  if (!transaction.ok) {
    return { ok: false, reason: "card-unwritable", message: transaction.message };
  }
  if (transaction.commit === null) {
    return { ok: false, reason: "card-unwritable", message: `Renown: defining "${handle}" produced no semantic commit.` };
  }
  return { ok: true, handle, version: 1, cardPath: cardAbsPath, supersededVersion: null, commit: transaction.commit };
}
