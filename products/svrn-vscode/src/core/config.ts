import type { Dirent, Stats } from "node:fs";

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

export const DEFAULT_CONFIG = "not implemented: DEFAULT_CONFIG";

export function parseConfig(_text: string, _home: string): { config: SvrnConfig | null; diagnostics: readonly Diagnostic[] } {
  throw new Error("not implemented: parseConfig");
}

export function initializeConfig(_workspace: string, _fs?: Partial<FsPort>): { path: string; created: boolean } {
  throw new Error("not implemented: initializeConfig");
}
