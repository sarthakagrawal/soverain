#!/usr/bin/env bun
import { createInterface } from "node:readline";

import { DarksightRuntime } from "./runtime.js";
import { failure, parseRequest, success, type JsonRpcResponse } from "./protocol.js";

export async function handleLine(runtime: DarksightRuntime, line: string): Promise<JsonRpcResponse> {
  let id: string | number | null = null;
  try {
    const request = parseRequest(line);
    id = request.id;
    return success(request.id, await runtime.execute(request));
  } catch (error) {
    return failure(id, error);
  }
}

async function main(): Promise<void> {
  const runtime = new DarksightRuntime();
  if (process.argv[2] === "--once") {
    const source = process.argv[3];
    if (source === undefined) {
      process.stdout.write(`${JSON.stringify(failure(null, new Error("--once requires one JSON-RPC request")))}\n`);
      process.exitCode = 2;
      return;
    }
    process.stdout.write(`${JSON.stringify(await handleLine(runtime, source))}\n`);
    return;
  }

  const lines = createInterface({ input: process.stdin, crlfDelay: Infinity, terminal: false });
  for await (const line of lines) {
    if (line.trim().length === 0) continue;
    process.stdout.write(`${JSON.stringify(await handleLine(runtime, line))}\n`);
  }
}

if (import.meta.main) await main();

