#!/usr/bin/env bun
/**
 * Orchestrator command: generate TASK_STATUS.md from task database.
 *
 * Usage: bun subagent/orchestrator-commands/generate-plan.ts [--output path]
 */
import { createDb } from "../db";
import { generateDevelopmentPlan, writeDevelopmentPlan } from "../generate-plan";

const outputIdx = process.argv.indexOf("--output");
const outputPath = outputIdx !== -1
  ? process.argv[outputIdx + 1]!
  : "TASK_STATUS.md";

const db = createDb();
await writeDevelopmentPlan(db, outputPath);

const plan = generateDevelopmentPlan(db);
const lineCount = plan.split("\n").length;

console.log(
  JSON.stringify({
    status: "generated",
    output: outputPath,
    lines: lineCount,
  }),
);
