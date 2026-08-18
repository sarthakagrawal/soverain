import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type * as vscode from "vscode";

import { canonicalDecimal, ragNamePattern } from "../../../packages/renown-core/src/index.ts";
import { loadRegistryEnvironment } from "../../../packages/renown-index/src/registry.ts";
import { readCard } from "../../../packages/renown-identity/src/cards.ts";
import { repositoryJudgmentAuthor, runSemanticWrite, setRepositoryJudgmentAuthor } from "./semantic-write.js";

interface RegistryShape {
  schemaVersion?: string;
  dimensions?: Record<string, unknown>;
  tags?: Record<string, unknown>;
  entities?: Record<string, { card: string; kind?: string }>;
  propositions?: Record<string, { card?: string }>;
  adapters?: Record<string, unknown>;
  poolPolicies?: Record<string, unknown>;
}

function vscodeApi(): typeof import("vscode") {
  return require("vscode") as typeof import("vscode");
}

async function authorFor(corpusRoot: string): Promise<string | null> {
  const api = vscodeApi();
  const stored = repositoryJudgmentAuthor(corpusRoot);
  if (stored !== null && ragNamePattern.test(stored)) return stored;
  const author = await api.window.showInputBox({ prompt: "Repository author atom for judge(...)", validateInput: (value) => ragNamePattern.test(value) ? null : "Use a lowercase Renown atom." });
  if (author === undefined || !ragNamePattern.test(author)) return null;
  return setRepositoryJudgmentAuthor(corpusRoot, author) ? author : null;
}

async function drift(corpusRoot: string, kind: "referent-split" | "referent-merged"): Promise<{ readonly likelihood: string; readonly author: string; readonly basis: string | null } | null> {
  const api = vscodeApi();
  const raw = await api.window.showInputBox({ prompt: `${kind} likelihood (0 through 1)`, value: "0.9" });
  if (raw === undefined) return null;
  const likelihood = canonicalDecimal(raw);
  if (likelihood === null || Number(likelihood) < 0 || Number(likelihood) > 1) return null;
  const author = await authorFor(corpusRoot);
  if (author === null) return null;
  const basis = await api.window.showInputBox({ prompt: "Optional basis atom" });
  if (basis !== undefined && basis.length > 0 && !ragNamePattern.test(basis)) return null;
  return { likelihood, author, basis: basis === undefined || basis.length === 0 ? null : basis };
}

export function buildFrozenDefinitionSource(
  source: string,
  operation: "split" | "merge",
  targets: readonly string[],
  judgment: { readonly likelihood: string; readonly author: string; readonly basis: string | null },
): string | null {
  const active = /\^def-v(\d+)\(active\)/;
  const match = active.exec(source);
  if (match === null) return null;
  const n = Number(match[1]);
  const driftKind = operation === "split" ? "referent-split" : "referent-merged";
  const basis = judgment.basis === null ? "" : `,basis(${judgment.basis})`;
  const terminal = source.replace(active, `^def-v${String(n)}(edit(${operation}),drift(${driftKind}[${judgment.likelihood}](judge(${judgment.author})${basis})))`).trimEnd();
  const relation = operation === "split"
    ? `^split-into(${targets.join(",")},effective(def-v${String(n)}))`
    : `^merged-into(${targets[0]},effective(def-v${String(n)}))`;
  const prose = operation === "split" ? "Successors." : "Merged target.";
  return `${terminal}\n\nJudgments:\n\n{<${prose} ${relation}>}\n`;
}

async function perform(
  corpusRoot: string,
  operation: "split" | "merge",
  reload: (root: string) => void,
): Promise<void> {
  const api = vscodeApi();
  const activeDocument = api.window.activeTextEditor?.document;
  if (activeDocument?.uri.scheme === "file" && activeDocument.languageId === "renown" && activeDocument.isDirty) {
    const choice = await api.window.showWarningMessage(
      "Renown: the active Renown file has an unfinished edit. Save its normal definition revision before the identity transition?",
      { modal: true },
      "Save revision first",
      "Continue without saving",
    );
    if (choice === undefined) return;
    if (choice === "Save revision first" && !(await activeDocument.save())) return;
  }
  const environment = loadRegistryEnvironment(corpusRoot, process.env);
  if (!environment.ok) return;
  const handles = [...new Set([...environment.environment.entities.keys(), ...environment.environment.propositions.keys()].map(String))].sort();
  const handle = await api.window.showQuickPick(handles, { placeHolder: `Handle to ${operation}` });
  if (handle === undefined) return;
  const declaration = environment.environment.entities.get(handle as never) ?? environment.environment.propositions.get(handle as never);
  const cardPath = declaration?.card ?? null;
  if (cardPath === null || !existsSync(join(corpusRoot, cardPath))) return;
  const source = readFileSync(join(corpusRoot, cardPath), "utf8");
  const card = readCard(source, cardPath, handle as never, environment.environment);
  if (!card.ok || card.card.frozen) {
    void api.window.showErrorMessage(`Renown: ^${handle} is invalid or already frozen.`);
    return;
  }
  const prompt = operation === "split" ? "Successor handles, comma-separated (at least two)" : "Merge target handle";
  const entered = await api.window.showInputBox({ prompt });
  if (entered === undefined) return;
  const targets = entered.split(",").map((value) => value.trim()).filter(Boolean);
  if ((operation === "split" && targets.length < 2) || (operation === "merge" && targets.length !== 1) || targets.some((target) => !ragNamePattern.test(target) || target === handle)) {
    void api.window.showErrorMessage("Renown: invalid split/merge counterpart handles.");
    return;
  }
  const judgment = await drift(corpusRoot, operation === "split" ? "referent-split" : "referent-merged");
  if (judgment === null) return;
  const frozen = buildFrozenDefinitionSource(source, operation, targets, judgment);
  if (frozen === null) return;
  const registry = JSON.parse(readFileSync(join(corpusRoot, "renown-registry.json"), "utf8")) as RegistryShape;
  const entities = { ...(registry.entities ?? {}) };
  const propositions = { ...(registry.propositions ?? {}) };
  const writes: { path: string; contents: string; role: "card" }[] = [{ path: cardPath, contents: frozen, role: "card" }];
  for (const target of targets) {
    if (target in entities || target in propositions || target in (registry.tags ?? {})) continue;
    const counterpart = `entities/${target}.rn`;
    if (target.startsWith("prop_")) propositions[target] = { card: counterpart };
    else entities[target] = { card: counterpart };
    writes.push({ path: counterpart, contents: `# ${target}\n\nCurrent definition:\n\nundefined\n`, role: "card" });
  }
  const nextRegistry: RegistryShape = { ...registry, entities, propositions };
  const outcome = runSemanticWrite(corpusRoot, {
    operation: `definition-${operation}`,
    subject: `refactor(renown): ${operation} ${handle}`,
    writes: [...writes, { path: "renown-registry.json", contents: `${JSON.stringify(nextRegistry, null, 2)}\n`, role: "registry" }],
    metadata: { handle, counterparts: targets.join(","), likelihood: judgment.likelihood, judge: judgment.author },
  });
  if (!outcome.ok) void api.window.showErrorMessage(outcome.message);
  else reload(corpusRoot);
}

export function installDefinitionOperations(context: vscode.ExtensionContext, corpusRoot: () => string | null, reload: (root: string) => void): void {
  const api = vscodeApi();
  context.subscriptions.push(api.commands.registerCommand("renown.splitDefinition", async () => {
    const root = corpusRoot();
    if (root !== null) await perform(root, "split", reload);
  }));
  context.subscriptions.push(api.commands.registerCommand("renown.mergeDefinition", async () => {
    const root = corpusRoot();
    if (root !== null) await perform(root, "merge", reload);
  }));
}
