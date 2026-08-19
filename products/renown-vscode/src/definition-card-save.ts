import { existsSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import type * as vscode from "vscode";

import { canonicalDecimal, isRagNameForVersion } from "../../../packages/renown-core/src/index.ts";
import { loadRegistryEnvironment } from "../../../packages/renown-index/src/registry.ts";
import { readCard, type DefinitionVersion } from "../../../packages/renown-identity/src/cards.ts";
import {
  buildMintedCardSource,
  mintDefinitionVersion,
  type DefinitionDriftJudgment,
} from "./registry-write.js";
import { repositoryJudgmentAuthor, setRepositoryJudgmentAuthor } from "./semantic-write.js";

const validName = (value: string): boolean => isRagNameForVersion(value, "renown/1.1");

interface RegisteredCard {
  readonly handle: string;
  readonly relativePath: string;
}

function vscodeApi(): typeof import("vscode") {
  return require("vscode") as typeof import("vscode");
}

function registeredCard(corpusRoot: string, absolutePath: string): RegisteredCard | null {
  const environment = loadRegistryEnvironment(corpusRoot, process.env);
  if (!environment.ok) return null;
  const path = relative(corpusRoot, absolutePath).split(sep).join("/");
  for (const entity of environment.environment.entities.values()) if (entity.card === path) return { handle: entity.handle as string, relativePath: path };
  for (const proposition of environment.environment.propositions.values()) if (proposition.card === path) return { handle: proposition.handle as string, relativePath: path };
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

function activeProseOnlyTransition(
  persisted: string,
  edited: string,
  card: RegisteredCard,
  corpusRoot: string,
): { readonly ok: true; readonly before: string; readonly after: string } | { readonly ok: false; readonly message: string } {
  const environment = loadRegistryEnvironment(corpusRoot, process.env);
  if (!environment.ok) return { ok: false, message: "registry is unavailable" };
  const oldOutcome = readCard(persisted, card.relativePath, card.handle as never, environment.environment);
  const newOutcome = readCard(edited, card.relativePath, card.handle as never, environment.environment);
  if (!oldOutcome.ok || !newOutcome.ok) return { ok: false, message: "the edited card no longer satisfies the identity-card protocol" };
  if (oldOutcome.card.versions.length !== newOutcome.card.versions.length) return { ok: false, message: "historical versions cannot be added, removed, or rewritten directly" };
  const oldActive = oldOutcome.card.versions.find((version) => version.active);
  const newActive = newOutcome.card.versions.find((version) => version.active);
  if (oldActive === undefined || newActive === undefined || oldActive.n !== newActive.n) return { ok: false, message: "the active protocol marker cannot be rewritten directly" };
  for (let index = 0; index < oldOutcome.card.versions.length; index++) {
    const oldVersion = oldOutcome.card.versions[index]!;
    const newVersion = newOutcome.card.versions[index]!;
    if (!sameVersionProtocol(oldVersion, newVersion) || (!oldVersion.active && oldVersion.text !== newVersion.text)) return { ok: false, message: "historical or protocol ranges were changed" };
  }
  if (JSON.stringify(oldOutcome.card.sameAs) !== JSON.stringify(newOutcome.card.sameAs)
    || JSON.stringify(oldOutcome.card.splitInto) !== JSON.stringify(newOutcome.card.splitInto)
    || JSON.stringify(oldOutcome.card.mergedInto) !== JSON.stringify(newOutcome.card.mergedInto)
    || JSON.stringify(oldOutcome.card.binds) !== JSON.stringify(newOutcome.card.binds)) return { ok: false, message: "card judgments cannot be rewritten through a prose save" };
  const oldSpan = spanOf(oldActive.sequenceId);
  const newSpan = spanOf(newActive.sequenceId);
  if (oldSpan === null || newSpan === null) return { ok: false, message: "active definition span is unavailable" };
  const oldBytes = Buffer.from(persisted, "utf8");
  const newBytes = Buffer.from(edited, "utf8");
  if (!oldBytes.subarray(0, oldSpan.start).equals(newBytes.subarray(0, newSpan.start)) || !oldBytes.subarray(oldSpan.end).equals(newBytes.subarray(newSpan.end))) return { ok: false, message: "only active definition prose may be edited directly" };
  return { ok: true, before: oldActive.text, after: newActive.text };
}

function placeholderDefinition(persisted: string, edited: string): string | null {
  if (!/\nundefined\n?$/.test(persisted)) return null;
  const marker = "Current definition:";
  const oldAt = persisted.indexOf(marker);
  const newAt = edited.indexOf(marker);
  if (oldAt === -1 || newAt !== oldAt || persisted.slice(0, oldAt + marker.length) !== edited.slice(0, newAt + marker.length)) return null;
  const value = edited.slice(newAt + marker.length).trim();
  if (value.length === 0 || value === "undefined" || value.includes("^def-v")) return null;
  return value;
}

export function provablyFormOnly(before: string, after: string): boolean {
  const form = (value: string): string => value.normalize("NFC").replace(/\s+/g, " ").trim();
  return before !== after && form(before) === form(after);
}

async function judgmentAuthor(corpusRoot: string): Promise<string | null> {
  const api = vscodeApi();
  const existing = repositoryJudgmentAuthor(corpusRoot);
  if (existing !== null && validName(existing)) return existing;
  const entered = await api.window.showInputBox({ prompt: "Repository author atom for judge(...)", placeHolder: "alex-smith", validateInput: (value) => validName(value) ? null : "Use a valid Renown 1.1 atom." });
  if (entered === undefined || !validName(entered)) return null;
  return setRepositoryJudgmentAuthor(corpusRoot, entered) ? entered : null;
}

async function chooseEditKind(corpusRoot: string, before: string, after: string): Promise<{ readonly kind: "clarify" | "narrow" | "widen"; readonly drift: DefinitionDriftJudgment | null } | null> {
  const api = vscodeApi();
  const formOnly = provablyFormOnly(before, after);
  const selected = await api.window.showQuickPick<{
    readonly label: string;
    readonly description: string;
    readonly editKind: "clarify" | "narrow" | "widen";
  }>([
    { label: "Clarify", description: formOnly ? "Suggested: only normalized form changed" : "Confirm that identity is unchanged", editKind: "clarify" },
    { label: "Narrow", description: "The definition's scope becomes narrower", editKind: "narrow" },
    { label: "Widen", description: "The definition's scope becomes wider", editKind: "widen" },
  ], { placeHolder: "Classify this append-only definition revision" });
  if (selected === undefined) return null;
  if (selected.editKind === "clarify") return { kind: selected.editKind, drift: null };
  const driftKinds = selected.editKind === "narrow"
    ? ["scope-narrowed", "attribute-changed", "renamed"]
    : ["scope-widened", "attribute-changed", "renamed"];
  const driftKind = await api.window.showQuickPick(driftKinds, { placeHolder: "Validated drift kind" });
  if (driftKind === undefined) return null;
  const likelihoodRaw = await api.window.showInputBox({ prompt: "Drift likelihood (0 through 1)", value: "0.8" });
  if (likelihoodRaw === undefined) return null;
  const likelihood = canonicalDecimal(likelihoodRaw);
  if (likelihood === null || Number(likelihood) < 0 || Number(likelihood) > 1) {
    void api.window.showErrorMessage("Renown: drift likelihood must be a canonical decimal from 0 through 1.");
    return null;
  }
  const author = await judgmentAuthor(corpusRoot);
  if (author === null) return null;
  const basis = await api.window.showInputBox({ prompt: "Optional basis atom", placeHolder: "review-2026" });
  if (basis !== undefined && basis.length > 0 && !validName(basis)) {
    void api.window.showErrorMessage("Renown: basis must be a valid lowercase atom.");
    return null;
  }
  return { kind: selected.editKind, drift: { kind: driftKind, likelihood, judge: author, basis: basis === undefined || basis.length === 0 ? null : basis } };
}

async function synthesizeCardSave(corpusRoot: string, card: RegisteredCard, persisted: string, edited: string): Promise<string | null> {
  if (persisted === edited) return null;
  const first = placeholderDefinition(persisted, edited);
  let definition: string;
  let kind: "clarify" | "narrow" | "widen" = "clarify";
  let drift: DefinitionDriftJudgment | null = null;
  if (first !== null) {
    definition = first;
  } else {
    const transition = activeProseOnlyTransition(persisted, edited, card, corpusRoot);
    if (!transition.ok) throw new Error(transition.message);
    if (transition.before === transition.after) throw new Error("only active definition prose may change through a card save");
    definition = transition.after;
    const choice = await chooseEditKind(corpusRoot, transition.before, transition.after);
    if (choice === null) throw new Error("definition revision was not classified");
    kind = choice.kind;
    drift = choice.drift;
  }
  const prospective = buildMintedCardSource(persisted, definition, kind, drift);
  const committed = mintDefinitionVersion(corpusRoot, card.handle, card.relativePath, definition, kind, drift);
  if (!committed.ok) throw new Error(committed.message);
  return prospective.source;
}

export function installDefinitionCardSaves(
  context: vscode.ExtensionContext,
  corpusFor: (document: vscode.TextDocument) => string | null,
  reload: (corpusRoot: string) => void,
): void {
  const api = vscodeApi();
  const workspace = api.workspace as unknown as Record<string, unknown>;
  if (typeof workspace["onWillSaveTextDocument"] !== "function") return;
  context.subscriptions.push(api.workspace.onWillSaveTextDocument((event) => {
    if (event.document.uri.scheme !== "file" || event.document.languageId !== "renown") return;
    const corpusRoot = corpusFor(event.document);
    if (corpusRoot === null) return;
    const card = registeredCard(corpusRoot, event.document.uri.fsPath);
    if (card === null || !existsSync(event.document.uri.fsPath)) return;
    const persisted = readFileSync(event.document.uri.fsPath, "utf8");
    const edited = event.document.getText();
    if (persisted === edited) return;
    event.waitUntil(synthesizeCardSave(corpusRoot, card, persisted, edited).then((source) => {
      if (source === null) return [];
      reload(corpusRoot);
      const range = new api.Range(event.document.positionAt(0), event.document.positionAt(edited.length));
      return [api.TextEdit.replace(range, source)];
    }).catch((error) => {
      const message = `Renown: card save rejected (${error instanceof Error ? error.message : String(error)}).`;
      void api.window.showErrorMessage(message);
      throw error;
    }));
  }));
}
