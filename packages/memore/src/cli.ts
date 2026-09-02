#!/usr/bin/env node
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { FileShelf } from "@soverain/writ-core";
import { memoir, renderMemoir } from "./memore.js";

function parseDate(value: string): Date {
  const plain = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const date = plain === null ? new Date(value) : new Date(Number(plain[1]), Number(plain[2]) - 1, Number(plain[3]));
  if (!Number.isFinite(date.getTime())) throw new Error(`invalid tide ${JSON.stringify(value)}`);
  return date;
}

export function main(argv: readonly string[] = process.argv.slice(2)): number {
  const args = [...argv];
  const jsonAt = args.indexOf("--json");
  const json = jsonAt !== -1;
  if (jsonAt !== -1) args.splice(jsonAt, 1);
  try {
    if (args.shift() !== "memoir") throw new Error("usage: memore memoir <agent> [--now <desk>|--novel] [--at <date>|--tide <date>] [--json]");
    const agent = args.shift();
    if (agent === undefined || agent.startsWith("-")) throw new Error("memoir requires an agent");
    let now: string | undefined;
    let novel = false;
    let tide: Date | undefined;
    while (args.length > 0) {
      const flag = args.shift();
      if (flag === "--now") {
        now = args.shift();
        if (now === undefined || now.startsWith("-")) throw new Error("--now requires a desk");
      } else if (flag === "--novel") {
        novel = true;
      } else if (flag === "--at" || flag === "--tide") {
        const value = args.shift();
        if (value === undefined || value.startsWith("-")) throw new Error(`${flag} requires a date`);
        tide = parseDate(value);
      } else {
        throw new Error(`unknown memoir option ${JSON.stringify(flag)}`);
      }
    }
    if (now !== undefined && novel) throw new Error("--now and --novel are mutually exclusive");
    const result = memoir(new FileShelf(), { agent, ...(now === undefined ? {} : { now }), ...(novel ? { novel: true } : {}), ...(tide === undefined ? {} : { tide }) });
    process.stdout.write(json ? `${JSON.stringify(result)}\n` : renderMemoir(result));
    return 0;
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    process.stderr.write(json ? `${JSON.stringify({ ok: false, error: message, exitCode: 2 })}\n` : `memore: ${message}\n`);
    return 2;
  }
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === resolve(process.argv[1])) process.exitCode = main();
