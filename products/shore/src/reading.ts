/** Reproducible hypothesis compilation and a Sprint-backed seal verification run. */
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { has } from "@soverain/soverain-kernel";
import {
  PROMPT_VERSION,
  RunStore,
  canonicalRequestKey,
  draftManifest,
  freezeManifest,
  recordedJudge,
  sprintChain,
  sprintStep,
  startRun,
  systemSpawner,
  type Clock,
  type CompileOptions,
  type IsoUtcTimestamp,
  type JudgeRequest,
  type Sha256Hex,
} from "@soverain/sprint-core";
import { commitPaths } from "@soverain/writ-core";
import { scaffoldCardSource } from "@soverain/renown-identity";
import { canonicalJson, digestRecord, sha256 } from "./canonical.js";
import type { CorpusGrant, Coverage, Evidence, PropositionVersion, Reading, ShoreStatement } from "./contracts.js";
import { validateRecord } from "./contracts.js";
import { evidenceSnapshotDigest, resolveEvidenceExcerpt } from "./evidence.js";
import { ShoreStore } from "./store.js";

export const SCORER_VERSION = "shore-support@1";

export interface CandidateHypothesis {
  readonly text: string;
  readonly evidenceIds: readonly string[];
  readonly domain: string;
  readonly rationale: string;
  readonly handle?: string;
  readonly competing?: { readonly text: string; readonly evidenceIds: readonly string[]; readonly prediction: string };
}

export interface ReadingJudgeManifest {
  readonly provider?: "none" | "recorded" | "command";
  readonly model?: string | null;
  readonly promptVersion?: string;
  readonly promptDigest?: string;
  readonly outputDigest?: string;
  readonly temperature?: string;
  readonly seed?: string | null;
}

export interface CompileReadingInput {
  readonly subject: string;
  readonly grant: CorpusGrant;
  readonly evidence: readonly Evidence[];
  readonly candidates: readonly CandidateHypothesis[];
  readonly coverage: Coverage;
  readonly now: string;
  readonly store: ShoreStore;
  readonly judge?: ReadingJudgeManifest;
  readonly priorReadingSeal?: string | null;
  readonly presentationSeed?: string;
}

function letters(hex: string): string {
  return [...hex.slice(0, 20)].map((character) => String.fromCharCode(97 + Number.parseInt(character, 16))).join("");
}

export function propositionHandle(text: string): string {
  return `prop_shore_${letters(sha256(text.trim().toLowerCase()))}`;
}

export function propositionVersion(text: string, handle = propositionHandle(text)): PropositionVersion {
  const body = { handle, version: 1, text, predecessorDigest: null, editKind: "initial" as const };
  return Object.freeze({ ...body, digest: digestRecord(body) });
}

function propositionForCandidate(store: ShoreStore, text: string, requestedHandle?: string): PropositionVersion {
  const versions = [
    ...store.list<Reading & Record<string, unknown>>("shore/reading@1").flatMap((reading) => reading.statements.map((statement) => statement.proposition)),
    ...store.list<Record<string, unknown>>("shore/resolution@1").flatMap((record) => {
      const correction = record["correction"] as { proposition?: PropositionVersion } | null;
      return correction?.proposition === undefined ? [] : [correction.proposition];
    }),
  ];
  const normalized = text.trim();
  const exact = versions
    .filter((version) => version.text.trim() === normalized && (requestedHandle === undefined || version.handle === requestedHandle))
    .sort((left, right) => right.version - left.version)
    .at(0);
  if (exact !== undefined) return exact;
  if (requestedHandle !== undefined && versions.some((version) => version.handle === requestedHandle)) {
    throw new Error(`proposition ${requestedHandle} changed meaning without an append-only Shore correction`);
  }
  return propositionVersion(text, requestedHandle ?? propositionHandle(text));
}

function clamp(value: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, value));
}

function sourceMonths(records: readonly Evidence[]): number {
  const values = records.map((record) => record.source.eventDate).filter((date): date is string => date !== null).sort();
  if (values.length < 2) return 0;
  const first = Date.parse(`${values[0]}T00:00:00Z`);
  const last = Date.parse(`${values[values.length - 1]}T00:00:00Z`);
  return Number.isFinite(first) && Number.isFinite(last) ? Math.max(0, (last - first) / (30.4375 * 86_400_000)) : 0;
}

export function supportStrength(records: readonly Evidence[], coverage: Coverage, asOf = "2100-01-01T00:00:00Z"): number {
  const supports = records.filter((record) => record.relation === "supports");
  const contradicts = records.filter((record) => record.relation === "contradicts");
  const limits = records.filter((record) => record.relation === "limits");
  const breadth = clamp(new Set(supports.map((record) => `${record.source.root}\0${record.source.blobSha}`)).size / 4, 0, 1);
  const count = clamp(Math.log2(supports.length + 1) / 3, 0, 1);
  const persistence = clamp(sourceMonths(supports) / 12, 0, 1);
  const dated = supports.filter((record) => record.source.eventDate !== null).sort((left, right) => (left.source.eventDate! < right.source.eventDate! ? -1 : 1));
  const recency = dated.length === 0 ? 0.25 : clamp(1 - (Date.parse(asOf) - Date.parse(`${dated.at(-1)!.source.eventDate}T00:00:00Z`)) / (730 * 86_400_000), 0, 1);
  const coverageScore = coverage.band === "broad" ? 1 : coverage.band === "partial" ? 0.6 : 0.25;
  const contradiction = contradicts.length / Math.max(1, supports.length + contradicts.length);
  const limitation = limits.length / Math.max(1, supports.length + contradicts.length + limits.length);
  return Number(clamp(0.3 * breadth + 0.25 * count + 0.15 * persistence + 0.1 * recency + 0.2 * coverageScore - 0.35 * contradiction - 0.15 * limitation, 0, 1).toFixed(6));
}

function betFromSupport(support: number): number {
  return Number(clamp(0.1 + support * 0.8, 0.05, 0.95).toFixed(6));
}

function band(support: number): ShoreStatement["band"] {
  return support >= 0.82 ? "settled" : support >= 0.68 ? "firm" : support >= 0.42 ? "provisional" : "speculative";
}

/** Product-internal bridge into Shore's derived Renown corpus. */
export function ensurePropositionCard(store: ShoreStore, proposition: PropositionVersion): void {
  ensurePropositionCards(store, [proposition]);
}

export function ensurePropositionCards(store: ShoreStore, propositionsToRecord: readonly PropositionVersion[]): void {
  const changed: string[] = [];
  const registryPath = join(store.root, "renown", "renown-registry.json");
  const registry = readFileMaybe(registryPath)
    ? JSON.parse(readFileSync(registryPath, "utf8")) as Record<string, unknown>
    : { schemaVersion: "renown/registry@2", dimensions: {}, tags: {}, propositions: {} };
  const propositions = { ...((registry["propositions"] ?? {}) as Record<string, unknown>) };
  for (const proposition of propositionsToRecord) {
    const relativeCard = `renown/entities/${proposition.handle}.rn`;
    const cardPath = join(store.root, relativeCard);
    if (!readFileMaybe(cardPath)) {
      const scaffold = scaffoldCardSource(proposition.handle as never, "proposition").replace("<TODO: define this proposition.", proposition.text.replaceAll("^", ""));
      writeFileSync(cardPath, scaffold, "utf8");
      changed.push(relativeCard);
    }
    propositions[proposition.handle] = { card: `entities/${proposition.handle}.rn` };
  }
  registry["propositions"] = Object.fromEntries(Object.entries(propositions).sort(([left], [right]) => left.localeCompare(right)));
  writeFileSync(registryPath, `${JSON.stringify(registry, null, 2)}\n`, "utf8");
  const committed = commitPaths(store.library, [...changed, "renown/renown-registry.json"], {
    verb: "track",
    subject: "record proposition identities",
    meta: { propositions: String(propositionsToRecord.length) },
  });
  if (!committed.ok) throw new Error(committed.errors.map((error) => error.message).join("; "));
}

function readFileMaybe(path: string): boolean {
  try {
    readFileSync(path);
    return true;
  } catch {
    return false;
  }
}

function clock(now: string): Clock {
  return { now: () => now as IsoUtcTimestamp };
}

function buildSprintManifest(store: ShoreStore, readingId: string, now: string) {
  const sourceArtifact = fileURLToPath(new URL("../spines/verify-reading.mjs", import.meta.url));
  const artifactBytes = readFileSync(sourceArtifact);
  const runtimeRoot = join(dirname(store.root), ".shore-runtime", sha256(store.root));
  const workspace = join(runtimeRoot, "workspaces", sha256(readingId));
  mkdirSync(workspace, { recursive: true });
  copyFileSync(sourceArtifact, join(workspace, "verify-reading.mjs"));
  const chain = sprintChain("shore-reading", [
    sprintStep({
      noun: "verify-reading",
      spine: { artifact: "verify-reading.mjs", digest: sha256(artifactBytes), args: ["reading.json"] },
      tissue: "The canonical Shore reading recomputes to its recorded seal.",
      print: has("evidence", "reading-sealed"),
    }),
  ]);
  const irOptions: CompileOptions = {
    namespace: "shore",
    revision: "1",
    compilerVersion: "shore-reading@1",
    provenance: { author: "Shore", tool: "shore", source: null, createdAt: now as IsoUtcTimestamp },
  };
  const promptDigest = sha256("Shore recorded seal verification");
  const manifest = freezeManifest(draftManifest(chain, {
    workspace,
    label: readingId,
    params: { readingId },
    judge: { provider: "recorded", promptVersion: PROMPT_VERSION, promptDigest: promptDigest as Sha256Hex },
    spawner: { kind: "system", enforcement: "none" },
    irOptions,
  }), clock(now));
  return { chain, manifest, workspace, promptDigest: promptDigest as Sha256Hex };
}

function verifyWithSprint(reading: Reading, store: ShoreStore, sprint: ReturnType<typeof buildSprintManifest>, now: string): void {
  const readingPath = join(sprint.workspace, "reading.json");
  writeFileSync(readingPath, `${canonicalJson(reading)}\n`, "utf8");
  const stdout = "SPRINT-EVIDENCE: reading-sealed\n";
  const request: JudgeRequest = {
    chainNoun: sprint.chain.noun,
    stepNoun: sprint.chain.steps[0]!.noun,
    ordinal: 0,
    tissue: sprint.chain.steps[0]!.tissue,
    evidence: ["reading-sealed"],
    exitCode: 0,
    signal: null,
    timedOut: false,
    stdoutDigest: sha256(stdout) as Sha256Hex,
    stderrDigest: sha256("") as Sha256Hex,
    stdoutExcerpt: stdout,
    promptVersion: PROMPT_VERSION,
  };
  const runStore = new RunStore({ db: join(dirname(sprint.workspace), "..", "sprint-runs.db"), env: {} });
  try {
    const report = startRun(sprint.chain, sprint.manifest, {
      spawner: systemSpawner,
      judge: recordedJudge([{ key: canonicalRequestKey(request), verdict: "pass", rationale: "The deterministic seal verifier passed." }], clock(now), sprint.promptDigest),
      clock: clock(now),
      store: runStore,
      readArtifact: (artifact) => readFileSync(join(sprint.workspace, artifact)),
    });
    if (!report.ok) throw new Error(`Sprint blocked reading publication: ${report.status}`);
  } finally {
    runStore.close();
  }
}

export function compileReading(input: CompileReadingInput): Reading {
  if (input.candidates.length === 0) throw new Error("a Shore reading requires at least one candidate hypothesis");
  for (const record of input.evidence) {
    if (record.grantId !== input.grant.grantId) {
      throw new Error(`evidence ${record.evidenceId} belongs to a different corpus grant`);
    }
    resolveEvidenceExcerpt(record);
  }
  const evidenceById = new Map(input.evidence.map((record) => [record.evidenceId, record]));
  for (const candidate of input.candidates) {
    if (candidate.evidenceIds.length === 0) throw new Error(`claim ${JSON.stringify(candidate.text)} has no evidence`);
    for (const id of candidate.evidenceIds) if (!evidenceById.has(id)) throw new Error(`claim cites unavailable evidence ${id}`);
    for (const id of candidate.competing?.evidenceIds ?? []) if (!evidenceById.has(id)) throw new Error(`competing claim cites unavailable evidence ${id}`);
    if (!candidate.evidenceIds.some((id) => {
      const record = evidenceById.get(id)!;
      return record.domain === candidate.domain && record.relation === "supports";
    })) throw new Error(`claim ${JSON.stringify(candidate.text)} has no supporting evidence in its declared domain ${JSON.stringify(candidate.domain)}`);
  }
  const ranked = input.candidates.map((candidate) => {
    // Once contradictory or limiting evidence is visible in a claim's domain,
    // regeneration may not make it disappear merely by omitting its id.
    const evidenceIds = [...new Set([
      ...candidate.evidenceIds,
      ...input.evidence
        .filter((record) => record.domain === candidate.domain && record.relation !== "supports")
        .map((record) => record.evidenceId),
    ])].sort();
    const normalized = { ...candidate, evidenceIds };
    const records = evidenceIds.map((id) => evidenceById.get(id)!);
    return { candidate: normalized, support: supportStrength(records, input.coverage, input.now) };
  });
  const anchors = new Set(
    [...ranked]
      .sort((left, right) => right.support - left.support || left.candidate.text.localeCompare(right.candidate.text))
      .slice(0, Math.min(3, ranked.length))
      .map((entry) => entry.candidate.text),
  );
  const statements = ranked
    .sort((left, right) => left.candidate.text.localeCompare(right.candidate.text))
    .map(({ candidate, support }, index) => {
      const proposition = propositionForCandidate(input.store, candidate.text, candidate.handle);
      return Object.freeze({
        statementId: `S${String(index + 1).padStart(2, "0")}`,
        proposition,
        evidenceIds: Object.freeze([...new Set(candidate.evidenceIds)].sort()),
        supportStrength: support,
        bet: betFromSupport(support),
        band: band(support),
        domain: candidate.domain,
        rationale: candidate.rationale,
        anchor: anchors.has(candidate.text),
        competing: candidate.competing === undefined ? null : Object.freeze({ ...candidate.competing, evidenceIds: Object.freeze([...candidate.competing.evidenceIds].sort()) }),
      });
    }) as unknown as ShoreStatement[];
  ensurePropositionCards(input.store, statements.map((statement) => statement.proposition));
  const evidenceDigest = evidenceSnapshotDigest(input.evidence);
  const readingIdentity = digestRecord({ subject: input.subject, grantId: input.grant.grantId, evidenceDigest, statements });
  const readingId = `reading:${readingIdentity}`;
  const sprint = buildSprintManifest(input.store, readingId, input.now);
  const configuredJudge = input.judge ?? {};
  const judge = {
    provider: configuredJudge.provider ?? "none" as const,
    model: configuredJudge.model ?? null,
    promptVersion: configuredJudge.promptVersion ?? "shore-hypothesis@1",
    promptDigest: configuredJudge.promptDigest ?? sha256("No external judge; hypotheses supplied as recorded input."),
    outputDigest: configuredJudge.outputDigest ?? sha256(canonicalJson(input.candidates)),
    decoding: { temperature: configuredJudge.temperature ?? "0", seed: configuredJudge.seed ?? null },
  };
  const body = {
    schema: "shore/reading@1" as const,
    readingId,
    subject: input.subject,
    corpusGrantDigest: sha256(canonicalJson(input.grant)),
    evidenceSnapshotDigest: evidenceDigest,
    scorerVersion: SCORER_VERSION,
    judge,
    coverage: input.coverage,
    statements: Object.freeze(statements),
    presentationSeed: input.presentationSeed ?? sha256(`presentation:${readingIdentity}`).slice(0, 32),
    sprintManifestDigest: sprint.manifest.digest,
    generatedAt: input.now,
    lineage: { priorReadingSeal: input.priorReadingSeal ?? null },
  };
  const reading = validateRecord("shore/reading@1", { ...body, seal: sha256(canonicalJson(body)) }) as Reading;
  verifyWithSprint(reading, input.store, sprint, input.now);
  return reading;
}

export function verifyReading(reading: Reading): boolean {
  const { seal, ...body } = reading;
  return sha256(canonicalJson(body)) === seal;
}
