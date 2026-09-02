import { existsSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import type { CapabilityLedger, CapabilityRecord } from "./model.ts";
import { REPO_ROOT } from "./util.ts";

interface CapabilityRule extends Omit<CapabilityRecord, "status"> {
  readonly requiredPaths: readonly string[];
  readonly unavailableUntil?: string;
  readonly acceptanceDebt?: string;
}

const RULES: readonly CapabilityRule[] = [
  {
    id: "kernel-ir-sqlite",
    requiredPaths: [
      "packages/soverain-kernel/src/index.ts",
      "packages/soverain-ir/src/index.ts",
      "packages/soverain-sqlite/src/index.ts",
      "conformance/build-health.test.ts",
    ],
    evidence: ["packages/soverain-kernel", "packages/soverain-ir", "packages/soverain-sqlite", "conformance/build-health.test.ts"],
    limitation: "This is reusable deterministic substrate, not a complete application framework.",
  },
  {
    id: "renown-r1-r4",
    requiredPaths: [
      "packages/renown-core/src/index.ts",
      "packages/renown-index/src/index.ts",
      "packages/renown-lsp/src/index.ts",
      "packages/renown-mcp/src/index.ts",
      "products/renown-vscode/src/extension.ts",
    ],
    evidence: ["packages/renown-core", "packages/renown-index", "packages/renown-lsp", "packages/renown-mcp", "products/renown-vscode"],
    limitation: "The current dirty v0.4/v0.5 work and renown-rnd boundary debt prevent fleet activation until reconciled.",
  },
  {
    id: "harkness-m3-advisory",
    requiredPaths: [
      "packages/harkness-core/src/index.ts",
      "packages/harkness-run/src/index.ts",
      "packages/harkness-core/test/ground.test.ts",
    ],
    evidence: ["packages/harkness-core", "packages/harkness-run", "specs/contracts/m3-interfaces.rn"],
    enforcement: "advisory",
    limitation: "Current Harkness preflights filesystem and proc.exec decisions but does not establish an OS sandbox.",
  },
  {
    id: "writ-versioned",
    requiredPaths: ["packages/version-core/src/index.ts", "packages/writ-core/src/index.ts", "packages/writ/src/cli.ts"],
    evidence: ["packages/version-core", "packages/writ-core", "packages/writ", "adr/0039-version-is-writs-primitive.rn", "adr/0040-writ-is-a-standalone-utility.rn"],
    limitation: "Writ is local Version history with explicit Git import and export edges; it is not a network synchronization service.",
  },
  {
    id: "memore-m5",
    requiredPaths: ["packages/memore/src/index.ts", "packages/memore/src/cli.ts"],
    unavailableUntil: "The protected public export and package manifest complete their receipt gate",
    evidence: ["packages/memore", "specs/contracts/m5-interfaces.rn", "adr/0039-version-is-writs-primitive.rn"],
    limitation: "Memore now and novel are implemented over Writ Versions; the public package surface remains receipt-gated.",
  },
  {
    id: "sprint-m6",
    requiredPaths: ["packages/sprint-core/src/index.ts", "packages/sprint-core/test/core.test.ts", "specs/contracts/m6-interfaces.rn"],
    unavailableUntil: "M6 implementation and conformance suite",
    evidence: ["specs/contracts/m6-interfaces.rn", "DEVELOPMENT_PLAN.rn"],
    limitation: "No ratified, tracked Sprint implementation and conformance evidence exists; the current package directory is untracked work and cannot be treated as fleet capability.",
  },
  {
    id: "harken-m7",
    requiredPaths: ["packages/harken-core/src/index.ts"],
    unavailableUntil: "M7 implementation and conformance suite",
    evidence: ["DEVELOPMENT_PLAN.rn"],
    limitation: "No Harken package exists.",
  },
  {
    id: "written-m8",
    requiredPaths: ["packages/written-core/src/index.ts"],
    unavailableUntil: "M8 implementation and conformance suite",
    evidence: ["DEVELOPMENT_PLAN.rn"],
    limitation: "No Written package exists.",
  },
  {
    id: "harkness-native-landlock",
    requiredPaths: ["packages/harkness-landlock/src/index.ts"],
    unavailableUntil: "M12 native Linux enforcement",
    evidence: ["DEVELOPMENT_PLAN.rn", "specs/normative/harkness-grounding-1.0.md"],
    limitation: "The Fleet Fabric Linux sandbox is an OS control independent of current Harkness enforcement.",
  },
  {
    id: "remote-stack-broker",
    requiredPaths: ["packages/soverain-broker/src/index.ts"],
    unavailableUntil: "A separately reviewed public network service contract and implementation",
    evidence: ["fleet/reports/stack-gaps.rn"],
    limitation: "harkness-run LocalBroker is an in-process workspace authority object, not a network service.",
  },
];

export function deriveCapabilityLedger(now = new Date().toISOString(), root = REPO_ROOT): CapabilityLedger {
  return {
    schemaVersion: 1,
    generatedAt: now,
    capabilities: RULES.map((rule) => {
      const present = rule.requiredPaths.every((path) => existsSync(join(root, path)));
      const tracked = rule.requiredPaths.every((path) =>
        spawnSync("git", ["-C", root, "ls-files", "--error-unmatch", "--", path], { encoding: "utf8", timeout: 10_000 }).status === 0
      );
      const available = present && tracked;
      return {
        id: rule.id,
        status: available ? (rule.acceptanceDebt ? "implemented-with-acceptance-debt" : "implemented-and-verified") : "unavailable",
        ...(rule.enforcement ? { enforcement: rule.enforcement } : {}),
        evidence: rule.evidence,
        limitation: available ? rule.limitation : `${rule.limitation ?? "Unavailable."} Required milestone: ${rule.unavailableUntil ?? "implementation and tests"}.`,
      };
    }),
  };
}
