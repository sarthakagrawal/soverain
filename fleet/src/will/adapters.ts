import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { willDigest } from "./canonical.ts";
import type { AdapterLifecycle } from "./experiments.ts";

export type WillAdapterSource = "renown" | "writ" | "harkness" | "sprint" | "fleet" | "find-tradeoffs" | "subagent" | "darksight" | "shore" | "product-telemetry" | "memore" | "harken" | "written" | "print";

export interface WillAdapterRecord {
  readonly source: WillAdapterSource;
  readonly adapterId: string;
  readonly evidence: string;
  readonly lifecycle: AdapterLifecycle;
  readonly availability: "available" | "dormant" | "opt-in" | "synthetic-only";
  readonly authority: "none";
  readonly reason: string;
}

const DEFINITIONS: readonly Omit<WillAdapterRecord, "availability" | "reason">[] = [
  { source: "renown", adapterId: "will.renown.receipts", evidence: "exact definition revisions, occurrences, receipts and drift", lifecycle: "shadow", authority: "none" },
  { source: "writ", adapterId: "will.writ.history", evidence: "stable work identity, snapshots and history", lifecycle: "shadow", authority: "none" },
  { source: "harkness", adapterId: "will.harkness.audit", evidence: "authorized operation decisions with advisory enforcement label", lifecycle: "shadow", authority: "none" },
  { source: "sprint", adapterId: "will.sprint.runs", evidence: "frozen runs, steps, judgments and proposals", lifecycle: "discovered", authority: "none" },
  { source: "fleet", adapterId: "will.fleet.outcomes", evidence: "compatibility, approval and activation outcome receipts", lifecycle: "shadow", authority: "none" },
  { source: "find-tradeoffs", adapterId: "will.tradeoffs.feedback", evidence: "explicit usefulness and recommendation feedback", lifecycle: "shadow", authority: "none" },
  { source: "subagent", adapterId: "will.subagent.outcomes", evidence: "verified task outcome, delegation envelope and downstream reuse", lifecycle: "shadow", authority: "none" },
  { source: "darksight", adapterId: "will.darksight.operations", evidence: "parity debt and repair outcomes", lifecycle: "shadow", authority: "none" },
  { source: "shore", adapterId: "will.shore.resolution", evidence: "opted-in resolution and calibration outcomes", lifecycle: "discovered", authority: "none" },
  { source: "product-telemetry", adapterId: "will.product.telemetry", evidence: "settled revenue, refund and qualified usage", lifecycle: "discovered", authority: "none" },
  { source: "memore", adapterId: "will.memore.guidance", evidence: "guidance applicability", lifecycle: "discovered", authority: "none" },
  { source: "harken", adapterId: "will.harken.consent", evidence: "consent outcomes", lifecycle: "discovered", authority: "none" },
  { source: "written", adapterId: "will.written.publication", evidence: "publication outcomes", lifecycle: "discovered", authority: "none" },
  { source: "print", adapterId: "will.print.recurrence", evidence: "recurrence outcomes", lifecycle: "discovered", authority: "none" },
];

function capabilityStatus(root: string, id: string): string | null {
  try {
    const ledger = JSON.parse(readFileSync(join(root, "fleet/reports/capabilities.json"), "utf8")) as { capabilities?: readonly { id?: string; status?: string }[] };
    return ledger.capabilities?.find((item) => item.id === id)?.status ?? null;
  } catch {
    return null;
  }
}

export function discoverWillAdapters(root: string): readonly WillAdapterRecord[] {
  return Object.freeze(DEFINITIONS.map((definition): WillAdapterRecord => {
    if (["memore", "harken", "written", "print", "sprint"].includes(definition.source)) {
      const ids: Partial<Record<WillAdapterSource, string>> = { memore: "memore-m5", sprint: "sprint-m6", harken: "harken-m7", written: "written-m8", print: "print" };
      const id = ids[definition.source];
      const status = id ? capabilityStatus(root, id) : null;
      if (status !== "implemented-and-verified") return { ...definition, availability: "dormant", reason: `capability ${id ?? definition.source} is not implemented-and-verified` };
    }
    if (definition.source === "shore") return { ...definition, availability: "opt-in", reason: "personal evidence is excluded without an explicit grant" };
    if (definition.source === "product-telemetry") return { ...definition, availability: "synthetic-only", reason: "no common consented revenue or usage feed exists" };
    const expectedPaths: Partial<Record<WillAdapterSource, string>> = {
      renown: "packages/renown-core", writ: "packages/writ-core", harkness: "packages/harkness-run", fleet: "fleet", "find-tradeoffs": "genAI-tradeoffs/tradeoffs.csv", subagent: "subagent", darksight: "products/darksight",
    };
    const expected = expectedPaths[definition.source];
    return { ...definition, availability: expected && existsSync(join(root, expected)) ? "available" : "dormant", reason: expected && existsSync(join(root, expected)) ? "source detected; shadow only" : "source not detected" };
  }));
}

export function adapterInventoryDigest(records: readonly WillAdapterRecord[]): string {
  return willDigest([...records].sort((left, right) => left.adapterId.localeCompare(right.adapterId)));
}
