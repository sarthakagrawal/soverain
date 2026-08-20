import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { stableJson } from "../src/util.ts";
import { inventoryDarksight } from "./inventory.ts";
import type { DarksightInventory, DarksightParityState, ParityBaseline, ParityDebt, ParityStateName } from "./model.ts";

const DAY_MS = 24 * 60 * 60 * 1000;

export function parityStatePath(root: string): string {
  return join(root, "fleet/.local/darksight-state.json");
}

export function readParityState(root: string): DarksightParityState | null {
  const path = parityStatePath(root);
  if (!existsSync(path)) return null;
  return JSON.parse(readFileSync(path, "utf8")) as DarksightParityState;
}

function debtState(issue: DarksightInventory["issues"][number], detectedAt: string, now: string): Exclude<ParityStateName, "current"> {
  if (Date.parse(now) >= Date.parse(detectedAt) + DAY_MS) return "sla-breached";
  if (issue.kind === "shared-semantics-missing") return "blocked-protected";
  if (issue.kind === "presentation-missing") return "presentation-debt";
  return "failed";
}

function aggregate(debts: readonly ParityDebt[]): ParityStateName {
  if (debts.length === 0) return "current";
  if (debts.some((item) => item.state === "sla-breached")) return "sla-breached";
  if (debts.some((item) => item.state === "blocked-protected")) return "blocked-protected";
  if (debts.some((item) => item.state === "repairing")) return "repairing";
  if (debts.some((item) => item.state === "failed")) return "failed";
  return "presentation-debt";
}

export function reconcileDarksight(root: string, options: { readonly now?: string; readonly write?: boolean } = {}): { readonly inventory: DarksightInventory; readonly state: DarksightParityState } {
  const now = options.now ?? new Date().toISOString();
  const inventory = inventoryDarksight(root, now);
  const previous = readParityState(root);
  const priorDebt = new Map((previous?.debts ?? []).map((item) => [item.id, item]));
  const debts: ParityDebt[] = inventory.issues.map((issue) => {
    const prior = priorDebt.get(issue.id);
    const detectedAt = prior?.detectedAt ?? now;
    return {
      id: issue.id,
      capabilityId: issue.capabilityId ?? null,
      reason: issue.kind,
      state: debtState(issue, detectedAt, now),
      detectedAt,
      dueAt: new Date(Date.parse(detectedAt) + DAY_MS).toISOString(),
      attempts: prior?.attempts ?? 0,
      lastAttemptAt: prior?.lastAttemptAt ?? null,
      evidence: issue.evidence,
    };
  }).sort((a, b) => a.id.localeCompare(b.id));
  const baseline: ParityBaseline = {
    schemaVersion: 1,
    renownVersion: inventory.renownVersion,
    renownSourceDigest: inventory.renownSourceDigest,
    catalogDigest: inventory.catalogDigest,
    adapterDigest: inventory.adapterDigest,
    observedAt: now,
  };
  const state: DarksightParityState = { schemaVersion: 1, reconciledAt: now, baseline, state: aggregate(debts), debts };
  if (options.write) {
    mkdirSync(join(root, "fleet/.local"), { recursive: true });
    writeFileSync(parityStatePath(root), stableJson(state), { encoding: "utf8", mode: 0o600 });
  }
  return { inventory, state };
}

export function parityStatus(state: DarksightParityState): string {
  const counts = new Map<string, number>();
  for (const debt of state.debts) counts.set(debt.state, (counts.get(debt.state) ?? 0) + 1);
  const detail = [...counts.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([name, count]) => `${name}=${String(count)}`).join(", ");
  return `Darksight parity: ${state.state}; Renown ${state.baseline.renownVersion}; ${String(state.debts.length)} debt(s)${detail.length === 0 ? "" : ` (${detail})`}.`;
}
