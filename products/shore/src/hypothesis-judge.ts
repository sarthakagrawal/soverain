/** Explicitly reviewed, command-injected hypothesis generation over one frozen model packet. */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { systemSpawner, type Spawner } from "@soverain/sprint-core";
import { canonicalJson, sha256 } from "./canonical.js";
import { materializePacket, type MaterializedPacket, type ModelPacket } from "./corpus.js";
import type { CorpusGrant, Evidence } from "./contracts.js";
import type { CandidateHypothesis, ReadingJudgeManifest } from "./reading.js";

export const HYPOTHESIS_PROMPT_VERSION = "shore-hypothesis@1";
export const HYPOTHESIS_PROMPT = `You are an optional Shore hypothesis phraser. The corpus was selected by the subject.
Return only closed JSON with this shape: {"candidates":[{"text":"...","domain":"...","rationale":"...","evidenceIds":["..."]}]}. A candidate may also include {"competing":{"text":"...","evidenceIds":["..."],"prediction":"..."}}.
Every claim must be falsifiable and must cite only supplied evidence IDs. Do not assign scores, select anchors, publish, infer from missing material, or treat an observation as a prescription. State uncertainty in the wording when coverage is thin.`;

export interface HypothesisRequest {
  readonly schema: "shore/hypothesis-request@1";
  readonly grantId: string;
  readonly subject: string;
  readonly provider: string;
  readonly model: string;
  readonly promptVersion: typeof HYPOTHESIS_PROMPT_VERSION;
  readonly prompt: string;
  readonly decoding: { readonly temperature: "0"; readonly seed: null };
  readonly packet: ModelPacket;
  readonly evidence: readonly {
    readonly evidenceId: string;
    readonly domain: string;
    readonly relation: Evidence["relation"];
    readonly sourceCategory: string;
    readonly eventDate: string | null;
    readonly summary: string;
  }[];
  readonly digest: string;
}

export interface HypothesisPreview {
  readonly request: HypothesisRequest;
  readonly dispose: () => void;
  readonly materialized: MaterializedPacket;
}

export interface RunHypothesisOptions {
  readonly grant: CorpusGrant;
  readonly evidence: readonly Evidence[];
  readonly subject: string;
  readonly approvedRequestDigest: string;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly spawner?: Spawner;
}

export interface HypothesisResult {
  readonly requestDigest: string;
  readonly candidates: readonly CandidateHypothesis[];
  readonly judge: Required<ReadingJudgeManifest>;
}

function assertEgress(grant: CorpusGrant): { readonly provider: string; readonly model: string } {
  if (grant.modelEgress.mode !== "review-required") throw new Error("this grant forbids model egress");
  if (!grant.modelEgress.provider || !grant.modelEgress.model) throw new Error("review-required model egress needs a pinned provider and model");
  return { provider: grant.modelEgress.provider, model: grant.modelEgress.model };
}

export function previewHypothesisRequest(grant: CorpusGrant, evidence: readonly Evidence[], subject: string): HypothesisPreview {
  const pinned = assertEgress(grant);
  if (subject.trim().length === 0) throw new Error("a hypothesis request needs a subject");
  const materialized = materializePacket(grant);
  const body = {
    schema: "shore/hypothesis-request@1" as const,
    grantId: grant.grantId,
    subject: subject.trim(),
    provider: pinned.provider,
    model: pinned.model,
    promptVersion: HYPOTHESIS_PROMPT_VERSION as typeof HYPOTHESIS_PROMPT_VERSION,
    prompt: HYPOTHESIS_PROMPT,
    decoding: { temperature: "0" as const, seed: null },
    packet: materialized.packet,
    evidence: Object.freeze([...evidence]
      .filter((record) => record.grantId === grant.grantId)
      .sort((left, right) => left.evidenceId.localeCompare(right.evidenceId))
      .map((record) => Object.freeze({
        evidenceId: record.evidenceId,
        domain: record.domain,
        relation: record.relation,
        sourceCategory: record.sourceCategory,
        eventDate: record.source.eventDate,
        summary: record.summary,
      }))),
  };
  const request = Object.freeze({ ...body, digest: sha256(canonicalJson(body)) });
  return Object.freeze({ request, materialized, dispose: materialized.dispose });
}

function plainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;
}

function exactKeys(value: Record<string, unknown>, required: readonly string[], optional: readonly string[] = []): boolean {
  const allowed = new Set([...required, ...optional]);
  return required.every((key) => Object.hasOwn(value, key)) && Object.keys(value).every((key) => allowed.has(key));
}

function text(value: unknown, label: string): string {
  if (typeof value !== "string" || value.trim().length === 0 || value.length > 10_000) throw new Error(`judge ${label} must be non-empty text`);
  return value.trim();
}

function evidenceIds(value: unknown, available: ReadonlySet<string>, label: string): readonly string[] {
  if (!Array.isArray(value) || value.length === 0 || value.some((item) => typeof item !== "string")) throw new Error(`judge ${label} needs at least one evidence ID`);
  const ids = [...new Set(value as string[])].sort();
  for (const id of ids) if (!available.has(id)) throw new Error(`judge cited unavailable evidence ${id}`);
  return Object.freeze(ids);
}

export function parseHypothesisOutput(value: unknown, availableEvidenceIds: ReadonlySet<string>): readonly CandidateHypothesis[] {
  if (!plainObject(value) || !exactKeys(value, ["candidates"]) || !Array.isArray(value["candidates"])) throw new Error("judge output must be a closed candidates object");
  if (value["candidates"].length === 0 || value["candidates"].length > 100) throw new Error("judge output must contain between 1 and 100 candidates");
  return Object.freeze(value["candidates"].map((raw, index) => {
    if (!plainObject(raw) || !exactKeys(raw, ["text", "domain", "rationale", "evidenceIds"], ["competing"])) throw new Error(`judge candidate ${index} is not a closed candidate object`);
    const candidate: CandidateHypothesis = {
      text: text(raw["text"], `candidate ${index} text`),
      domain: text(raw["domain"], `candidate ${index} domain`),
      rationale: text(raw["rationale"], `candidate ${index} rationale`),
      evidenceIds: evidenceIds(raw["evidenceIds"], availableEvidenceIds, `candidate ${index}`),
    };
    if (raw["competing"] === undefined) return Object.freeze(candidate);
    if (!plainObject(raw["competing"]) || !exactKeys(raw["competing"], ["text", "evidenceIds", "prediction"])) throw new Error(`judge candidate ${index} has an invalid competing hypothesis`);
    return Object.freeze({
      ...candidate,
      competing: Object.freeze({
        text: text(raw["competing"]["text"], `candidate ${index} competing text`),
        evidenceIds: evidenceIds(raw["competing"]["evidenceIds"], availableEvidenceIds, `candidate ${index} competing hypothesis`),
        prediction: text(raw["competing"]["prediction"], `candidate ${index} prediction`),
      }),
    });
  }));
}

export function runHypothesisJudge(options: RunHypothesisOptions): HypothesisResult {
  const env = options.env ?? process.env;
  if (env["SHORE_JUDGE"] !== "command") throw new Error("SHORE_JUDGE=command is required before Shore may invoke a model command");
  const command = env["SHORE_JUDGE_COMMAND"];
  if (!command) throw new Error("SHORE_JUDGE_COMMAND must name the explicitly configured model adapter");
  const preview = previewHypothesisRequest(options.grant, options.evidence, options.subject);
  try {
    if (options.approvedRequestDigest !== preview.request.digest) throw new Error("the approved model packet does not match the packet Shore would transmit now");
    const requestPath = join(preview.materialized.directory, "hypothesis-request.json");
    writeFileSync(requestPath, `${canonicalJson(preview.request)}\n`, { encoding: "utf8", mode: 0o600, flag: "wx" });
    const result = (options.spawner ?? systemSpawner).spawn({
      command,
      args: Object.freeze([requestPath]),
      cwd: preview.materialized.directory,
      env: Object.freeze({}),
      timeoutMs: 60_000,
    });
    if (result.timedOut || result.exitCode !== 0) throw new Error(`hypothesis judge did not complete successfully${result.stderr ? `: ${result.stderr.slice(0, 500)}` : ""}`);
    let parsed: unknown;
    try {
      parsed = JSON.parse(result.stdout);
    } catch {
      throw new Error("hypothesis judge output is not JSON");
    }
    const available = new Set(preview.request.evidence.map((record) => record.evidenceId));
    const candidates = parseHypothesisOutput(parsed, available);
    const outputDigest = sha256(canonicalJson({ candidates }));
    return Object.freeze({
      requestDigest: preview.request.digest,
      candidates,
      judge: Object.freeze({
        provider: "command" as const,
        model: preview.request.model,
        promptVersion: HYPOTHESIS_PROMPT_VERSION,
        promptDigest: sha256(HYPOTHESIS_PROMPT),
        outputDigest,
        temperature: "0",
        seed: null,
      }),
    });
  } finally {
    preview.dispose();
  }
}
