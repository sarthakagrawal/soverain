import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { goodwillDigest } from "@soverain/goodwill-core";

export type AdapterLifecycle = "discovered" | "shadow" | "experiment-pass" | "fleet-review" | "canary" | "active" | "expired" | "withdrawn";

const TRANSITIONS: Readonly<Record<AdapterLifecycle, readonly AdapterLifecycle[]>> = Object.freeze({
  discovered: ["shadow", "withdrawn"], shadow: ["experiment-pass", "withdrawn"],
  "experiment-pass": ["fleet-review", "shadow", "withdrawn"], "fleet-review": ["canary", "shadow", "withdrawn"],
  canary: ["active", "shadow", "withdrawn"], active: ["expired", "withdrawn"], expired: ["shadow", "withdrawn"], withdrawn: [],
});

export function canTransitionAdapter(from: AdapterLifecycle, to: AdapterLifecycle): boolean {
  return TRANSITIONS[from].includes(to);
}

export type GoodwillAdapterSource = "renown" | "writ" | "harkness" | "sprint" | "fleet" | "find-tradeoffs" | "subagent" | "darksight" | "shore" | "product-telemetry" | "memore" | "harken" | "written" | "print";

export interface GoodwillAdapterRecord {
  readonly source: GoodwillAdapterSource;
  readonly adapterId: string;
  readonly evidence: string;
  readonly lifecycle: AdapterLifecycle;
  readonly availability: "available" | "dormant" | "opt-in" | "synthetic-only";
  readonly authority: "none";
  readonly reason: string;
}

const DEFINITIONS: readonly Omit<GoodwillAdapterRecord, "availability" | "reason">[] = [
  { source: "renown", adapterId: "goodwill.renown.receipts", evidence: "exact definition revisions, occurrences, receipts and drift", lifecycle: "shadow", authority: "none" },
  { source: "writ", adapterId: "goodwill.writ.history", evidence: "stable work identity, snapshots and history", lifecycle: "shadow", authority: "none" },
  { source: "harkness", adapterId: "goodwill.harkness.audit", evidence: "authorized operation decisions with advisory enforcement label", lifecycle: "shadow", authority: "none" },
  { source: "sprint", adapterId: "goodwill.sprint.runs", evidence: "frozen runs, steps, judgments and proposals", lifecycle: "discovered", authority: "none" },
  { source: "fleet", adapterId: "goodwill.fleet.outcomes", evidence: "compatibility, approval and activation outcome receipts", lifecycle: "shadow", authority: "none" },
  { source: "find-tradeoffs", adapterId: "goodwill.tradeoffs.feedback", evidence: "explicit usefulness and recommendation feedback", lifecycle: "shadow", authority: "none" },
  { source: "subagent", adapterId: "goodwill.subagent.outcomes", evidence: "verified task outcome, delegation envelope and downstream reuse", lifecycle: "shadow", authority: "none" },
  { source: "darksight", adapterId: "goodwill.darksight.operations", evidence: "parity debt and repair outcomes", lifecycle: "shadow", authority: "none" },
  { source: "shore", adapterId: "goodwill.shore.resolution", evidence: "opted-in resolution and calibration outcomes", lifecycle: "discovered", authority: "none" },
  { source: "product-telemetry", adapterId: "goodwill.product.telemetry", evidence: "settled revenue, refund and qualified usage", lifecycle: "discovered", authority: "none" },
  { source: "memore", adapterId: "goodwill.memore.guidance", evidence: "guidance applicability", lifecycle: "discovered", authority: "none" },
  { source: "harken", adapterId: "goodwill.harken.consent", evidence: "consent outcomes", lifecycle: "discovered", authority: "none" },
  { source: "written", adapterId: "goodwill.written.publication", evidence: "publication outcomes", lifecycle: "discovered", authority: "none" },
  { source: "print", adapterId: "goodwill.print.recurrence", evidence: "recurrence outcomes", lifecycle: "discovered", authority: "none" },
];

function capabilityStatus(root: string, id: string): string | null {
  try {
    const ledger = JSON.parse(readFileSync(join(root, "fleet/reports/capabilities.json"), "utf8")) as { capabilities?: readonly { id?: string; status?: string }[] };
    return ledger.capabilities?.find((item) => item.id === id)?.status ?? null;
  } catch {
    return null;
  }
}

export function discoverGoodwillAdapters(root: string): readonly GoodwillAdapterRecord[] {
  return Object.freeze(DEFINITIONS.map((definition): GoodwillAdapterRecord => {
    if (["memore", "harken", "written", "print", "sprint"].includes(definition.source)) {
      const ids: Partial<Record<GoodwillAdapterSource, string>> = { memore: "memore-m5", sprint: "sprint-m6", harken: "harken-m7", written: "written-m8", print: "print" };
      const id = ids[definition.source];
      const status = id ? capabilityStatus(root, id) : null;
      if (status !== "implemented-and-verified") return { ...definition, availability: "dormant", reason: `capability ${id ?? definition.source} is not implemented-and-verified` };
    }
    if (definition.source === "shore") return { ...definition, availability: "opt-in", reason: "personal evidence is excluded without an explicit grant" };
    if (definition.source === "product-telemetry") return { ...definition, availability: "synthetic-only", reason: "no common consented revenue or usage feed exists" };
    const expectedPaths: Partial<Record<GoodwillAdapterSource, string>> = {
      renown: "packages/renown-core", writ: "packages/writ-core", harkness: "packages/harkness-run", fleet: "fleet", "find-tradeoffs": "genAI-tradeoffs/tradeoffs.csv", subagent: "subagent", darksight: "products/darksight",
    };
    const expected = expectedPaths[definition.source];
    return { ...definition, availability: expected && existsSync(join(root, expected)) ? "available" : "dormant", reason: expected && existsSync(join(root, expected)) ? "source detected; shadow only" : "source not detected" };
  }));
}

export function adapterInventoryDigest(records: readonly GoodwillAdapterRecord[]): string {
  return goodwillDigest([...records].sort((left, right) => left.adapterId < right.adapterId ? -1 : left.adapterId > right.adapterId ? 1 : 0));
}
