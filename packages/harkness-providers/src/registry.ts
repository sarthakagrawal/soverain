/**
 * {<The resolver. Above this line everything speaks in tiers; below it a tier
 * becomes a model. Nothing in this module names a vendor, a family or a model,
 * and a test greps this file to keep it that way.
 * ^module ^registry ^no-vendor-here>}
 *
 * {<Two rules make degradation honest. A move is never served above the ceiling
 * a provider declares, and a move served BELOW the tier it asked for comes back
 * carrying a reason that says so — a quiet downgrade would sell the user a
 * weaker judgment at the price of a stronger one. ^rules ^never-silent>}
 *
 * {<Nothing here throws. Every path that cannot produce an answer produces a
 * result whose outcome is a refusal, a timeout or an error, with a reason, because
 * the wire contract already made refusal first-class and a resolver that throws
 * would make the conductor's error handling the product's real policy.
 * ^never-throws ^honest-failure>}
 */
import { createHash } from "node:crypto";

import { type } from "arktype";
import { TIER_ABILITY, tierWithin, type Tier } from "@soverain/harkness-protocol/tier";
import { MoveWire, type Move, type MoveResult, type Transport } from "@soverain/harkness-protocol/move";
import type { Provenance } from "@soverain/harkness-protocol/provenance";

import { FAMILY_COST, modelFor, type ProviderDescriptor } from "./catalog.js";
import { DEFAULT_CONFIG, type ProvidersConfig } from "./config.js";
import { asTier, requirementFor } from "./requirement.js";
import type { ChatProvider, Validator } from "./chat.js";
import type { WorkspaceProvider } from "./workspace.js";

export interface ProviderEntry {
  readonly descriptor: ProviderDescriptor;
  readonly workspace?: WorkspaceProvider;
  readonly chat?: ChatProvider;
}

export interface ResolveQuery {
  readonly transport: Transport;
  readonly tier: Tier;
  /** {<The calling scope's tier. A child may not exceed its parent, as the delegation envelope already rules. ^field>} */
  readonly parentTier?: Tier;
  /** {<Off by default: a weaker answer is served only when the caller asked for that possibility. ^field>} */
  readonly allowDowngrade?: boolean;
}

export interface Resolution {
  readonly ok: true;
  readonly providerId: string;
  readonly modelId: string;
  readonly requestedTier: Tier;
  readonly servedTier: Tier;
  readonly downgraded: boolean;
  readonly adapter: string;
  readonly timeoutMs: number;
}

export type ResolveOutcome = Resolution | { readonly ok: false; readonly reason: string };

export interface MoveContext {
  readonly validators: ReadonlyMap<string, Validator>;
  /** {<Where a workspace move runs, by version index. Returning null is a refusal. ^field>} */
  readonly worktreeFor?: (versionIndex: number | undefined) => string | null;
  readonly clock?: () => string;
  readonly parentTier?: Tier;
  readonly allowDowngrade?: boolean;
  readonly systemMessage?: string;
}

export interface Registry {
  readonly entries: readonly ProviderEntry[];
  resolve(query: ResolveQuery): ResolveOutcome;
  runMove(move: Move, context: MoveContext): Promise<MoveResult>;
}

function providerFor(entry: ProviderEntry, transport: Transport): WorkspaceProvider | ChatProvider | undefined {
  return transport === "workspace" ? entry.workspace : entry.chat;
}

function digest(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

function nowIso(): string {
  return new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
}

export function createRegistry(entries: readonly ProviderEntry[], config: ProvidersConfig = DEFAULT_CONFIG): Registry {
  const order = config.order ?? [];

  function rank(entry: ProviderEntry, posture: string): number {
    const named = order.indexOf(entry.descriptor.id);
    if (named >= 0) return named;
    const cost = FAMILY_COST[entry.descriptor.family];
    return order.length + (posture === "cheapest" ? cost : 10 - cost);
  }

  const registry: Registry = Object.freeze({
    entries,

    resolve(query: ResolveQuery): ResolveOutcome {
      if (query.parentTier !== undefined && !tierWithin(query.parentTier, query.tier)) {
        return {
          ok: false,
          reason: `a move at tier ${query.tier} exceeds the calling scope's tier ${query.parentTier}`,
        };
      }
      const requirement = requirementFor(query.tier);
      const candidates = entries.filter((entry) => providerFor(entry, query.transport) !== undefined);
      if (candidates.length === 0) {
        return { ok: false, reason: `no configured provider can serve a ${query.transport} move at all` };
      }
      const sorted = [...candidates].sort((left, right) => rank(left, requirement.posture) - rank(right, requirement.posture));
      const eligible = sorted.filter((entry) => TIER_ABILITY[entry.descriptor.ceiling] >= TIER_ABILITY[query.tier]);
      const chosen = eligible[0];
      if (chosen !== undefined) {
        return {
          ok: true,
          providerId: chosen.descriptor.id,
          modelId: modelFor(chosen.descriptor, query.tier),
          requestedTier: query.tier,
          servedTier: query.tier,
          downgraded: false,
          adapter: `${chosen.descriptor.family}:${chosen.descriptor.id}`,
          timeoutMs: chosen.descriptor.defaultTimeoutMs,
        };
      }
      if (query.allowDowngrade !== true) {
        const ceilings = sorted.map((entry) => `${entry.descriptor.id}@${entry.descriptor.ceiling}`).join(", ");
        return {
          ok: false,
          reason: `no provider serves a ${query.transport} move at tier ${query.tier}; available ceilings are ${ceilings}`,
        };
      }
      const best = [...sorted].sort(
        (left, right) => TIER_ABILITY[right.descriptor.ceiling] - TIER_ABILITY[left.descriptor.ceiling],
      )[0];
      if (best === undefined) {
        return { ok: false, reason: `no provider serves a ${query.transport} move at tier ${query.tier}` };
      }
      return {
        ok: true,
        providerId: best.descriptor.id,
        modelId: modelFor(best.descriptor, best.descriptor.ceiling),
        requestedTier: query.tier,
        servedTier: best.descriptor.ceiling,
        downgraded: true,
        adapter: `${best.descriptor.family}:${best.descriptor.id}`,
        timeoutMs: best.descriptor.defaultTimeoutMs,
      };
    },

    async runMove(move: Move, context: MoveContext): Promise<MoveResult> {
      const checked = MoveWire(move);
      if (checked instanceof type.errors) {
        return { moveId: move?.moveId ?? "unknown", runId: move?.runId ?? "unknown", outcome: "error", reason: checked.summary };
      }
      const tier = asTier(move.tier);
      if (tier === null) {
        return { moveId: move.moveId, runId: move.runId, outcome: "refused", reason: `unknown tier ${move.tier}` };
      }
      const resolved = registry.resolve({
        transport: move.transport,
        tier,
        ...(context.parentTier === undefined ? {} : { parentTier: context.parentTier }),
        ...(context.allowDowngrade === undefined ? {} : { allowDowngrade: context.allowDowngrade }),
      });
      if (!resolved.ok) {
        return { moveId: move.moveId, runId: move.runId, outcome: "refused", reason: resolved.reason };
      }
      const entry = entries.find((candidate) => candidate.descriptor.id === resolved.providerId);
      if (entry === undefined) {
        return { moveId: move.moveId, runId: move.runId, outcome: "refused", reason: `provider ${resolved.providerId} vanished between resolution and dispatch` };
      }
      const timeoutMs = Math.min(move.caps.timeoutMs, resolved.timeoutMs);
      const clock = context.clock ?? nowIso;
      const provenance: Provenance = {
        adapter: resolved.adapter,
        modelId: resolved.modelId,
        tier: resolved.servedTier,
        promptDigest: digest(move.prompt),
        promptVersion: move.promptVersion,
        at: clock(),
      };
      const note = resolved.downgraded
        ? `served at tier ${resolved.servedTier} because no provider reaches tier ${resolved.requestedTier}`
        : undefined;

      try {
        if (move.transport === "workspace") {
          const cwd = context.worktreeFor?.(move.versionIndex) ?? null;
          if (cwd === null) {
            return { moveId: move.moveId, runId: move.runId, outcome: "refused", reason: "no worktree was supplied for a workspace move" };
          }
          const provider = entry.workspace;
          if (provider === undefined) {
            return { moveId: move.moveId, runId: move.runId, outcome: "refused", reason: `${resolved.providerId} cannot serve a workspace move` };
          }
          const reply = await provider.run({ tier: resolved.servedTier, cwd, prompt: move.prompt, timeoutMs });
          if (reply.kind !== "done") {
            return { moveId: move.moveId, runId: move.runId, outcome: reply.kind, reason: reply.reason, provenance };
          }
          return {
            moveId: move.moveId,
            runId: move.runId,
            outcome: "done",
            value: { diff: reply.diff, stdout: reply.stdout },
            ...(note === undefined ? {} : { reason: note }),
            provenance,
          };
        }
        const provider = entry.chat;
        if (provider === undefined) {
          return { moveId: move.moveId, runId: move.runId, outcome: "refused", reason: `${resolved.providerId} cannot serve a chat move` };
        }
        const reply = await provider.ask({
          tier: resolved.servedTier,
          messages: [
            ...(context.systemMessage === undefined ? [] : [{ role: "system" as const, content: context.systemMessage }]),
            { role: "user" as const, content: move.prompt },
          ],
          expects: move.expects,
          timeoutMs,
          ...(move.caps.maxTokens === undefined ? {} : { maxTokens: move.caps.maxTokens }),
        });
        if (reply.kind !== "done") {
          return { moveId: move.moveId, runId: move.runId, outcome: reply.kind, reason: reply.reason, provenance };
        }
        return {
          moveId: move.moveId,
          runId: move.runId,
          outcome: "done",
          value: reply.value,
          ...(note === undefined ? {} : { reason: note }),
          provenance,
        };
      } catch (error) {
        return {
          moveId: move.moveId,
          runId: move.runId,
          outcome: "error",
          reason: error instanceof Error ? error.message : String(error),
          provenance,
        };
      }
    },
  });
  return registry;
}

/**
 * {<Many moves under the configured cap. The cap is in the configuration because a
 * mixed set of providers has one, and a cap that is written down and not honoured
 * is a lie. ^function ^concurrency>}
 */
export async function runMoves(
  registry: Registry,
  moves: readonly Move[],
  context: MoveContext,
  concurrency: number,
): Promise<readonly MoveResult[]> {
  const results: MoveResult[] = new Array<MoveResult>(moves.length);
  let next = 0;
  const width = Math.max(1, Math.min(concurrency, moves.length));
  const workers = Array.from({ length: width }, async () => {
    for (;;) {
      const index = next;
      next += 1;
      const move = moves[index];
      if (move === undefined) return;
      results[index] = await registry.runMove(move, context);
    }
  });
  await Promise.all(workers);
  return Object.freeze(results);
}
