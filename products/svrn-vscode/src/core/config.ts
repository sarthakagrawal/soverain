import * as nodeFs from "node:fs";
import type { Dirent, Stats } from "node:fs";
import { isAbsolute, join } from "node:path";

export type DiagnosticClass =
  | "unknown-key" | "bad-value" | "unknown-kind" | "unknown-form" | "duplicate-id"
  | "unknown-target" | "relative-path" | "missing-sub-address" | "rule-rag-not-action"
  | "missing-effects" | "empty-config" | "invalid-record" | "duplicate-record"
  | "missing-project" | "rnd-unreadable" | "instruction-with-uncertainty"
  | "debatable-in-md-target" | "malformed-region" | "unchanged-no-write"
  | "no-agent-record" | "outside-declared-roots" | "symlink-escape" | "dangling-symlink"
  | "duplicate-path" | "registry-retype-blocked" | "not-open" | "no-recommendation"
  | "empty-alternative" | "stale" | "untrusted";

export interface Diagnostic {
  readonly class: DiagnosticClass;
  readonly message: string;
  readonly path?: string;
  readonly startByte?: number;
  readonly endByte?: number;
}

export type TargetKind = "markdown-region" | "agent-definition" | "proposal-inbox";
export type TargetForm = "md" | "mixed" | "md+rn" | "rn";
export type SettledWhen = "unrated-or-one" | "explicit-one" | "action-rag";

export interface PropagationTarget {
  readonly id: string;
  readonly kind: TargetKind;
  readonly form: TargetForm;
  readonly path: string;
}

export interface PropagationRule {
  readonly id: string;
  readonly when: readonly string[];
  readonly to: readonly string[];
}

export interface SvrnConfig {
  readonly naming: { readonly stack: string; readonly workspace: string };
  readonly decider: string;
  readonly decisions: { readonly format: "three-way" | "free"; readonly projects: readonly string[] };
  readonly propagation: { readonly mode: "projection" | "verbatim"; readonly onSave: "ask" | "always" | "never"; readonly settledWhen: SettledWhen };
  readonly compile: { readonly settledForm: "md"; readonly debatableForm: "rn"; readonly briefExtension: ".rn" | ".rnd" };
  readonly registry: { readonly continuousAssessment: "on" | "off" };
  readonly rulings: { readonly asEngagements: "on" | "off" };
  readonly inbox: { readonly afterYes: "implement" | "triage" | "none" };
  readonly effects: ReadonlySet<string>;
  readonly targets: readonly PropagationTarget[];
  readonly rules: readonly PropagationRule[];
}

export interface FsPort {
  readFileSync(path: string, encoding: "utf8"): string;
  writeFileSync(path: string, data: string, encoding?: "utf8"): void;
  renameSync(from: string, to: string): void;
  unlinkSync(path: string): void;
  mkdirSync(path: string, options?: { recursive?: boolean }): string | undefined;
  readdirSync(path: string, options?: { withFileTypes?: boolean }): string[] | Dirent[];
  lstatSync(path: string): Stats;
  realpathSync(path: string): string;
}

export const DEFAULT_CONFIG = `{<record: svrn-config
schema: svrn/config@1
naming.stack: SVRN3
naming.workspace: SVRN-sarthak
decider: Sarthak
decisions.format: three-way
decisions.projects: ~/dev/soverain2
propagation.mode: projection
propagation.onSave: ask
propagation.settledWhen: unrated-or-one
compile.settledForm: md
compile.debatableForm: rn
compile.briefExtension: .rn
registry.continuousAssessment: on
rulings.asEngagements: on
inbox.afterYes: implement
^svrn-config>}

{<record: effects
schema: renown/effects@1
adapter: svrn3
rags: to | no-propagate | instruction | agent-definition | design-question | product-philosophy | design-philosophy | philosophy | principle
^effects>}

{<record: propagation-target
schema: svrn/propagation-target@1
id: claude-global
kind: markdown-region
form: md+rn
path: ~/.claude/CLAUDE.md
^propagation-target>}

{<record: propagation-target
schema: svrn/propagation-target@1
id: codex-global
kind: markdown-region
form: md+rn
path: ~/.codex/AGENTS.md
^propagation-target>}

{<record: propagation-target
schema: svrn/propagation-target@1
id: claude-agents
kind: agent-definition
form: mixed
path: ~/.claude/agents
^propagation-target>}

{<record: propagation-target
schema: svrn/propagation-target@1
id: soverain2
kind: proposal-inbox
form: rn
path: ~/dev/soverain2/svrn-inbox
^propagation-target>}

{<record: propagation-rule
schema: svrn/propagation-rule@1
id: philosophy-everywhere
when: product-philosophy | design-philosophy | philosophy | principle
to: claude-global, codex-global
^propagation-rule>}
`;

interface ParsedBlock {
  readonly rag: string;
  readonly fields: Readonly<Record<string, string>>;
}

function blocks(text: string): readonly ParsedBlock[] {
  const found: ParsedBlock[] = [];
  for (const match of text.matchAll(/\{<([\s\S]*?)\^([a-z][a-z0-9_-]*)>}\s*/g)) {
    const fields: Record<string, string> = {};
    for (const line of (match[1] ?? "").split(/\r?\n/)) {
      const colon = line.indexOf(":");
      if (colon <= 0) continue;
      const key = line.slice(0, colon).trim();
      if (fields[key] === undefined) fields[key] = line.slice(colon + 1).trim();
    }
    found.push({ rag: match[2] ?? "", fields });
  }
  return found;
}

function diagnostic(kind: DiagnosticClass, message: string): Diagnostic {
  return { class: kind, message };
}

function list(value: string | undefined, separator: RegExp): string[] {
  return (value ?? "").split(separator).map((entry) => entry.trim().replace(/^\^/, "")).filter(Boolean);
}

function expand(path: string, home: string): string {
  return path === "~" ? home : path.startsWith("~/") ? join(home, path.slice(2)) : path;
}

export function parseConfig(_text: string, _home: string): { config: SvrnConfig | null; diagnostics: readonly Diagnostic[] } {
  const text = _text;
  const home = _home;
  const parsed = blocks(text);
  const configBlock = parsed.find((block) => block.fields["record"] === "svrn-config" && block.fields["schema"] === "svrn/config@1");
  if (configBlock === undefined) return { config: null, diagnostics: [diagnostic("empty-config", "svrn/config@1 record is absent")] };
  const diagnostics: Diagnostic[] = [];
  const known = new Set([
    "record", "schema", "naming.stack", "naming.workspace", "decider", "decisions.format", "decisions.projects",
    "propagation.mode", "propagation.onSave", "propagation.settledWhen", "compile.settledForm", "compile.debatableForm",
    "compile.briefExtension", "registry.continuousAssessment", "rulings.asEngagements", "inbox.afterYes",
  ]);
  for (const key of Object.keys(configBlock.fields)) if (!known.has(key)) diagnostics.push(diagnostic("unknown-key", `unknown config key: ${key}`));
  const closed = (key: string, values: readonly string[], fallback: string): string => {
    const value = configBlock.fields[key] ?? fallback;
    if (!values.includes(value)) diagnostics.push(diagnostic("bad-value", `${key} has bad value ${value}`));
    return values.includes(value) ? value : fallback;
  };
  const effectsBlock = parsed.find((block) => block.fields["record"] === "effects" && block.fields["schema"] === "renown/effects@1");
  if (effectsBlock === undefined) diagnostics.push(diagnostic("missing-effects", "one renown/effects@1 record is required"));
  const effects = new Set(list(effectsBlock?.fields["rags"], /\|/));
  const targets: PropagationTarget[] = [];
  const ids = new Set<string>();
  for (const block of parsed.filter((item) => item.fields["record"] === "propagation-target")) {
    const id = block.fields["id"] ?? "";
    if (id === "" || ids.has(id)) diagnostics.push(diagnostic("duplicate-id", `target id is empty or duplicated: ${id}`));
    ids.add(id);
    const rawKind = block.fields["kind"] ?? "";
    const rawForm = block.fields["form"] ?? "";
    const kinds: readonly TargetKind[] = ["markdown-region", "agent-definition", "proposal-inbox"];
    const forms: readonly TargetForm[] = ["md", "mixed", "md+rn", "rn"];
    if (!kinds.includes(rawKind as TargetKind)) diagnostics.push(diagnostic("unknown-kind", `unknown target kind: ${rawKind}`));
    if (!forms.includes(rawForm as TargetForm)) diagnostics.push(diagnostic("unknown-form", `unknown target form: ${rawForm}`));
    const rawPath = block.fields["path"] ?? "";
    if (!(rawPath.startsWith("~/") || isAbsolute(rawPath))) diagnostics.push(diagnostic("relative-path", `target path is relative: ${rawPath}`));
    targets.push({ id, kind: (kinds.includes(rawKind as TargetKind) ? rawKind : "markdown-region") as TargetKind, form: (forms.includes(rawForm as TargetForm) ? rawForm : "md") as TargetForm, path: expand(rawPath, home) });
  }
  const byId = new Map(targets.map((target) => [target.id, target]));
  const rules: PropagationRule[] = [];
  for (const block of parsed.filter((item) => item.fields["record"] === "propagation-rule")) {
    const id = block.fields["id"] ?? "";
    if (id === "" || ids.has(id)) diagnostics.push(diagnostic("duplicate-id", `rule id is empty or duplicated: ${id}`));
    ids.add(id);
    const when = list(block.fields["when"], /\|/);
    const to = list(block.fields["to"], /,/);
    for (const rag of when) if (!effects.has(rag)) diagnostics.push(diagnostic("rule-rag-not-action", `rule ${id} names undeclared action rag ${rag}`));
    for (const address of to) {
      const [targetId, subAddress] = address.split("/", 2);
      const target = byId.get(targetId ?? "");
      if (target === undefined) diagnostics.push(diagnostic("unknown-target", `rule ${id} names unknown target ${address}`));
      else if (target.kind === "agent-definition" && (subAddress ?? "") === "") diagnostics.push(diagnostic("missing-sub-address", `rule ${id} must sub-address ${target.id}`));
    }
    rules.push({ id, when, to });
  }
  const f = configBlock.fields;
  const config: SvrnConfig = {
    naming: { stack: f["naming.stack"] ?? "SVRN3", workspace: f["naming.workspace"] ?? "SVRN-sarthak" },
    decider: f["decider"] ?? "Sarthak",
    decisions: { format: closed("decisions.format", ["three-way", "free"], "three-way") as "three-way" | "free", projects: list(f["decisions.projects"], /\s*[,|]\s*/).map((path) => expand(path, home)) },
    propagation: {
      mode: closed("propagation.mode", ["projection", "verbatim"], "projection") as "projection" | "verbatim",
      onSave: closed("propagation.onSave", ["ask", "always", "never"], "ask") as "ask" | "always" | "never",
      settledWhen: closed("propagation.settledWhen", ["unrated-or-one", "explicit-one", "action-rag"], "unrated-or-one") as SettledWhen,
    },
    compile: {
      settledForm: closed("compile.settledForm", ["md"], "md") as "md",
      debatableForm: closed("compile.debatableForm", ["rn"], "rn") as "rn",
      briefExtension: closed("compile.briefExtension", [".rn", ".rnd"], ".rn") as ".rn" | ".rnd",
    },
    registry: { continuousAssessment: closed("registry.continuousAssessment", ["on", "off"], "on") as "on" | "off" },
    rulings: { asEngagements: closed("rulings.asEngagements", ["on", "off"], "on") as "on" | "off" },
    inbox: { afterYes: closed("inbox.afterYes", ["implement", "triage", "none"], "implement") as "implement" | "triage" | "none" },
    effects, targets, rules,
  };
  return { config, diagnostics };
}

export function initializeConfig(_workspace: string, _fs?: Partial<FsPort>): { path: string; created: boolean } {
  const fs = { ...nodeFs, ..._fs } as FsPort;
  const path = join(_workspace, "svrn", "config.rn");
  try { fs.lstatSync(path); return { path, created: false }; } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  fs.mkdirSync(join(_workspace, "svrn"), { recursive: true });
  fs.writeFileSync(path, DEFAULT_CONFIG, "utf8");
  return { path, created: true };
}
