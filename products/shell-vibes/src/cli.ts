#!/usr/bin/env bun
import { resolve } from "node:path";

import { ensureAppPaths, resolveAppPaths } from "./app-home.ts";
import { startAppServer } from "./app-server.ts";
import { ShellVibesApplication } from "./app-workflow.ts";
import { engineBinaryPath, engineDoctor } from "./engine-bridge.ts";

const args = process.argv.slice(2);
const command = args[0];

function flag(name: string): string | undefined {
  const inline = args.find((value) => value.startsWith(`--${name}=`));
  if (inline !== undefined) return inline.slice(name.length + 3);
  const index = args.indexOf(`--${name}`);
  return index >= 0 ? args[index + 1] : undefined;
}

function has(name: string): boolean {
  return args.includes(`--${name}`);
}

function positional(index: number): string | undefined {
  return args.slice(1).filter((value, position, source) => {
    if (value.startsWith("--")) return false;
    const prior = source[position - 1];
    return prior === undefined || !prior.startsWith("--") || prior.includes("=");
  })[index];
}

function application(): ShellVibesApplication {
  const paths = resolveAppPaths(flag("home"));
  ensureAppPaths(paths);
  const model = flag("model");
  return new ShellVibesApplication(paths, { fixture: has("fixture"), ...(model === undefined ? {} : { model }) });
}

async function serve(runId?: string): Promise<never> {
  const paths = resolveAppPaths(flag("home"));
  const port = Number.parseInt(flag("port") ?? "4175", 10);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("--port must be an integer from 1 through 65535");
  const model = flag("model");
  const server = startAppServer(paths, { port, workspace: resolve(flag("workspace") ?? process.cwd()), fixture: has("fixture"), ...(model === undefined ? {} : { model }) });
  const url = `http://${server.hostname}:${server.port}/${runId === undefined ? "" : `?run=${encodeURIComponent(runId)}`}`;
  process.stdout.write(`${JSON.stringify({ ok: true, version: "0.2.0", url, loopbackOnly: true, privacy: "privacy-not-certified" })}\n`);
  await new Promise(() => {});
  throw new Error("unreachable");
}

async function main(): Promise<unknown> {
  if (command === "app") return serve();
  if (command === "doctor") {
    const app = application();
    return { schema: "shell-vibes/doctor@2", version: "0.2.0", engine: engineDoctor(), engineBinary: engineBinaryPath(), ledgerHead: app.ledger.ledgerHead(), provider: app.provider.fixture ? "fixture" : "codex", model: app.model, privateExecution: "privacy-not-certified", loopbackOnly: true, memoreCore: "unavailable; promotion discipline only", refusedEffects: ["network", "deploy", "push", "message", "database", "package-install"] };
  }
  if (command === "propose" || command === "create") {
    const request = positional(0);
    if (request === undefined) throw new Error(`${command} requires a quoted request`);
    const workspace = flag("workspace");
    if (workspace === undefined) throw new Error(`${command} requires --workspace PATH`);
    const app = application();
    const model = flag("model");
    let bundle = app.startRun({ request, workspace: resolve(workspace), ...(model === undefined ? {} : { model }) });
    const answer = flag("answer");
    if (bundle.state.status === "questioning" && answer !== undefined) bundle = app.answerQuestion(bundle.state.runId, answer, flag("model"));
    return bundle;
  }
  if (command === "review") {
    const id = positional(0);
    if (id === undefined) throw new Error("review requires RUN_ID");
    if (has("open")) return serve(id);
    const app = application();
    if (has("finalize")) return app.prepareApproval(id);
    const applyDigest = flag("apply");
    if (applyDigest !== undefined) return app.apply(id, applyDigest);
    if (has("undo")) return app.undo(id);
    return app.getRun(id);
  }
  if (command === "schelling") {
    const id = positional(0);
    if (id === undefined || !has("once")) throw new Error("schelling requires RUN_ID --once");
    return application().schellingOnce(id);
  }
  throw new Error('usage: shell-vibes app | propose "<request>" --workspace PATH | create ... | review RUN_ID [--open|--finalize|--apply DIGEST|--undo] | schelling RUN_ID --once | doctor');
}

try {
  const result = await main();
  if (result !== undefined) process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
} catch (error) {
  process.stderr.write(`shell-vibes: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}
