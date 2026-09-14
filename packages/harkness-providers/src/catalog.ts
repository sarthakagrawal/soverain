/**
 * {<The one place in this package where a vendor is named. Everything above the
 * resolver speaks in tiers; a descriptor here is where a tier becomes a binary,
 * a base URL and a model string. ^module ^catalog ^the-only-vendor-surface>}
 *
 * {<Three families, because a subscription and a key are different animals. An
 * agent CLI is the only route that honours a subscription, since a subscription
 * hands you an authenticated binary and never a key. ^families>}
 *
 * {<A model string is defaulted only where this repository has evidence for it.
 * Where it does not, the descriptor pins nothing, the flag is not passed, and
 * provenance records `provider-default` — an honest absence rather than an
 * invented identifier. ^defaults ^honest-absence>}
 */
import type { Tier } from "@soverain/harkness-protocol/tier";
import type { Transport } from "@soverain/harkness-protocol/move";

export const FAMILIES = ["agent-cli", "openai-compatible", "local", "mock"] as const;
export type Family = (typeof FAMILIES)[number];

/** {<What provenance records when no model was pinned. ^constant ^honest-absence>} */
export const PROVIDER_DEFAULT_MODEL = "provider-default";

/**
 * {<Flags a harkness adapter may never build. The first forces raw-API-key auth
 * and breaks a desktop OAuth session; the rest switch off the very enforcement
 * the lower half exists to supply. ^forbidden ^confine-not-disable>}
 */
export const FORBIDDEN_ARGS: readonly string[] = Object.freeze([
  "--bare",
  "--dangerously-skip-permissions",
  "--dangerously-bypass-approvals-and-sandbox",
  "--yolo",
  "--full-auto",
  "--approval-mode=yolo",
]);

export interface ProviderDescriptor {
  readonly id: string;
  readonly family: Family;
  /** {<The highest tier this provider is trusted to serve; a resolver never quietly exceeds it. ^field ^ceiling>} */
  readonly ceiling: Tier;
  readonly transports: readonly Transport[];
  /** {<Tier to model string; empty means "pass no model flag". ^field>} */
  readonly models: Readonly<Record<Tier, string>>;
  /** {<agent-cli only. ^field>} */
  readonly binary?: string;
  /** {<chat only, an OpenAI-compatible chat-completions base. ^field>} */
  readonly baseUrl?: string;
  /** {<Name of the environment variable holding the key, never the key. ^field ^no-secrets-here>} */
  readonly apiKeyEnv?: string;
  /** {<ollama's own generate wire rather than the OpenAI one. ^field>} */
  readonly nativeWire?: "ollama";
  readonly defaultTimeoutMs: number;
}

const NO_MODELS: Readonly<Record<Tier, string>> = Object.freeze({ referee: "", builder: "", judge: "" });

/**
 * {<The shipped catalog. Any of these entries can be overridden or replaced
 * from configuration; none of them is mandatory, which is the point — heat
 * degrades to what the user plugged in. ^catalog ^no-provider-is-mandatory>}
 */
export const CATALOG: readonly ProviderDescriptor[] = Object.freeze([
  Object.freeze({
    id: "claude",
    ceiling: "judge" as const,
    family: "agent-cli" as const,
    transports: Object.freeze(["workspace", "chat"] as const),
    // The three strings this repository has actually run (desk/server.ts).
    models: Object.freeze({ referee: "claude-sonnet-5", builder: "claude-opus-5", judge: "claude-fable-5-1" }),
    binary: "claude",
    defaultTimeoutMs: 900_000,
  }),
  Object.freeze({
    id: "codex",
    ceiling: "judge" as const,
    family: "agent-cli" as const,
    transports: Object.freeze(["workspace"] as const),
    models: NO_MODELS,
    binary: "codex",
    defaultTimeoutMs: 1_800_000,
  }),
  Object.freeze({
    id: "gemini",
    ceiling: "judge" as const,
    family: "agent-cli" as const,
    transports: Object.freeze(["workspace"] as const),
    models: NO_MODELS,
    binary: "gemini",
    defaultTimeoutMs: 900_000,
  }),
  Object.freeze({
    id: "openrouter",
    ceiling: "judge" as const,
    family: "openai-compatible" as const,
    transports: Object.freeze(["chat"] as const),
    models: NO_MODELS,
    baseUrl: "https://openrouter.ai/api/v1",
    apiKeyEnv: "OPENROUTER_API_KEY",
    defaultTimeoutMs: 300_000,
  }),
  Object.freeze({
    id: "together",
    ceiling: "judge" as const,
    family: "openai-compatible" as const,
    transports: Object.freeze(["chat"] as const),
    models: NO_MODELS,
    baseUrl: "https://api.together.xyz/v1",
    apiKeyEnv: "TOGETHER_API_KEY",
    defaultTimeoutMs: 300_000,
  }),
  Object.freeze({
    id: "lmstudio",
    ceiling: "builder" as const,
    family: "openai-compatible" as const,
    transports: Object.freeze(["chat"] as const),
    models: NO_MODELS,
    baseUrl: "http://localhost:1234/v1",
    // LM Studio can require a bearer token even on localhost — a per-install
    // GUI setting, so the name is read and its absence is fine.
    apiKeyEnv: "LMSTUDIO_API_KEY",
    defaultTimeoutMs: 300_000,
  }),
  Object.freeze({
    id: "ollama",
    ceiling: "referee" as const,
    family: "local" as const,
    transports: Object.freeze(["chat"] as const),
    models: NO_MODELS,
    baseUrl: "http://localhost:11434",
    nativeWire: "ollama" as const,
    defaultTimeoutMs: 300_000,
  }),
  Object.freeze({
    id: "llamacpp",
    ceiling: "referee" as const,
    family: "local" as const,
    transports: Object.freeze(["chat"] as const),
    models: NO_MODELS,
    baseUrl: "http://localhost:8080/v1",
    defaultTimeoutMs: 300_000,
  }),
  Object.freeze({
    id: "mock",
    ceiling: "judge" as const,
    family: "mock" as const,
    transports: Object.freeze(["workspace", "chat"] as const),
    models: Object.freeze({ referee: "mock-referee", builder: "mock-builder", judge: "mock-judge" }),
    defaultTimeoutMs: 1_000,
  }),
]);

/**
 * {<Relative marginal cost by family, which is how a cheapest-first posture
 * chooses. A local model costs nearly nothing to run, which is why the cheap
 * referee lives there rather than a builder. ^table ^cost>}
 */
export const FAMILY_COST: Readonly<Record<Family, number>> = Object.freeze({
  mock: 0,
  local: 1,
  "openai-compatible": 2,
  "agent-cli": 3,
});

export function descriptorFor(id: string): ProviderDescriptor | undefined {
  return CATALOG.find((entry) => entry.id === id);
}

export function modelFor(descriptor: ProviderDescriptor, tier: Tier): string {
  const pinned = descriptor.models[tier];
  return pinned === "" ? PROVIDER_DEFAULT_MODEL : pinned;
}

/**
 * {<The argv an agent CLI is launched with. `--safe-mode` rather than `--bare`
 * is a live-verified auth fact, not a preference: `--bare` forces raw-API-key
 * auth and fails "Not logged in" under a desktop OAuth session, while
 * `--safe-mode` gets the same no-customization effect and leaves auth alone.
 * ^function ^auth ^source(desk-server-ts)>}
 */
export function agentArgv(descriptor: ProviderDescriptor, tier: Tier, prompt: string): readonly string[] {
  const model = descriptor.models[tier];
  const args: string[] = [];
  if (descriptor.id === "claude") {
    args.push("--print", "--safe-mode");
    if (model !== "") args.push("--model", model);
    args.push("--output-format", "text");
  } else if (descriptor.id === "codex") {
    args.push("exec");
    if (model !== "") args.push("--model", model);
  } else {
    if (model !== "") args.push("--model", model);
    args.push("--prompt");
  }
  args.push(prompt);
  const violation = forbiddenIn(args);
  if (violation !== null) throw new Error(`harkness-providers refuses to build argv containing ${violation}`);
  return Object.freeze(args);
}

/** {<Returns the offending flag, or null. `--flag=value` is caught too. ^function>} */
export function forbiddenIn(args: readonly string[]): string | null {
  for (const arg of args) {
    for (const bad of FORBIDDEN_ARGS) {
      if (arg === bad) return bad;
      if (!bad.includes("=") && arg.startsWith(`${bad}=`)) return bad;
    }
  }
  return null;
}
