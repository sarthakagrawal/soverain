#!/usr/bin/env node
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { judgeFromEnv, PROMPT_VERSION, type RecordedJudgment } from "./judge.js";
import { draftManifest, freezeManifest, type CompileOptions } from "./manifest.js";
import { startRun } from "./run.js";
import { compileSeriesMemoir, parseSeries, startSeries } from "./series.js";
import { systemSpawner } from "./spawner.js";
import { RunStore } from "./store.js";
import { parseSprintChain, sha256, type Clock, type IsoUtcTimestamp, type Sha256Hex } from "./types.js";

const usage = `sprint — deterministic spine, injected tissue judgment

Usage:
  sprint manifest CHAIN --workspace PATH [--label TEXT] [--json]
  sprint run CHAIN --workspace PATH [--label TEXT] [--resume] [--judge-fixtures DIR] [--json]
  sprint series SERIES_FILE --workspace PATH [--label TEXT] [--judge-fixtures DIR] [--out PATH] [--json]
  sprint runs [--last N] [--json]
  sprint show RUN_ID [--json]
  sprint proposals [--run RUN_ID] [--json]`;

const clock: Clock = Object.freeze({
  now: () => new Date().toISOString().replace(/\.\d{3}Z$/, "Z") as IsoUtcTimestamp,
});

function output(value: unknown, json: boolean): void {
  process.stdout.write(`${JSON.stringify(value, null, json ? 0 : 2)}\n`);
}

function stop(message: string): never {
  process.stderr.write(`${message}\n\n${usage}\n`);
  process.exit(2);
}

function readChain(path: string) {
  const parsed = parseSprintChain(JSON.parse(readFileSync(resolve(path), "utf8")));
  if (!parsed.ok) stop(parsed.errors.map((error) => `${error.code}: ${error.message}`).join("\n"));
  return parsed.chain;
}

function readSeriesFile(path: string) {
  const parsed = parseSeries(JSON.parse(readFileSync(resolve(path), "utf8")));
  if (!parsed.ok) stop(parsed.errors.map((error) => `${error.code}: ${error.message}`).join("\n"));
  return parsed.series;
}

function compileOptions(): CompileOptions {
  return {
    namespace: "sprint-cli",
    revision: "1",
    compilerVersion: "sprint-core@1",
    provenance: { author: "sprint-cli", tool: "sprint", source: null, createdAt: "1970-01-01T00:00:00Z" as IsoUtcTimestamp },
  };
}

function fixtures(path: string): readonly RecordedJudgment[] {
  if (!existsSync(path)) return Object.freeze([]);
  return Object.freeze(readdirSync(path)
    .filter((name) => name.endsWith(".json"))
    .sort()
    .map((name) => JSON.parse(readFileSync(join(path, name), "utf8")) as RecordedJudgment));
}

const parsed = parseArgs({
  args: process.argv.slice(2),
  allowPositionals: true,
  strict: true,
  options: {
    workspace: { type: "string" },
    label: { type: "string" },
    json: { type: "boolean", default: false },
    resume: { type: "boolean", default: false },
    "judge-fixtures": { type: "string" },
    out: { type: "string" },
    last: { type: "string" },
    run: { type: "string" },
    help: { type: "boolean", short: "h" },
  },
});

if (parsed.values.help) {
  process.stdout.write(`${usage}\n`);
  process.exit(0);
}

const [verb, subject] = parsed.positionals;
if (verb === undefined) stop("a sprint verb is required");
const promptText = readFileSync(new URL("../prompts/tissue-judgment.rn", import.meta.url), "utf8");
const promptDigest = sha256(promptText) as Sha256Hex;
let openedStore: RunStore | null = null;
const runStore = (): RunStore => openedStore ??= new RunStore({ env: process.env });

try {
  if (verb === "manifest" || verb === "run") {
    if (subject === undefined || parsed.values.workspace === undefined) stop(`${verb} requires CHAIN and --workspace`);
    const chain = readChain(subject);
    const workspace = resolve(parsed.values.workspace);
    const manifest = freezeManifest(draftManifest(chain, {
      workspace,
      ...(parsed.values.label === undefined ? {} : { label: parsed.values.label }),
      judge: { provider: process.env["SPRINT_JUDGE"] === "command" ? "command" : "recorded", promptVersion: PROMPT_VERSION, promptDigest },
      spawner: { kind: "system", enforcement: "none" },
      irOptions: compileOptions(),
    }), clock);
    if (verb === "manifest") {
      output({ ok: true, schema: "sprint-manifest/1", manifest, digest: manifest.digest }, parsed.values.json);
      process.exitCode = 0;
    } else {
      const fixtureRoot = resolve(parsed.values["judge-fixtures"] ?? join(workspace, ".sprint", "judgments"));
      const report = startRun(chain, manifest, {
        spawner: systemSpawner,
        judge: judgeFromEnv(process.env, { fixtures: fixtures(fixtureRoot), clock, promptDigest, promptText, spawner: systemSpawner }),
        clock,
        store: runStore(),
        readArtifact: (artifact) => readFileSync(join(workspace, artifact)),
      }, { resume: parsed.values.resume });
      output(report, parsed.values.json);
      process.exitCode = report.ok ? 0 : 1;
    }
  } else if (verb === "series") {
    // {<`series` is the one-shot's Klint verb (ADR-0047): it runs a
    //  sprint/series@1 definition — fan-out groups, an explicit join, the
    //  series form as a second gate — through the same startRun every chain
    //  already uses, and prints the memoir compiled from the verdicts. It
    //  lives here rather than on the barrel because index.ts is protected;
    //  the export is an owed ceremony. ^decision ^why ^series>}
    if (subject === undefined || parsed.values.workspace === undefined) stop("series requires SERIES_FILE and --workspace");
    const seriesValue = readSeriesFile(subject);
    const workspace = resolve(parsed.values.workspace);
    const judgeBinding = { provider: process.env["SPRINT_JUDGE"] === "command" ? "command" as const : "recorded" as const, promptVersion: PROMPT_VERSION, promptDigest };
    const fixtureRoot = resolve(parsed.values["judge-fixtures"] ?? join(workspace, ".sprint", "judgments"));
    const report = startSeries(seriesValue, {
      spawner: systemSpawner,
      judge: judgeFromEnv(process.env, { fixtures: fixtures(fixtureRoot), clock, promptDigest, promptText, spawner: systemSpawner }),
      clock,
      store: runStore(),
      readArtifact: (artifact) => readFileSync(join(workspace, artifact)),
      manifestFor: (chain) => freezeManifest(draftManifest(chain, {
        workspace,
        ...(parsed.values.label === undefined ? {} : { label: parsed.values.label }),
        judge: judgeBinding,
        spawner: { kind: "system", enforcement: "none" },
        irOptions: compileOptions(),
      }), clock),
    });
    if (parsed.values.json) {
      output(report, true);
    } else {
      const memoir = compileSeriesMemoir(seriesValue, report, { by: `sprint series ${subject} --workspace ${parsed.values.workspace}` });
      if (parsed.values.out !== undefined) writeFileSync(resolve(parsed.values.out), memoir, "utf8");
      process.stdout.write(memoir);
    }
    process.exitCode = report.ok ? 0 : 1;
  } else if (verb === "runs") {
    const limit = Number(parsed.values.last ?? "20");
    if (!Number.isInteger(limit) || limit < 0) stop("--last must be a non-negative integer");
    output({ ok: true, schema: "sprint-runs/1", runs: runStore().listRuns(limit) }, parsed.values.json);
  } else if (verb === "show") {
    if (subject === undefined) stop("show requires RUN_ID");
    const run = runStore().readRun(subject);
    if (run === null) stop(`unknown run ${subject}`);
    output({ ok: true, schema: "sprint-show/1", run, steps: runStore().readSteps(subject) }, parsed.values.json);
  } else if (verb === "proposals") {
    output({ ok: true, schema: "sprint-proposals/1", proposals: runStore().listProposals(parsed.values.run === undefined ? undefined : { runId: parsed.values.run }) }, parsed.values.json);
  } else {
    stop(`unknown sprint verb ${JSON.stringify(verb)}`);
  }
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 2;
} finally {
  if (openedStore !== null) (openedStore as RunStore).close();
}
