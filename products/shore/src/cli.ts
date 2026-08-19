#!/usr/bin/env node
import { parseArgs } from "node:util";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { readFileSync } from "node:fs";
import type { Reading } from "./contracts.js";
import { importLegacyAnswers, importLegacyFile } from "./legacy.js";
import { listen } from "./server.js";
import { ShoreStore } from "./store.js";

const usage = `shore — a local, contestable reading

Usage:
  shore serve [--port 4317] [--data-root PATH]
  shore import-legacy FILE [--data-root PATH]
  shore import-answers FILE --reading SEAL [--data-root PATH]
  shore state [--data-root PATH]

Shore binds only to loopback. It has no account, hosted backend, telemetry, or
implicit model egress.`;

function now(): string {
  return new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
}

function fail(message: string): never {
  process.stderr.write(`${message}\n\n${usage}\n`);
  process.exit(2);
}

const parsed = parseArgs({
  args: process.argv.slice(2),
  allowPositionals: true,
  strict: true,
  options: {
    port: { type: "string" },
    "data-root": { type: "string" },
    reading: { type: "string" },
    help: { type: "boolean", short: "h" },
  },
});

if (parsed.values.help) {
  process.stdout.write(`${usage}\n`);
  process.exit(0);
}

const [command = "serve", file] = parsed.positionals;
const dataRoot = resolve(parsed.values["data-root"] ?? process.env["SHORE_HOME"] ?? join(homedir(), ".shore"));

if (command === "serve") {
  const port = Number(parsed.values.port ?? "4317");
  if (!Number.isInteger(port) || port < 1 || port > 65535) fail("--port must be an integer from 1 through 65535");
  const app = await listen({ host: "127.0.0.1", port, dataRoot });
  process.stdout.write(`Shore is listening at http://${app.host}:${app.port}\nLocal state: ${app.dataRoot}\nBoundary: advisory${process.platform === "linux" ? " (native containment is not enabled by this process)" : ""}\n`);
  const stop = () => app.server.close(() => process.exit(0));
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
} else if (command === "import-legacy") {
  if (file === undefined) fail("import-legacy requires an HTML file");
  const store = new ShoreStore(dataRoot);
  const imported = importLegacyFile(store, resolve(file));
  process.stdout.write(`${JSON.stringify({ ok: true, readingSeal: imported.reading.seal, statements: imported.reading.statements.length, evidence: imported.evidence.length })}\n`);
} else if (command === "import-answers") {
  if (file === undefined || parsed.values.reading === undefined) fail("import-answers requires a JSON file and --reading SEAL");
  const store = new ShoreStore(dataRoot);
  const reading = store.find<Reading & Record<string, unknown>>("shore/reading@1", (candidate) => candidate.seal === parsed.values.reading);
  if (reading === null) fail(`no reading has seal ${parsed.values.reading}`);
  const imported = importLegacyAnswers(store, reading, readFileSync(resolve(file), "utf8"), now());
  process.stdout.write(`${JSON.stringify({ ok: true, imported: imported.length, readingSeal: reading.seal })}\n`);
} else if (command === "state") {
  const store = new ShoreStore(dataRoot);
  process.stdout.write(`${JSON.stringify({
    ok: true,
    grants: store.list("shore/corpus-grant@1").length,
    evidence: store.list("shore/evidence@1").length,
    readings: store.list("shore/reading@1").length,
    resolutions: store.list("shore/resolution@1").length,
    history: store.history().length,
  }, null, 2)}\n`);
} else {
  fail(`unknown command ${JSON.stringify(command)}`);
}
