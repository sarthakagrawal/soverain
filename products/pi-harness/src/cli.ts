#!/usr/bin/env bun
import { readFileSync, mkdirSync } from "node:fs";
import { resolve, join } from "node:path";
import { parseArgs } from "node:util";
import { createInterface } from "node:readline/promises";
import { randomUUID } from "node:crypto";
import { PiEngine } from "./engine.js";
import { readConfiguration, verifyAdmission, type HarnessConfig } from "./config.js";
import { connectController } from "./ssh.js";
import { encodeReply, type Call, type Reply } from "./protocol.js";
import { renown, parseRenown } from "./renown.js";
import { runPairedExperiment } from "./experiment.js";

export async function main(args: string[]): Promise<number> {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, strict: true, options: {
    config: { type: "string" }, loop: { type: "string", default: "mac" }, scope: { type: "string" }, run: { type: "string" }, model: { type: "string" }, request: { type: "string" }, file: { type: "string" }, path: { type: "string" }, fixture: { type: "string" }, state: { type: "string" }, help: { type: "boolean" },
  } });
  const command = positionals[0] ?? "chat";
  if (values.help || command === "help") {
    process.stdout.write("svrn-pi chat|run|resume --config FILE.rn --scope APPROVED_ID --run RUN_ID --loop mac|hetzner [--model ID] [--request RENOWN | --file REQUEST.rn]\nsvrn-pi models|doctor --config FILE.rn\nsvrn-pi scope|history|checkpoint --config FILE.rn --scope ID --run ID [--path FILE]\nsvrn-pi experiment --config FILE.rn --fixture FILE.rn --state SCRATCH_DIRECTORY\n"); return 0;
  }
  if (!values.config) throw new Error("--config is required");
  const config = readConfiguration<HarnessConfig>(resolve(values.config));
  if (command === "models" || command === "doctor") {
    const response = await fetch(`http://127.0.0.1:${config.localPort}/v1/models`, { signal: AbortSignal.timeout(5000) });
    if (!response.ok) throw new Error("LM Studio model discovery failed");
    const models = await response.json();
    if (command === "doctor") verifyAdmission(config.admission);
    process.stdout.write(renown(command === "models" ? "These models are available from LM Studio on this Mac." : "Local inference and paired Fleet admission passed. Native escape checks run separately on Hetzner.", ["evidence"], models)); return 0;
  }
  verifyAdmission(config.admission);
  if (command === "experiment") {
    if (!values.fixture || !values.state) throw new Error("experiment requires --fixture and --state");
    const state = resolve(values.state); mkdirSync(state, { recursive: true });
    const result = runPairedExperiment({ fixture: resolve(values.fixture), config: resolve(values.config), cli: process.argv[1]!, database: join(state, "sprint.sqlite") });
    const connection = await connectController(config, result.reportScope, result.reportRun, "mac");
    try {
      const reply = await connection.transport.call({ binding: connection.binding, request: "paired-report", method: "finish", params: { result: result.record, status: result.passed ? "passed" : "failed" } });
      process.stdout.write(encodeReply(reply)); return reply.ok ? 0 : 1;
    } finally { connection.close(); }
  }
  if (!values.scope || !values.run) throw new Error("an approved --scope reference and --run identifier are required");
  if (values.loop !== "mac" && values.loop !== "hetzner") throw new Error("--loop must be mac or hetzner");
  const loop = values.loop;
  const inspect = ["scope", "history", "checkpoint"].includes(command);
  const connection = await connectController(config, values.scope, values.run, inspect ? "mac" : loop);
  try {
    let reply: Reply;
    if (inspect) {
      const method: Call["method"] = command === "scope" ? "scope" : command === "history" ? "history" : "context";
      reply = await connection.transport.call({ binding: connection.binding, request: randomUUID(), method, params: values.path ? { path: values.path } : {} });
      if (command === "checkpoint" && reply.ok && (reply.value as { completed?: Reply })?.completed) reply = (reply.value as { completed: Reply }).completed;
    } else {
      if (!["chat", "run", "resume"].includes(command)) throw new Error("unknown harness command");
      let prompt = values.file ? readFileSync(resolve(values.file), "utf8") : values.request;
      if (!prompt && command === "resume") prompt = renown("Resume the saved scoped task and its pending delivery.", ["request"]);
      if (!prompt) {
        const terminal = createInterface({ input: process.stdin, output: process.stderr });
        try { prompt = renown(await terminal.question("Task: "), ["request"]); } finally { terminal.close(); }
      }
      parseRenown(prompt, ["request"]);
      const model = values.model ?? config.model;
      if (loop === "hetzner") reply = await connection.launch(model, prompt, command === "resume");
      else {
        const engine = new PiEngine({ transport: connection.transport, binding: connection.binding, model, placement: "mac", progress: message => process.stderr.write(`${message}\n`) });
        const abort = () => engine.abort(); process.once("SIGINT", abort);
        try { reply = await engine.run(prompt, command === "resume"); } finally { process.off("SIGINT", abort); }
      }
    }
    process.stdout.write(encodeReply(reply)); return reply.ok ? 0 : 1;
  } finally { connection.close(); }
}
if (import.meta.main) {
  try { process.exitCode = await main(process.argv.slice(2)); }
  catch (error) { process.stdout.write(encodeReply({ ok: false, status: "failed", error: String(error) })); process.exitCode = 1; }
}
