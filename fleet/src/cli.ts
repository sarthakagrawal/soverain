#!/usr/bin/env bun
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { deploymentArtifactDigest } from "./artifacts.ts";
import { runDarksightCommand } from "../darksight/cli.ts";
import { runWillCommand } from "./will/cli.ts";
import { deriveCapabilityLedger } from "./capabilities.ts";
import { gateCandidate, formatGateResult } from "./gate.ts";
import type { FleetSnapshot } from "./model.ts";
import { freezeRepositoryState, repositoryFreezeRn, writeRepositoryFreeze } from "./nativeization-freeze.ts";
import { nativeizationScanRn, scanNativeizationReplicas, writeNativeizationScan } from "./nativeization-scan.ts";
import { CONSUMER_PRIORITY, loadNativeizationCensus, runNativeizationCommand, type ConsumerId } from "./nativeization.ts";
import { promote } from "./promotion.ts";
import {
  adoptionReport,
  capabilityReport,
  greenfieldReport,
  migrationPacket,
  readinessReport,
  stackGapsReport,
} from "./reports.ts";
import { writeCandidateReceipt, writeLocalReceipt } from "./receipts.ts";
import { scanFleet } from "./scanner.ts";
import { prepareProjectDependencies, verifyProject } from "./verify.ts";
import { DEFAULT_DEV_ROOT, REPO_ROOT, isInside, relativeTo, stableJson } from "./util.ts";

// {<The portrait one-shot verbs (ADR-0047) dispatch BEFORE parseArgs: each
//  verb owns its own flags, and the strict parser above would reject them. A
//  verb's module exports `run(argv): Promise<number>`; the exit code is the
//  verb's. The list is closed here so `fleet help` can name it. ^decision
//  ^one-shot-verbs ^why>}
const ONE_SHOT_VERBS: Readonly<Record<string, string>> = {
  attest: "./attest.ts",
  registers: "./registers.ts",
  provenance: "./provenance.ts",
  bequest: "./bequest.ts",
  lexicon: "./lexicon.ts",
  "rulings-from-drafts": "./rulings-from-drafts.ts",
  "questions-lint": "./questions-lint.ts",
  "portrait-tide": "./portrait-tide.ts",
  biographer: "./biographer.ts",
  daring: "./daring.ts",
  fidelity: "./fidelity.ts",
  "third-outcomes": "./third-outcomes.ts",
  galley: "./galley.ts",
  cascade: "./cascade.ts",
  writer: "./writer.ts",
  assign: "./assign.ts",
  "hue-report": "./hue-report.ts",
  lens: "./lens.ts",
  cite: "./cite.ts",
  new: "./new.ts",
  findability: "../findability/report.ts",
  "log-template": "./log-template.ts",
  streams: "./streams.ts",
  maturity: "./maturity.ts",
  docs: "./docs.ts",
  hygiene: "./hygiene.ts",
};

function printHelp(): void {
  process.stdout.write("one-shot verbs (ADR-0047):\n");
  process.stdout.write(Object.keys(ONE_SHOT_VERBS).map((verb) => `  ${verb}\n`).join(""));
  process.stdout.write("fleet commands: scan, report, prepare-dependencies --project <id> [--change <id>], verify --project <id> [--change <id>], gate [--base <ref>] [--full], protected-change prepare --change <id> --input <repository-relative-source-map> [--execute], protected-change external-evidence --change <id> --receipt <path>..., protected-change <verify|freeze|finalize> --change <id>, artifact-digest --artifact <directory>, promote --candidate <worktree> --candidate-ref <full-commit> --base <active-authority-full-commit> --receipt <path>..., nativeization <census|status|next|schedule|check|freeze <consumer> --input <path>|scan <consumer> --input <path>>, darksight <inventory|reconcile|status|repair|verify>, will <adapters|interfaces|ingest|ingest-git|scan-influence|tide-run|tide-replay|tide-report|backfill-tradeoffs|evaluate|experiment|sensitivity|serve-definition|candidate-digest|checkpoint|packet|inbox> (goodwill: legacy alias)\n");
}

const firstVerb = Bun.argv[2];
if (firstVerb === "--help" || firstVerb === "-h") {
  printHelp();
  process.exit(0);
}
if (firstVerb !== undefined && Object.hasOwn(ONE_SHOT_VERBS, firstVerb)) {
  const module = (await import(ONE_SHOT_VERBS[firstVerb]!)) as { run: (argv: readonly string[]) => Promise<number> };
  process.exit(await module.run(Bun.argv.slice(3)));
}

const parsed = parseArgs({
  args: Bun.argv.slice(2),
  allowPositionals: true,
  strict: true,
  options: {
    "dev-root": { type: "string" },
    "authority-root": { type: "string" },
    at: { type: "string" },
    json: { type: "boolean", default: false },
    base: { type: "string" },
    candidate: { type: "string" },
    "candidate-ref": { type: "string" },
    submitter: { type: "string", default: "agent" },
    full: { type: "boolean", default: false },
    "require-ratification": { type: "boolean", default: true },
    project: { type: "string" },
    epoch: { type: "string" },
    receipt: { type: "string", multiple: true, default: [] },
    "dry-run": { type: "boolean", default: false },
    artifact: { type: "string" },
    now: { type: "string" },
    write: { type: "boolean", default: true },
    execute: { type: "boolean", default: false },
    change: { type: "string" },
    db: { type: "string" },
    input: { type: "string" },
    principal: { type: "string" },
    host: { type: "string" },
    port: { type: "string" },
    "signing-key": { type: "string" },
    "signature-namespace": { type: "string" },
    "no-notify": { type: "boolean", default: false },
    "as-of": { type: "string" },
    tide: { type: "string" },
  },
});

const command = parsed.positionals[0] ?? "help";
const root = resolve(parsed.values["authority-root"] ?? REPO_ROOT);
const devRoot = resolve(parsed.values["dev-root"] ?? DEFAULT_DEV_ROOT);

function snapshot(): FleetSnapshot {
  return scanFleet({ devRoot, authorityRoot: root, ...(parsed.values.at ? { now: parsed.values.at } : {}) });
}

function writeReports(value: FleetSnapshot) {
  const ledger = deriveCapabilityLedger(value.generatedAt, root);
  const reports = new Map<string, string>([
    ["adoption-and-violations.rn", adoptionReport(value)],
    ["production-readiness.rn", readinessReport(value)],
    ["greenfield-opportunities.rn", greenfieldReport(value)],
    ["stack-gaps.rn", stackGapsReport(value, ledger)],
    ["capabilities.rn", capabilityReport(ledger)],
  ]);
  const localRoot = join(root, "fleet/.local");
  const reportRoot = join(root, "fleet/reports");
  const packetRoot = join(root, "fleet/migration-packets");
  mkdirSync(localRoot, { recursive: true });
  mkdirSync(reportRoot, { recursive: true });
  mkdirSync(packetRoot, { recursive: true });
  writeFileSync(join(localRoot, "snapshot.json"), stableJson(value), { encoding: "utf8", mode: 0o600 });
  const committedSnapshot: FleetSnapshot = {
    ...value,
    projects: value.projects.map((project) => ({
      ...project,
      evidence: project.evidence.map((item) => ({
        ...item,
        excerpt: `[redacted; sha256:${item.digest}]`,
      })),
      scanErrors: project.scanErrors.map((error) => error.replaceAll(devRoot, "$DEV_ROOT").replaceAll(root, "$SOVERAIN2_ROOT")),
    })),
  };
  writeFileSync(join(reportRoot, "registry.json"), stableJson(committedSnapshot), "utf8");
  writeFileSync(join(reportRoot, "capabilities.json"), stableJson(ledger), "utf8");
  for (const [name, text] of reports) writeFileSync(join(reportRoot, name), text, "utf8");
  for (const projectId of ["mita", "ai-skill-creation", "proctor", "athena", "analog-futures", "capture-one"]) {
    const project = value.projects.find((item) => item.id === projectId);
    if (project) writeFileSync(join(packetRoot, `${projectId}.rn`), migrationPacket(project, value.generatedAt), "utf8");
  }
}

function readSnapshot(path: string): FleetSnapshot {
  return JSON.parse(readFileSync(path, "utf8")) as FleetSnapshot;
}

switch (command) {
  case "will":
  case "goodwill": {  // legacy alias, kept during the transition
    const portText = parsed.values.port;
    const port = portText === undefined ? undefined : Number(portText);
    if (port !== undefined && (!Number.isInteger(port) || port <= 0 || port > 65535)) throw new Error("--port must be an integer from 1 to 65535");
    const exitCode = await runWillCommand({
      action: parsed.positionals[1] ?? "help",
      root,
      ...(parsed.values.db ? { db: parsed.values.db } : {}),
      ...(parsed.values.input ? { input: parsed.values.input } : {}),
      ...(parsed.values.principal ? { principal: parsed.values.principal } : {}),
      ...(parsed.values.host ? { host: parsed.values.host } : {}),
      ...(port !== undefined ? { port } : {}),
      ...(parsed.values["signing-key"] ? { signingKey: parsed.values["signing-key"] } : {}),
      ...(parsed.values["signature-namespace"] ? { signatureNamespace: parsed.values["signature-namespace"] } : {}),
      ...(parsed.values["as-of"] ? { asOf: parsed.values["as-of"] } : {}),
      ...(parsed.values.tide ? { tide: parsed.values.tide } : {}),
      notify: !parsed.values["no-notify"],
    });
    if (exitCode !== 0) process.exitCode = exitCode;
    break;
  }
  case "darksight": {
    const exitCode = runDarksightCommand({
      action: parsed.positionals[1] ?? "help",
      root,
      json: parsed.values.json,
      write: parsed.values.write,
      execute: parsed.values.execute,
      full: parsed.values.full,
      ...(parsed.values.now ? { now: parsed.values.now } : {}),
      ...(parsed.values.artifact ? { artifact: parsed.values.artifact } : {}),
    });
    if (exitCode !== 0) process.exitCode = exitCode;
    break;
  }
  case "nativeization": {
    const action = parsed.positionals[1] ?? "help";
    if (action === "freeze" || action === "scan") {
      const consumerId = parsed.positionals[2];
      if (consumerId === undefined || !CONSUMER_PRIORITY.includes(consumerId as ConsumerId)) {
        throw new Error(`fleet nativeization ${action} requires a consumer id: ${CONSUMER_PRIORITY.join(", ")}.`);
      }
      if (!parsed.values.input) throw new Error(`fleet nativeization ${action} requires --input <consumer-source>.`);
      if (action === "scan") {
        const source = resolve(parsed.values.input);
        const local = isInside(root, source);
        const prefix = local ? relativeTo(root, source) : "";
        const scan = scanNativeizationReplicas({
          consumerId: consumerId as ConsumerId,
          source,
          ...(prefix === "" ? {} : { pathPrefix: prefix }),
          census: loadNativeizationCensus(root),
          sourceLabel: local ? `$SOVERAIN2_ROOT/${prefix}` : `consumer:${consumerId}`,
          ...(parsed.values.now ? { now: parsed.values.now } : {}),
        });
        if (parsed.values.json) process.stdout.write(stableJson(scan));
        else if (parsed.values.write) process.stdout.write(`${writeNativeizationScan(scan, root)}\n`);
        else process.stdout.write(nativeizationScanRn(scan));
        if (scan.result !== "pass") process.exitCode = 2;
        break;
      }
      const freeze = freezeRepositoryState({
        consumerId: consumerId as ConsumerId,
        source: parsed.values.input,
        authorityRoot: root,
        devRoot,
        ...(parsed.values.now ? { now: parsed.values.now } : {}),
      });
      if (parsed.values.json) process.stdout.write(stableJson(freeze));
      else if (parsed.values.write) process.stdout.write(`${writeRepositoryFreeze(freeze, root)}\n`);
      else process.stdout.write(repositoryFreezeRn(freeze));
      break;
    }
    const exitCode = runNativeizationCommand({
      action,
      root,
      json: parsed.values.json,
      ...(parsed.values.input ? { input: parsed.values.input } : {}),
      ...(parsed.positionals[2] ? { consumerId: parsed.positionals[2] } : {}),
    });
    if (exitCode !== 0) process.exitCode = exitCode;
    break;
  }
  case "scan": { // static-only; does not execute sibling code
    const value = snapshot();
    if (parsed.values.json) process.stdout.write(stableJson(value));
    else process.stdout.write(`${value.reconciliation.classifiedEntries}/${value.reconciliation.topLevelEntries} top-level entries classified; ${value.reconciliation.discoveredBoundaries} boundaries; ${value.buildBriefs.length} six-file briefs; ${value.reconciliation.entriesWithErrors} entries with explicit scan errors.\n`);
    break;
  }
  case "report": {
    const value = snapshot();
    writeReports(value);
    process.stdout.write(`Wrote redacted registry, five reports, capability ledger, and migration packets for ${value.projects.length} top-level entries.\n`);
    break;
  }
  case "prepare-dependencies": {
    if (!parsed.values.project) throw new Error("fleet prepare-dependencies requires --project <id>.");
    const value = snapshot();
    process.stdout.write(stableJson(prepareProjectDependencies({
      snapshot: value,
      projectId: parsed.values.project,
      devRoot,
      authorityRoot: root,
      ...(parsed.values.change ? { changeId: parsed.values.change } : {}),
    })));
    break;
  }
  case "verify": {
    if (!parsed.values.project) throw new Error("fleet verify requires --project <id>.");
    const value = snapshot();
    const receipt = verifyProject({
      snapshot: value,
      projectId: parsed.values.project,
      devRoot,
      authorityRoot: root,
      ...(parsed.values.epoch ? { epoch: parsed.values.epoch } : {}),
      ...(parsed.values.change ? { changeId: parsed.values.change } : {}),
    });
    const path = "schema" in receipt ? writeCandidateReceipt(receipt, root) : writeLocalReceipt(receipt, root);
    process.stdout.write(`${stableJson(receipt)}receipt: ${path}\n`);
    if (receipt.result !== "pass") process.exitCode = 2;
    break;
  }
  case "gate": {
    const value = snapshot();
    const base = parsed.values.base ?? "HEAD^";
    const submitter = parsed.values.submitter;
    if (submitter !== "agent" && submitter !== "human") throw new Error("--submitter must be agent or human.");
    const result = gateCandidate({
      root: resolve(parsed.values.candidate ?? root),
      base,
      submitter,
      snapshot: value,
      runFullSuite: parsed.values.full,
      requireRatification: parsed.values["require-ratification"],
    });
    process.stdout.write(`${formatGateResult(result)}\n`);
    if (!result.ok) process.exitCode = 1;
    break;
  }
  case "promote": {
    if (!parsed.values.candidate || !parsed.values["candidate-ref"] || !parsed.values.base) throw new Error("fleet promote requires --candidate <worktree> --candidate-ref <full-commit> --base <active-authority-full-commit>.");
    const value = snapshot();
    const submitter = parsed.values.submitter;
    if (submitter !== "agent" && submitter !== "human") throw new Error("--submitter must be agent or human.");
    const result = promote({
      root,
      candidatePath: parsed.values.candidate,
      candidateRef: parsed.values["candidate-ref"],
      base: parsed.values.base,
      submitter,
      snapshot: value,
      receiptPaths: parsed.values.receipt,
      dryRun: parsed.values["dry-run"],
    });
    process.stdout.write(`${result.ok ? "PASS" : "FAIL"} ${result.message}\n`);
    if (!result.ok) process.exitCode = 1;
    break;
  }
  case "artifact-digest": {
    if (!parsed.values.artifact) throw new Error("fleet artifact-digest requires --artifact <directory>.");
    process.stdout.write(`${deploymentArtifactDigest(resolve(parsed.values.artifact))}\n`);
    break;
  }
  case "protected-change": {
    // {<The protected controller is loaded only for its verb, so inspection-only
    // help stays available while that separately governed surface changes.
    // ^invariant ^why>}
    const protectedChange = await import("./protected-change.ts");
    const operation = parsed.positionals[1] ?? "verify";
    const changeId = parsed.values.change;
    if (!changeId) throw new Error("fleet protected-change requires --change <id>.");
    if (operation === "prepare") {
      if (!parsed.values.input) throw new Error("fleet protected-change prepare requires --input <source-map>.");
      if (parsed.values.execute && parsed.values["dry-run"]) throw new Error("Choose either --execute or --dry-run for preparation.");
      const prepare = Reflect.get(protectedChange, "prepareProtectedChange");
      if (typeof prepare !== "function") throw new Error("fleet protected-change prepare is unavailable in this activation candidate.");
      process.stdout.write(stableJson(prepare({ root, changeId, inputPath: parsed.values.input, execute: parsed.values.execute })));
      break;
    }
    if (operation === "external-evidence") {
      if (parsed.values.receipt.length === 0) throw new Error("fleet protected-change external-evidence requires --receipt <path>.");
      process.stdout.write(stableJson(protectedChange.buildExternalCandidateGate({ root, changeId, receiptPaths: parsed.values.receipt })));
      break;
    }
    if (operation === "verify") {
      const result = protectedChange.verifyProtectedChange({ root, changeId, requireArtifacts: true });
      process.stdout.write(stableJson(result));
      if (!result.ok) process.exitCode = 1;
      break;
    }
    if (operation === "freeze") {
      process.stdout.write(stableJson(protectedChange.freezeProtectedChange({ root, changeId })));
      break;
    }
    if (operation === "finalize") {
      process.stdout.write(stableJson(protectedChange.finalizeProtectedChange({ root, changeId })));
      break;
    }
    throw new Error(`Unknown protected-change operation: ${operation}`);
  }
  case "help": {
    printHelp();
    break;
  }
  default:
    throw new Error(`Unknown fleet command: ${command}`);
}
