import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { backfillTradeoffUsefulness } from "./backfill.ts";
import { discoverGoodwillAdapters, adapterInventoryDigest } from "./adapters.ts";
import { createDecisionRelocationReport, decisionCandidateDigest, type RelocationMapping } from "./candidate.ts";
import {
  canonicalJson,
  evaluateExperiment,
  evaluateGoodwill,
  evaluateGoodwillWeightGrid,
  validateGoodwillEvent,
  type ExperimentDisposition,
  type GoodwillEvaluationInput,
  type GoodwillEvidenceEvent,
  type GoodwillExperimentObservation,
  type GoodwillExperimentPlan,
  type GoodwillWeightGridPoint,
  type Rational,
} from "@soverain/goodwill-core";
import { createDecisionPacket, validateDecisionPacket, type FleetDecisionPacket, type FleetDecisionPacketBody } from "./decisions.ts";
import { serveBAndWThinking, type PrincipleDefinitionDepth } from "./definition.ts";
import { goodwillInterfaceCensusDigest, scanGoodwillInterfaces } from "./interfaces.ts";
import { FleetGoodwillLedger } from "./ledger.ts";
import { SystemGoodwillNotifier } from "./notifier.ts";
import { startGoodwillInbox } from "./service.ts";
import { SshDecisionSigner } from "./signer.ts";
import { GoodwillStore } from "./store.ts";

export interface GoodwillCliOptions {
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
}

function loadJson(path: string): unknown {
  return JSON.parse(readFileSync(resolve(path), "utf8"));
}

function loadEvents(path: string): readonly GoodwillEvidenceEvent[] {
  const text = readFileSync(resolve(path), "utf8").trim();
  if (text.length === 0) return [];
  if (text.startsWith("[")) return (JSON.parse(text) as unknown[]).map(validateGoodwillEvent);
  if (text.startsWith("{")) {
    try {
      const value = JSON.parse(text);
      return Array.isArray(value) ? value.map(validateGoodwillEvent) : [validateGoodwillEvent(value)];
    } catch {
      return text.split(/\r?\n/).filter(Boolean).map((line) => validateGoodwillEvent(JSON.parse(line)));
    }
  }
  throw new Error("Goodwill ingest input must be JSON, a JSON array, or NDJSON");
}

export async function runGoodwillCommand(options: GoodwillCliOptions): Promise<number> {
  const dbPath = resolve(options.db ?? join(options.root, "fleet/.local/goodwill.sqlite"));
  if (options.action === "adapters") {
    const adapters = discoverGoodwillAdapters(options.root);
    process.stdout.write(`${canonicalJson({ schema: "goodwill-adapter-inventory@1", digest: adapterInventoryDigest(adapters), adapters })}\n`);
    return 0;
  }
  if (options.action === "interfaces") {
    const interfaces = scanGoodwillInterfaces(options.root);
    process.stdout.write(`${canonicalJson({ schema: "goodwill-interface-census@1", digest: goodwillInterfaceCensusDigest(interfaces), interfaces })}\n`);
    return interfaces.some((item) => item.scope === "in-scope" && item.disposition !== "verified") ? 1 : 0;
  }
  if (options.action === "evaluate") {
    if (!options.input) throw new Error("fleet goodwill evaluate requires --input <bundle.json>");
    process.stdout.write(`${canonicalJson(evaluateGoodwill(loadJson(options.input) as GoodwillEvaluationInput))}\n`);
    return 0;
  }
  if (options.action === "candidate-digest") {
    if (!options.input) throw new Error("fleet goodwill candidate-digest requires --input <paths.json>");
    const paths = loadJson(options.input);
    if (!Array.isArray(paths) || paths.some((path) => typeof path !== "string")) throw new Error("candidate digest input must be an array of exact repository-relative paths");
    process.stdout.write(`${decisionCandidateDigest(options.root, paths as string[])}\n`);
    return 0;
  }
  if (options.action === "relocation-report") {
    if (!options.input) throw new Error("fleet goodwill relocation-report requires --input <relocation.json>");
    const input = loadJson(options.input) as { baseCommit: string; exactPaths: readonly string[]; mappings: readonly RelocationMapping[] };
    process.stdout.write(`${canonicalJson(createDecisionRelocationReport(options.root, input.baseCommit, input.exactPaths, input.mappings))}\n`);
    return 0;
  }
  if (options.action === "experiment") {
    if (!options.input) throw new Error("fleet goodwill experiment requires --input <bundle.json>");
    const bundle = loadJson(options.input) as { plan: GoodwillExperimentPlan; observations: readonly GoodwillExperimentObservation[]; sensitivityDispositions: readonly ExperimentDisposition[] };
    const verdict = evaluateExperiment(bundle.plan, bundle.observations, bundle.sensitivityDispositions);
    process.stdout.write(`${canonicalJson(verdict)}\n`);
    return verdict.disposition === "recommend-reject" ? 2 : verdict.disposition === "hold" ? 1 : 0;
  }
  if (options.action === "sensitivity") {
    if (!options.input) throw new Error("fleet goodwill sensitivity requires --input <bundle.json>");
    const bundle = loadJson(options.input) as { input: Omit<GoodwillEvaluationInput, "policy">; grid: readonly GoodwillWeightGridPoint[]; passThreshold: Rational };
    process.stdout.write(`${canonicalJson(evaluateGoodwillWeightGrid(bundle.input, bundle.grid, bundle.passThreshold))}\n`);
    return 0;
  }

  const store = new GoodwillStore(dbPath);
  const ledger = new FleetGoodwillLedger(store);
  try {
    if (options.action === "ingest") {
      if (!options.input) throw new Error("fleet goodwill ingest requires --input <events.json|jsonl>");
      const outcomes = [];
      for (const event of loadEvents(options.input)) outcomes.push(await ledger.appendEvidence(event));
      process.stdout.write(`${canonicalJson({ inserted: outcomes.filter((item) => item.disposition === "appended").length, idempotent: outcomes.filter((item) => item.disposition === "duplicate").length })}\n`);
      return 0;
    }
    if (options.action === "backfill-tradeoffs") {
      const principal = options.principal ?? "primary-superuser";
      const current = store.events().filter((event) => event.emitter === "find-tradeoffs").reduce((maximum, event) => Math.max(maximum, event.sequence), 0);
      const events = backfillTradeoffUsefulness(options.root, principal, current + 1);
      const outcomes = [];
      for (const event of events) outcomes.push(await ledger.appendEvidence(event));
      process.stdout.write(`${canonicalJson({ discovered: events.length, inserted: outcomes.filter((item) => item.disposition === "appended").length, principal })}\n`);
      return 0;
    }
    if (options.action === "checkpoint") {
      const principal = options.principal ?? "primary-superuser";
      process.stdout.write(`${canonicalJson(store.checkpoint(principal, new Date().toISOString()))}\n`);
      return 0;
    }
    if (options.action === "serve-definition") {
      if (!options.input) throw new Error("fleet goodwill serve-definition requires --input <access.json>");
      const input = loadJson(options.input) as { requestedDepth: PrincipleDefinitionDepth; grants: Readonly<Record<string, PrincipleDefinitionDepth>> };
      const emitter = "renown-served-definitions";
      const receipt = serveBAndWThinking({ root: options.root, principal: options.principal ?? "primary-superuser", requestedDepth: input.requestedDepth, grants: input.grants, servedAt: new Date().toISOString(), emitter, sequence: store.definitionSequence(emitter) + 1 });
      store.appendDefinitionReceipt(receipt);
      process.stdout.write(`${canonicalJson(receipt)}\n`);
      return 0;
    }
    if (options.action === "packet") {
      if (!options.input) throw new Error("fleet goodwill packet requires --input <packet.json>");
      const input = loadJson(options.input) as FleetDecisionPacket | FleetDecisionPacketBody;
      const packet = "packetDigest" in input ? validateDecisionPacket(input as FleetDecisionPacket) : createDecisionPacket(input as FleetDecisionPacketBody);
      const created = store.appendDecisionPacket({ ...packet, createdAt: packet.createdAt });
      process.stdout.write(`${canonicalJson({ created, packet })}\n`);
      return 0;
    }
    if (options.action === "inbox") {
      const signer = options.signingKey ? new SshDecisionSigner(resolve(options.signingKey), options.signatureNamespace) : undefined;
      const service = startGoodwillInbox({
        root: options.root,
        store,
        principal: options.principal ?? "primary-superuser",
        assetsRoot: join(options.root, "fleet/goodwill-inbox"),
        host: options.host ?? "127.0.0.1",
        port: options.port ?? 4317,
        ...(signer ? { signer } : {}),
        ...(options.notify !== false ? { notifier: new SystemGoodwillNotifier() } : {}),
      });
      process.stdout.write(`Fleet Goodwill inbox: ${service.url}\n`);
      await new Promise<void>((resolveDone) => {
        const done = () => { service.stop(); resolveDone(); };
        process.once("SIGINT", done);
        process.once("SIGTERM", done);
      });
      return 0;
    }
    process.stdout.write("fleet goodwill commands: adapters, interfaces, ingest --input <events>, backfill-tradeoffs [--principal <id>], evaluate --input <bundle>, experiment --input <bundle>, sensitivity --input <bundle>, serve-definition --input <access.json> [--principal <id>], candidate-digest --input <paths.json>, relocation-report --input <relocation.json>, checkpoint [--principal <id>], packet --input <packet>, inbox [--port <n>] [--no-notify]\n");
    return options.action === "help" ? 0 : 2;
  } finally {
    store.close();
  }
}
