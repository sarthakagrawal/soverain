import { stableJson } from "../src/util.ts";
import { inventoryDarksight, inventorySummary } from "./inventory.ts";
import { createRepairJobs, executeRepair, recordRepairAttempts } from "./repair.ts";
import { parityStatus, readParityState, reconcileDarksight } from "./reconcile.ts";
import { verifyDarksight } from "./verify.ts";

export function runDarksightCommand(options: {
  readonly action: string;
  readonly root: string;
  readonly now?: string;
  readonly json?: boolean;
  readonly write?: boolean;
  readonly execute?: boolean;
  readonly full?: boolean;
  readonly artifact?: string;
}): number {
  switch (options.action) {
    case "inventory": {
      const inventory = inventoryDarksight(options.root, options.now);
      process.stdout.write(options.json ? stableJson(inventory) : `${inventorySummary(inventory)}\n`);
      return inventory.issues.some((item) => item.severity === "release-blocking") ? 2 : 0;
    }
    case "reconcile": {
      const result = reconcileDarksight(options.root, { ...(options.now === undefined ? {} : { now: options.now }), write: options.write ?? true });
      process.stdout.write(options.json ? stableJson(result) : `${parityStatus(result.state)}\n`);
      return result.state.state === "current" ? 0 : 2;
    }
    case "status": {
      const state = readParityState(options.root);
      if (state === null) {
        process.stderr.write("No Darksight parity state exists; run fleet darksight reconcile.\n");
        return 2;
      }
      process.stdout.write(options.json ? stableJson(state) : `${parityStatus(state)}\n`);
      return state.state === "current" ? 0 : 2;
    }
    case "repair": {
      const now = options.now ?? new Date().toISOString();
      const reconciled = reconcileDarksight(options.root, { now, write: true });
      const jobs = createRepairJobs(options.root, reconciled.state, now);
      recordRepairAttempts(options.root, reconciled.state, jobs, now);
      const results = options.execute ? jobs.map((job) => executeRepair(options.root, job)) : [];
      process.stdout.write(options.json ? stableJson({ jobs, results }) : `${String(jobs.length)} eligible repair job(s)${options.execute ? `; ${String(results.length)} merged` : " generated"}.\n`);
      return jobs.length === results.length || !options.execute ? 0 : 2;
    }
    case "verify": {
      const result = verifyDarksight(options.root, {
        ...(options.now === undefined ? {} : { now: options.now }),
        ...(options.artifact === undefined ? {} : { artifact: options.artifact }),
        ...(options.full === undefined ? {} : { full: options.full }),
      });
      process.stdout.write(options.json ? stableJson(result) : `${result.ok ? "PASS" : "FAIL"} Darksight certification${result.receiptPath === null ? "" : `: ${result.receiptPath}`}\n${result.errors.join("\n")}\n`);
      return result.ok ? 0 : 2;
    }
    default:
      process.stderr.write("fleet darksight commands: inventory, reconcile, status, repair [--execute], verify --full --artifact <path>\n");
      return 2;
  }
}
