#!/usr/bin/env bun
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { FINDABILITY_KINDS, loadBank, verifyBankGroundTruth } from "./bank.ts";

export async function run(argv: readonly string[]): Promise<number> {
  const parsed = parseArgs({
    args: [...argv],
    strict: true,
    options: {
      bank: { type: "string", default: "fleet/findability/questions.rn" },
      worktree: { type: "string", default: "." },
      help: { type: "boolean", default: false },
    },
  });
  if (parsed.values.help) {
    process.stdout.write("usage: bun run fleet/findability/verify.ts [--bank <path>] [--worktree <path>]\n");
    return 0;
  }
  try {
    const bank = loadBank(resolve(parsed.values.bank));
    const result = verifyBankGroundTruth(bank.items, resolve(parsed.values.worktree));
    const counts = FINDABILITY_KINDS.map((kind) => `${kind}=${result.byKind[kind]}`).join(" ");
    process.stdout.write(`PASS items=${result.items} paths=${result.paths} anchors=${result.anchors} ${counts}\n`);
    return 0;
  } catch (error) {
    process.stderr.write(`FAIL ${error instanceof Error ? error.message : String(error)}\n`);
    return 1;
  }
}

if (import.meta.main) process.exitCode = await run(Bun.argv.slice(2));
