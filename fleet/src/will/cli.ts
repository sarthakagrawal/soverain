import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { backfillTradeoffUsefulness } from "./backfill.ts";
import { ingestGitLedger } from "./git-ledger.ts";
import { ingestHouseLedger, readEngagementSources } from "./house-ledger.ts";
import { ingestInfluenceStamps, syntheticPrincipleRef } from "./influence-scan.ts";
import { replayTide, runTide, shadowTidePolicy } from "./tide.ts";
import { rational } from "./rational.ts";
import { discoverWillAdapters, adapterInventoryDigest } from "./adapters.ts";
import { decisionCandidateDigest } from "./candidate.ts";
import { canonicalJson, willDigest } from "./canonical.ts";
import { createDecisionPacket, validateDecisionPacket, type FleetDecisionPacket, type FleetDecisionPacketBody } from "./decisions.ts";
import { serveBAndWThinking, type PrincipleDefinitionDepth } from "./definition.ts";
import { willInterfaceCensusDigest, scanWillInterfaces } from "./interfaces.ts";
import { evaluateWill, type WillEvaluationInput } from "./evaluator.ts";
import { evaluateExperiment, type ExperimentDisposition, type WillExperimentObservation, type WillExperimentPlan } from "./experiments.ts";
import { SystemWillNotifier } from "./notifier.ts";
import { startWillInbox } from "./service.ts";
import { SshDecisionSigner } from "./signer.ts";
import { evaluateWillWeightGrid, type WillWeightGridPoint } from "./sensitivity.ts";
import { WillStore } from "./store.ts";
import { validateWillEvent, type WillEvidenceEvent } from "./contracts.ts";
import type { Rational } from "./rational.ts";

export interface WillCliOptions {
  readonly action: string;
  readonly root: string;
  readonly db?: string;
  readonly input?: string;
  readonly principal?: string;
  readonly host?: string;
  readonly port?: number;
  readonly signingKey?: string;
  readonly signatureNamespace?: string;
  readonly notify?: boolean;
  readonly asOf?: string;
  readonly tide?: string;
}

function loadJson(path: string): unknown {
  return JSON.parse(readFileSync(resolve(path), "utf8"));
}

function loadEvents(path: string): readonly WillEvidenceEvent[] {
  const text = readFileSync(resolve(path), "utf8").trim();
  if (text.length === 0) return [];
  if (text.startsWith("[")) return (JSON.parse(text) as unknown[]).map(validateWillEvent);
  if (text.startsWith("{")) {
    try {
      const value = JSON.parse(text);
      return Array.isArray(value) ? value.map(validateWillEvent) : [validateWillEvent(value)];
    } catch {
      return text.split(/\r?\n/).filter(Boolean).map((line) => validateWillEvent(JSON.parse(line)));
    }
  }
  throw new Error("Will ingest input must be JSON, a JSON array, or NDJSON");
}

export async function runWillCommand(options: WillCliOptions): Promise<number> {
  const dbPath = resolve(options.db ?? join(options.root, "fleet/.local/will.sqlite"));
  if (options.action === "adapters") {
    const adapters = discoverWillAdapters(options.root);
    process.stdout.write(`${canonicalJson({ schema: "will-adapter-inventory@1", digest: adapterInventoryDigest(adapters), adapters })}\n`);
    return 0;
  }
  if (options.action === "interfaces") {
    const interfaces = scanWillInterfaces(options.root);
    process.stdout.write(`${canonicalJson({ schema: "will-interface-census@1", digest: willInterfaceCensusDigest(interfaces), interfaces })}\n`);
    return interfaces.some((item) => item.scope === "in-scope" && item.disposition !== "verified") ? 1 : 0;
  }
  if (options.action === "evaluate") {
    if (!options.input) throw new Error("fleet will evaluate requires --input <bundle.json>");
    process.stdout.write(`${canonicalJson(evaluateWill(loadJson(options.input) as WillEvaluationInput))}\n`);
    return 0;
  }
  if (options.action === "candidate-digest") {
    if (!options.input) throw new Error("fleet will candidate-digest requires --input <paths.json>");
    const paths = loadJson(options.input);
    if (!Array.isArray(paths) || paths.some((path) => typeof path !== "string")) throw new Error("candidate digest input must be an array of exact repository-relative paths");
    process.stdout.write(`${decisionCandidateDigest(options.root, paths as string[])}\n`);
    return 0;
  }
  if (options.action === "experiment") {
    if (!options.input) throw new Error("fleet will experiment requires --input <bundle.json>");
    const bundle = loadJson(options.input) as { plan: WillExperimentPlan; observations: readonly WillExperimentObservation[]; sensitivityDispositions: readonly ExperimentDisposition[] };
    const verdict = evaluateExperiment(bundle.plan, bundle.observations, bundle.sensitivityDispositions);
    process.stdout.write(`${canonicalJson(verdict)}\n`);
    return verdict.disposition === "recommend-reject" ? 2 : verdict.disposition === "hold" ? 1 : 0;
  }
  if (options.action === "sensitivity") {
    if (!options.input) throw new Error("fleet will sensitivity requires --input <bundle.json>");
    const bundle = loadJson(options.input) as { input: Omit<WillEvaluationInput, "policy">; grid: readonly WillWeightGridPoint[]; passThreshold: Rational };
    process.stdout.write(`${canonicalJson(evaluateWillWeightGrid(bundle.input, bundle.grid, bundle.passThreshold))}\n`);
    return 0;
  }

  const store = new WillStore(dbPath);
  try {
    if (options.action === "ingest") {
      if (!options.input) throw new Error("fleet will ingest requires --input <events.json|jsonl>");
      const outcomes = loadEvents(options.input).map((event) => store.append(event));
      process.stdout.write(`${canonicalJson({ inserted: outcomes.filter((item) => item.created).length, idempotent: outcomes.filter((item) => !item.created).length })}\n`);
      return 0;
    }
    if (options.action === "backfill-tradeoffs") {
      const principal = options.principal ?? "primary-superuser";
      const current = store.events().filter((event) => event.emitter === "find-tradeoffs").reduce((maximum, event) => Math.max(maximum, event.sequence), 0);
      const events = backfillTradeoffUsefulness(options.root, principal, current + 1);
      const outcomes = events.map((event) => store.append(event));
      process.stdout.write(`${canonicalJson({ discovered: events.length, inserted: outcomes.filter((item) => item.created).length, principal })}\n`);
      return 0;
    }
    if (options.action === "ingest-git") {
      const principal = options.principal ?? "primary-superuser";
      const report = ingestGitLedger(options.root, store, principal);
      process.stdout.write(`${canonicalJson({ principal, ...report })}\n`);
      return 0;
    }
    if (options.action === "ingest-house") {
      // ADR-0020 sec. 3: the content channel. --input names a JSON config
      // of the seven per-site engagement.ndjson locations:
      //   [{"site": "sarthak-one", "path": "/abs/path/engagement.ndjson"}, ...]
      // A site with no file yet reads as an empty log (readEngagementSources),
      // never an error, so a partially-wired set of sites is not a failure.
      if (!options.input) throw new Error("fleet will ingest-house requires --input <sites.json>");
      const principal = options.principal ?? "primary-superuser";
      const configs = loadJson(options.input) as readonly { readonly site: string; readonly path: string }[];
      const sources = readEngagementSources(configs);
      const report = ingestHouseLedger(sources, store, principal);
      process.stdout.write(`${canonicalJson({ principal, ...report })}\n`);
      return 0;
    }
    if (options.action === "scan-influence") {
      const principal = options.principal ?? "primary-superuser";
      const report = ingestInfluenceStamps(options.root, store, principal);
      process.stdout.write(`${canonicalJson({ principal, ...report })}\n`);
      return 0;
    }
    if (options.action === "tide-run") {
      const principal = options.principal ?? "primary-superuser";
      const asOf = options.asOf ?? new Date().toISOString();
      const events = store.events({ evaluatorPrincipal: principal });
      const units = events.filter((event) => event.schema === "will-value-event@1").map((event) => (event as { unit: string }).unit);
      const outcome = runTide({
        store,
        evaluatorPrincipal: principal,
        principle: syntheticPrincipleRef("renown-first-search"),
        policy: shadowTidePolicy(units, asOf),
        asOf,
        decayRate: rational(1, 2),
        scorerDigest: willDigest("shadow-tide-scorer@1"),
      });
      process.stdout.write(`${canonicalJson({ created: outcome.created, tideId: outcome.record.tideId, tideIndex: outcome.record.tideIndex, asOf: outcome.record.asOf, status: outcome.record.status, will: outcome.record.will, carried: outcome.record.carried, freshMint: outcome.record.freshMint, contactSheetEntries: outcome.record.contactSheet.length })}\n`);
      return 0;
    }
    if (options.action === "tide-replay") {
      const principal = options.principal ?? "primary-superuser";
      const target = options.tide ?? (() => {
        const latest = store.latestTide(principal);
        if (latest === null) throw new Error("fleet will tide-replay: no tide has run yet");
        return (JSON.parse(latest) as { tideId: string }).tideId;
      })();
      const outcome = replayTide(store, target);
      process.stdout.write(`${canonicalJson({ tideId: target, identical: outcome.identical })}\n`);
      return outcome.identical ? 0 : 1;
    }
    if (options.action === "tide-report") {
      const principal = options.principal ?? "primary-superuser";
      const events = store.events({ evaluatorPrincipal: principal });
      const engagementEventsIngested = events.filter((event) => event.schema === "will-value-event@1").length;
      const influenceEdges = events.filter((event) => event.schema === "will-event@1").length;
      const tides = store.tides(principal);
      const latest = tides.at(-1);
      const latestTideId = latest === undefined ? null : (JSON.parse(latest) as { tideId: string }).tideId;
      const replayByteIdentical = latestTideId === null ? false : replayTide(store, latestTideId).identical;
      const emitters = [...new Set(events.map((event) => event.emitter))].sort();
      const report = {
        generatedAt: new Date().toISOString(),
        schemaVersion: "dogfood/tide@1",
        engagementEventsIngested,
        influenceEdges,
        shadowTidesRun: tides.length,
        replayByteIdentical,
        wallPrecondition: "pending-W5W6-R1",
        notes: [
          `emitters: ${emitters.join(", ") || "none"}`,
          "shadow mode: will ranks and explains; nothing reads it for authority (contracts.ts prohibitions)",
          "contact sheet is written and decayed; nothing reads it yet (tide.ts ^narrowings)",
          latestTideId === null ? "no shadow tide has run yet" : `latest tide: ${latestTideId}`,
        ],
      };
      const outPath = join(options.root, "fleet/reports/dogfood/tide.json");
      mkdirSync(dirname(outPath), { recursive: true });
      writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
      process.stdout.write(`${canonicalJson(report)}\n`);
      return 0;
    }
    if (options.action === "checkpoint") {
      const principal = options.principal ?? "primary-superuser";
      process.stdout.write(`${canonicalJson(store.checkpoint(principal, new Date().toISOString()))}\n`);
      return 0;
    }
    if (options.action === "serve-definition") {
      if (!options.input) throw new Error("fleet will serve-definition requires --input <access.json>");
      const input = loadJson(options.input) as { requestedDepth: PrincipleDefinitionDepth; grants: Readonly<Record<string, PrincipleDefinitionDepth>> };
      const emitter = "renown-served-definitions";
      const receipt = serveBAndWThinking({ root: options.root, principal: options.principal ?? "primary-superuser", requestedDepth: input.requestedDepth, grants: input.grants, servedAt: new Date().toISOString(), emitter, sequence: store.definitionSequence(emitter) + 1 });
      store.appendDefinitionReceipt(receipt);
      process.stdout.write(`${canonicalJson(receipt)}\n`);
      return 0;
    }
    if (options.action === "packet") {
      if (!options.input) throw new Error("fleet will packet requires --input <packet.json>");
      const input = loadJson(options.input) as FleetDecisionPacket | FleetDecisionPacketBody;
      const packet = "packetDigest" in input ? validateDecisionPacket(input as FleetDecisionPacket) : createDecisionPacket(input as FleetDecisionPacketBody);
      const created = store.appendDecisionPacket({ ...packet, createdAt: packet.createdAt });
      process.stdout.write(`${canonicalJson({ created, packet })}\n`);
      return 0;
    }
    if (options.action === "inbox") {
      const signer = options.signingKey ? new SshDecisionSigner(resolve(options.signingKey), options.signatureNamespace) : undefined;
      const service = startWillInbox({
        root: options.root,
        store,
        principal: options.principal ?? "primary-superuser",
        assetsRoot: join(options.root, "fleet/will-inbox"),
        host: options.host ?? "127.0.0.1",
        port: options.port ?? 4317,
        ...(signer ? { signer } : {}),
        ...(options.notify !== false ? { notifier: new SystemWillNotifier() } : {}),
      });
      process.stdout.write(`Fleet Will inbox: ${service.url}\n`);
      await new Promise<void>((resolveDone) => {
        const done = () => { service.stop(); resolveDone(); };
        process.once("SIGINT", done);
        process.once("SIGTERM", done);
      });
      return 0;
    }
    process.stdout.write("fleet will commands: adapters, interfaces, ingest --input <events>, ingest-git [--principal <id>], ingest-house --input <sites.json> [--principal <id>], scan-influence [--principal <id>], tide-run [--as-of <utc>] [--principal <id>], tide-replay [--tide <id>], tide-report, backfill-tradeoffs [--principal <id>], evaluate --input <bundle>, experiment --input <bundle>, sensitivity --input <bundle>, serve-definition --input <access.json> [--principal <id>], candidate-digest --input <paths.json>, checkpoint [--principal <id>], packet --input <packet>, inbox [--port <n>] [--no-notify]\n");
    return options.action === "help" ? 0 : 2;
  } finally {
    store.close();
  }
}
