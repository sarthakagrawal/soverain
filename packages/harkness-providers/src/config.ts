/**
 * {<What a user writes down to say which model access they already pay for. The
 * field set follows a mixed-vendor configuration he ran to completion over five
 * cycles: per-provider timeouts, a concurrency cap, and per-role model choices —
 * except that roles are tiers here. ^module ^config ^source(athena-harkness-config)>}
 *
 * {<A configuration names an environment variable and never a key. Nothing in
 * this package has a field a secret could be written into, which is a property
 * worth keeping when a config file is the thing people paste into an issue.
 * ^no-secrets ^invariant>}
 */
import { type } from "arktype";
import { TIERS, type Tier } from "@soverain/harkness-protocol/tier";

import { CATALOG, type ProviderDescriptor } from "./catalog.js";

export const CONFIG_VERSION = "harkness-providers@1";

export interface ProviderSetting {
  readonly id: string;
  readonly enabled?: boolean;
  readonly timeoutMs?: number;
  readonly baseUrl?: string;
  readonly apiKeyEnv?: string;
  readonly binary?: string;
  readonly ceiling?: Tier;
  /** {<Per-tier model strings, which is where a user pins what they actually have. ^field>} */
  readonly models?: Readonly<Partial<Record<Tier, string>>>;
}

export interface ProvidersConfig {
  readonly version: string;
  readonly providers: readonly ProviderSetting[];
  /** {<How many moves the caller may run at once; a cap the conductor honours. ^field>} */
  readonly concurrency: number;
  /** {<Preference order by id; anything unnamed sorts after, by cost. ^field>} */
  readonly order?: readonly string[];
}

export const ProviderSettingWire = type({
  id: "string > 0",
  "enabled?": "boolean",
  "timeoutMs?": "number % 1 > 0",
  "baseUrl?": "string > 0",
  "apiKeyEnv?": "string > 0",
  "binary?": "string > 0",
  "ceiling?": "'referee' | 'builder' | 'judge'",
  "models?": {
    "referee?": "string",
    "builder?": "string",
    "judge?": "string",
  },
});

export const ProvidersConfigWire = type({
  version: "string > 0",
  providers: ProviderSettingWire.array(),
  concurrency: "number % 1 > 0",
  "order?": "string[]",
});

/** {<Nothing but the mock is on by default, so an unconfigured install runs offline and says so. ^constant>} */
export const DEFAULT_CONFIG: ProvidersConfig = Object.freeze({
  version: CONFIG_VERSION,
  providers: Object.freeze([Object.freeze({ id: "mock", enabled: true })]),
  concurrency: 3,
});

export type ConfigOutcome =
  | { readonly ok: true; readonly config: ProvidersConfig }
  | { readonly ok: false; readonly reason: string };

export function parseConfig(value: unknown): ConfigOutcome {
  const checked = ProvidersConfigWire(value);
  if (checked instanceof type.errors) return { ok: false, reason: checked.summary };
  if (checked.version !== CONFIG_VERSION) {
    return { ok: false, reason: `unknown config version ${checked.version}, expected ${CONFIG_VERSION}` };
  }
  const seen = new Set<string>();
  for (const provider of checked.providers) {
    if (seen.has(provider.id)) return { ok: false, reason: `provider ${provider.id} is configured twice` };
    seen.add(provider.id);
  }
  return { ok: true, config: checked as ProvidersConfig };
}

/**
 * {<Catalog plus settings. A setting for an unknown id is dropped rather than
 * invented into a descriptor, because a provider whose family nobody knows has no
 * adapter to run it. ^function ^merge>}
 */
export function descriptorsFrom(config: ProvidersConfig): readonly ProviderDescriptor[] {
  const merged: ProviderDescriptor[] = [];
  for (const setting of config.providers) {
    if (setting.enabled === false) continue;
    const base = CATALOG.find((entry) => entry.id === setting.id);
    if (base === undefined) continue;
    const models: Record<Tier, string> = { ...base.models };
    for (const tier of TIERS) {
      const pinned = setting.models?.[tier];
      if (pinned !== undefined) models[tier] = pinned;
    }
    merged.push(
      Object.freeze({
        ...base,
        models: Object.freeze(models),
        ...(setting.binary === undefined ? {} : { binary: setting.binary }),
        ...(setting.baseUrl === undefined ? {} : { baseUrl: setting.baseUrl }),
        ...(setting.apiKeyEnv === undefined ? {} : { apiKeyEnv: setting.apiKeyEnv }),
        ...(setting.ceiling === undefined ? {} : { ceiling: setting.ceiling }),
        ...(setting.timeoutMs === undefined ? {} : { defaultTimeoutMs: setting.timeoutMs }),
      }),
    );
  }
  return Object.freeze(merged);
}
