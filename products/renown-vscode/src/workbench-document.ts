import { createHash, randomBytes } from "node:crypto";
import {
  chmodSync,
  closeSync,
  fsyncSync,
  lstatSync,
  openSync,
  readFileSync,
  realpathSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, isAbsolute, relative, resolve, sep } from "node:path";

import { canonicalDecimal, isRagNameForVersion } from "../../../packages/renown-core/src/index.ts";
import { readCard, type DefinitionVersion } from "../../../packages/renown-identity/src/cards.ts";
import { loadRegistryEnvironment } from "../../../packages/renown-index/src/registry.ts";
import { analyzeAuthoringDocument } from "./authoring.js";
import { ensureCanonicalDefinitionCards } from "./definition-repair.js";
import { mintDefinitionVersion, type DefinitionDriftJudgment } from "./registry-write.js";
import { recordLooseHead, RND_SEQUENCE_INDEX_FILE } from "./rnd-package.js";
import { commitDirectDocumentSave } from "./save-commits.js";

const SHA256 = /^[0-9a-f]{64}$/;

export interface WorkbenchDocumentSaveSettings {
  readonly saveCommits: boolean;
  readonly metadata: Readonly<Record<string, string>>;
  readonly validators: readonly (readonly string[])[];
}

export interface WorkbenchDocumentSaveRequest {
  readonly corpusRoot: string;
  readonly path: string;
  readonly text: string;
  readonly versionToken: string;
  readonly settings: WorkbenchDocumentSaveSettings;
  readonly definitionRevision?: {
    readonly editKind: "clarify" | "narrow" | "widen";
    readonly drift: DefinitionDriftJudgment | null;
  };
  readonly env?: Readonly<Record<string, string | undefined>>;
}

export type WorkbenchDocumentSaveFailureReason =
  | "invalid-request"
  | "invalid-path"
  | "symbolic-path"
  | "missing-document"
  | "conflict"
  | "validation"
  | "frozen-definition"
  | "definition-revision-required"
  | "definition-write-failed"
  | "write-failed";

export interface WorkbenchDocumentSaveFailure {
  readonly ok: false;
  readonly reason: WorkbenchDocumentSaveFailureReason;
  readonly message: string;
  readonly path: string;
  readonly currentVersionToken?: string;
  readonly handle?: string;
}

export interface WorkbenchDocumentSaveSuccess {
  readonly ok: true;
  readonly path: string;
  readonly text: string;
  readonly versionToken: string;
  readonly definitionCommit: string | null;
  readonly commit: string | null;
  readonly saveCommit: "disabled" | "unchanged" | "committed" | "queued";
  readonly warnings: readonly string[];
}

export type WorkbenchDocumentSaveOutcome = WorkbenchDocumentSaveSuccess | WorkbenchDocumentSaveFailure;

function digest(value: string | Buffer): string {
  return createHash("sha256").update(value).digest("hex");
}

function slash(path: string): string {
  return path.split(sep).join("/");
}

function failure(
  reason: WorkbenchDocumentSaveFailureReason,
  path: string,
  message: string,
  detail: Pick<WorkbenchDocumentSaveFailure, "currentVersionToken" | "handle"> = {},
): WorkbenchDocumentSaveFailure {
  return { ok: false, reason, path, message, ...detail };
}

function resolveDocument(corpusRoot: string, memberPath: string):
  | { readonly ok: true; readonly root: string; readonly absolutePath: string; readonly relativePath: string }
  | WorkbenchDocumentSaveFailure {
  if (memberPath.length === 0 || isAbsolute(memberPath) || memberPath.includes("\0")) {
    return failure("invalid-path", memberPath, "Renown: document paths must be non-empty, corpus-relative paths.");
  }
  const parts = memberPath.split(/[\\/]/);
  if (parts.some((part) => part.length === 0 || part === "." || part === "..")) {
    return failure("invalid-path", memberPath, "Renown: document paths cannot contain empty or traversing components.");
  }
  let root: string;
  try {
    root = realpathSync(corpusRoot);
  } catch (error) {
    return failure("invalid-path", memberPath, `Renown: corpus root cannot be resolved (${error instanceof Error ? error.message : String(error)}).`);
  }
  const absolutePath = resolve(root, ...parts);
  const rel = relative(root, absolutePath);
  if (rel === "" || rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
    return failure("invalid-path", memberPath, "Renown: document path escapes the corpus.");
  }
  let cursor = root;
  try {
    for (const part of parts) {
      cursor = resolve(cursor, part);
      if (lstatSync(cursor).isSymbolicLink()) return failure("symbolic-path", memberPath, "Renown: symbolic document paths are not writable.");
    }
    if (!lstatSync(absolutePath).isFile()) return failure("missing-document", memberPath, "Renown: document is not a regular file.");
  } catch (error) {
    return failure("missing-document", memberPath, `Renown: document cannot be inspected (${error instanceof Error ? error.message : String(error)}).`);
  }
  const relativePath = slash(rel);
  if (!relativePath.endsWith(".rn")) return failure("invalid-path", memberPath, "Renown: the document workbench saves only .rn files.");
  return { ok: true, root, absolutePath, relativePath };
}

interface RegisteredCard {
  readonly handle: string;
  readonly relativePath: string;
}

function registeredCard(root: string, relativePath: string, env: Readonly<Record<string, string | undefined>>): RegisteredCard | null {
  const loaded = loadRegistryEnvironment(root, env);
  if (!loaded.ok) return null;
  for (const declaration of loaded.environment.entities.values()) if (declaration.card === relativePath) return { handle: String(declaration.handle), relativePath };
  for (const declaration of loaded.environment.propositions.values()) if (declaration.card === relativePath) return { handle: String(declaration.handle), relativePath };
  return null;
}

function spanOf(sequenceId: string): { readonly start: number; readonly end: number } | null {
  const match = /#b(\d+)-(\d+)$/.exec(sequenceId);
  return match === null ? null : { start: Number(match[1]), end: Number(match[2]) };
}

function sameVersionProtocol(left: DefinitionVersion, right: DefinitionVersion): boolean {
  return left.n === right.n
    && left.active === right.active
    && left.supersededBy === right.supersededBy
    && left.editKind === right.editKind
    && JSON.stringify(left.drift) === JSON.stringify(right.drift);
}

export type DefinitionCardEditAnalysis =
  | { readonly ok: true; readonly handle: string; readonly relativePath: string; readonly before: string | null; readonly after: string }
  | { readonly ok: false; readonly message: string };

/** Proves that a card edit changes only its current definition prose. */
export function analyzeDefinitionCardEdit(
  corpusRoot: string,
  absolutePath: string,
  persisted: string,
  edited: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
): DefinitionCardEditAnalysis {
  const root = realpathSync(corpusRoot);
  const relativePath = slash(relative(root, absolutePath));
  const card = registeredCard(root, relativePath, env);
  if (card === null) return { ok: false, message: "the document is not a registered definition card" };
  if (persisted === edited) return { ok: false, message: "the definition text did not change" };

  if (/\nundefined\n?$/.test(persisted)) {
    const marker = "Current definition:";
    const oldAt = persisted.indexOf(marker);
    const newAt = edited.indexOf(marker);
    if (oldAt === -1 || newAt !== oldAt || persisted.slice(0, oldAt + marker.length) !== edited.slice(0, newAt + marker.length)) {
      return { ok: false, message: "only the undefined current definition may be replaced" };
    }
    const value = edited.slice(newAt + marker.length).trim();
    if (value.length === 0 || value === "undefined" || value.includes("^def-v")) {
      return { ok: false, message: "the first definition must be non-empty prose without a hand-authored version marker" };
    }
    return { ok: true, ...card, before: null, after: value };
  }

  const environment = loadRegistryEnvironment(root, env);
  if (!environment.ok) return { ok: false, message: "registry is unavailable" };
  const oldOutcome = readCard(persisted, relativePath, card.handle as never, environment.environment);
  const newOutcome = readCard(edited, relativePath, card.handle as never, environment.environment);
  if (!oldOutcome.ok || !newOutcome.ok) return { ok: false, message: "the edited card no longer satisfies the identity-card protocol" };
  if (oldOutcome.card.versions.length !== newOutcome.card.versions.length) return { ok: false, message: "historical versions cannot be added, removed, or rewritten directly" };
  const oldActive = oldOutcome.card.versions.find((version) => version.active);
  const newActive = newOutcome.card.versions.find((version) => version.active);
  if (oldActive === undefined || newActive === undefined || oldActive.n !== newActive.n) return { ok: false, message: "the active protocol marker cannot be rewritten directly" };
  for (let index = 0; index < oldOutcome.card.versions.length; index++) {
    const oldVersion = oldOutcome.card.versions[index]!;
    const newVersion = newOutcome.card.versions[index]!;
    if (!sameVersionProtocol(oldVersion, newVersion) || (!oldVersion.active && oldVersion.text !== newVersion.text)) {
      return { ok: false, message: "historical or protocol ranges were changed" };
    }
  }
  if (JSON.stringify(oldOutcome.card.sameAs) !== JSON.stringify(newOutcome.card.sameAs)
    || JSON.stringify(oldOutcome.card.splitInto) !== JSON.stringify(newOutcome.card.splitInto)
    || JSON.stringify(oldOutcome.card.mergedInto) !== JSON.stringify(newOutcome.card.mergedInto)
    || JSON.stringify(oldOutcome.card.binds) !== JSON.stringify(newOutcome.card.binds)) {
    return { ok: false, message: "card judgments cannot be rewritten through a prose save" };
  }
  const oldSpan = spanOf(oldActive.sequenceId);
  const newSpan = spanOf(newActive.sequenceId);
  if (oldSpan === null || newSpan === null) return { ok: false, message: "active definition span is unavailable" };
  const oldBytes = Buffer.from(persisted, "utf8");
  const newBytes = Buffer.from(edited, "utf8");
  if (!oldBytes.subarray(0, oldSpan.start).equals(newBytes.subarray(0, newSpan.start))
    || !oldBytes.subarray(oldSpan.end).equals(newBytes.subarray(newSpan.end))) {
    return { ok: false, message: "only active definition prose may be edited directly" };
  }
  if (oldActive.text === newActive.text) return { ok: false, message: "only active definition prose may change through a card save" };
  return { ok: true, ...card, before: oldActive.text, after: newActive.text };
}

function validDefinitionRevision(
  revision: NonNullable<WorkbenchDocumentSaveRequest["definitionRevision"]>,
): boolean {
  if (revision.editKind === "clarify") return revision.drift === null;
  if (revision.drift === null || !["narrow", "widen"].includes(revision.editKind)) return false;
  const likelihood = canonicalDecimal(revision.drift.likelihood);
  if (likelihood === null || Number(likelihood) < 0 || Number(likelihood) > 1) return false;
  if (!isRagNameForVersion(revision.drift.judge, "renown/1.1")) return false;
  if (revision.drift.basis !== null && revision.drift.basis !== undefined && !isRagNameForVersion(revision.drift.basis, "renown/1.1")) return false;
  return revision.editKind === "narrow"
    ? ["scope-narrowed", "attribute-changed", "renamed"].includes(revision.drift.kind)
    : ["scope-widened", "attribute-changed", "renamed"].includes(revision.drift.kind);
}

function atomicReplace(path: string, text: string): string | null {
  const mode = statSync(path).mode & 0o777;
  const temporary = resolve(dirname(path), `.${basename(path)}.renown-${randomBytes(10).toString("hex")}.tmp`);
  const descriptor = openSync(temporary, "wx", mode);
  try {
    writeFileSync(descriptor, text, "utf8");
    fsyncSync(descriptor);
  } finally {
    closeSync(descriptor);
  }
  try {
    chmodSync(temporary, mode);
    renameSync(temporary, path);
  } catch (error) {
    try { unlinkSync(temporary); } catch { /* best-effort cleanup */ }
    throw error;
  }
  try {
    const directory = openSync(dirname(path), "r");
    try { fsyncSync(directory); } finally { closeSync(directory); }
  } catch (error) {
    // The atomic rename already completed. Report durability uncertainty as a
    // warning instead of claiming the save failed while leaving changed bytes.
    return `Renown: document was replaced, but its directory could not be synchronized (${error instanceof Error ? error.message : String(error)}).`;
  }
  return null;
}

/**
 * Host-neutral `.rn` save orchestration used by both Renown shells after the
 * shared workbench boundary is ratified. Definition cards remain append-only
 * semantic operations and are never overwritten by this ordinary save path.
 */
export function saveWorkbenchDocument(request: WorkbenchDocumentSaveRequest): WorkbenchDocumentSaveOutcome {
  if (typeof request.text !== "string" || !SHA256.test(request.versionToken)) {
    return failure("invalid-request", request.path, "Renown: document saves require text and a SHA-256 version token.");
  }
  const resolved = resolveDocument(request.corpusRoot, request.path);
  if (!resolved.ok) return resolved;
  const environment = request.env ?? process.env;
  let persisted: string;
  try {
    persisted = readFileSync(resolved.absolutePath, "utf8");
  } catch (error) {
    return failure("missing-document", resolved.relativePath, `Renown: document cannot be read (${error instanceof Error ? error.message : String(error)}).`);
  }
  const currentVersionToken = digest(persisted);
  if (currentVersionToken !== request.versionToken) {
    return failure("conflict", resolved.relativePath, "Renown: the document changed outside this editor; reload before saving.", { currentVersionToken });
  }
  if (persisted === request.text) {
    return {
      ok: true,
      path: resolved.relativePath,
      text: persisted,
      versionToken: currentVersionToken,
      definitionCommit: null,
      commit: null,
      saveCommit: "unchanged",
      warnings: [],
    };
  }
  const cardHandle = registeredCard(resolved.root, resolved.relativePath, environment);
  if (cardHandle !== null) {
    const analyzed = analyzeDefinitionCardEdit(resolved.root, resolved.absolutePath, persisted, request.text, environment);
    if (!analyzed.ok) return failure("validation", resolved.relativePath, `Renown: definition save rejected (${analyzed.message}).`, { handle: cardHandle.handle });
    if (request.definitionRevision === undefined) {
      return failure(
        "definition-revision-required",
        resolved.relativePath,
        `Renown: ^${cardHandle.handle} is a definition card; classify and append its revision instead of overwriting history.`,
        { handle: cardHandle.handle },
      );
    }
    if (!validDefinitionRevision(request.definitionRevision)) {
      return failure("invalid-request", resolved.relativePath, "Renown: the definition revision classification or drift judgment is invalid.", { handle: cardHandle.handle });
    }
    if (analyzed.before === null && (request.definitionRevision.editKind !== "clarify" || request.definitionRevision.drift !== null)) {
      return failure("invalid-request", resolved.relativePath, "Renown: a first definition is created without a drift judgment.", { handle: cardHandle.handle });
    }
    const minted = mintDefinitionVersion(
      resolved.root,
      cardHandle.handle,
      resolved.relativePath,
      analyzed.after,
      request.definitionRevision.editKind,
      request.definitionRevision.drift,
    );
    if (!minted.ok) return failure("definition-write-failed", resolved.relativePath, minted.message, { handle: cardHandle.handle });
    let source: string;
    try { source = readFileSync(resolved.absolutePath, "utf8"); }
    catch (error) {
      return failure("write-failed", resolved.relativePath, `Renown: committed definition cannot be reread (${error instanceof Error ? error.message : String(error)}).`, { handle: cardHandle.handle });
    }
    return {
      ok: true,
      path: resolved.relativePath,
      text: source,
      versionToken: digest(source),
      definitionCommit: minted.commit,
      commit: minted.commit,
      saveCommit: "committed",
      warnings: [],
    };
  }
  const analysis = analyzeAuthoringDocument(resolved.root, resolved.absolutePath, request.text, environment);
  if (!analysis.ok) return failure("validation", resolved.relativePath, analysis.message);
  const frozen = [...new Set(analysis.occurrences.filter((occurrence) => occurrence.frozen).map((occurrence) => occurrence.handle))].sort();
  if (frozen.length > 0) {
    return failure("frozen-definition", resolved.relativePath, `Renown: frozen definition(s) cannot receive new uses: ${frozen.map((handle) => `^${handle}`).join(", ")}.`);
  }

  const missing = analysis.obligations.filter((obligation) => obligation.state.kind === "missing-card");
  let definitionCommit: string | null = null;
  if (missing.length > 0) {
    const created = ensureCanonicalDefinitionCards(resolved.root, missing.map((obligation) => ({ handle: obligation.handle })), {
      operation: "save-document-definitions",
      subject: `chore(renown): define rags for ${resolved.relativePath}`,
    });
    if (!created.ok) return failure("definition-write-failed", resolved.relativePath, created.message);
    definitionCommit = created.commit;
  }

  // Definition publication may run hooks or take time. Re-check the exact
  // working bytes immediately before replacing them.
  let durabilityWarning: string | null;
  try {
    const current = readFileSync(resolved.absolutePath, "utf8");
    const token = digest(current);
    if (token !== request.versionToken) {
      return failure("conflict", resolved.relativePath, "Renown: the document changed while its definition obligations were being prepared; reload before saving.", { currentVersionToken: token });
    }
    durabilityWarning = atomicReplace(resolved.absolutePath, request.text);
  } catch (error) {
    return failure("write-failed", resolved.relativePath, `Renown: document could not be replaced atomically (${error instanceof Error ? error.message : String(error)}).`);
  }

  const warnings: string[] = durabilityWarning === null ? [] : [durabilityWarning];
  const recorded = recordLooseHead(resolved.absolutePath);
  const attachmentPaths: string[] = [];
  if (!recorded.ok) warnings.push(recorded.message);
  else if (recorded.value.changed) attachmentPaths.push(resolve(resolved.root, RND_SEQUENCE_INDEX_FILE));

  let commit: string | null = null;
  let saveCommit: WorkbenchDocumentSaveSuccess["saveCommit"] = request.settings.saveCommits ? "unchanged" : "disabled";
  if (request.settings.saveCommits && recorded.ok) {
    const committed = commitDirectDocumentSave({
      corpusRoot: resolved.root,
      absolutePath: resolved.absolutePath,
      snapshot: Buffer.from(request.text, "utf8"),
      attachmentPaths,
      metadata: request.settings.metadata,
      validators: request.settings.validators,
    });
    if (committed !== null) {
      if (committed.ok) {
        commit = committed.commit;
        saveCommit = "committed";
      } else {
        warnings.push(committed.message);
        saveCommit = "queued";
      }
    }
  }
  return {
    ok: true,
    path: resolved.relativePath,
    text: request.text,
    versionToken: digest(request.text),
    definitionCommit,
    commit,
    saveCommit,
    warnings,
  };
}
