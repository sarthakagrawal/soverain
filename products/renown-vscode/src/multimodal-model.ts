import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";

export const SIGNREP_MODEL_ID = "signrep-hiera-b-v0.0.1";
export const SIGNREP_RELEASE = "v0.0.1";
export const SIGNREP_COMMIT = "64e71946fe1efa6857703d15ebbb69c04023e407";
export const SIGNREP_CHECKPOINT_URL = "https://github.com/ryanwongsa/SignRep/releases/download/v0.0.1/ckpt.pt";
export const SIGNREP_CHECKPOINT_SHA256 = "f8be8ca44aec4d7066175dccc681338f376ec86de6ba72bc79223a6bbd3c766b";
export const SIGNREP_LICENSE_URL = "https://creativecommons.org/licenses/by-nc-sa/4.0/";

export type LabelProvenance = "teaching" | "confirmed" | "weak" | "corrected" | "unlabeled";

export interface RankedRagCandidate {
  readonly rag: string;
  /** Calibrated probability-like score in descending order. */
  readonly confidence: number;
  /** Cosine similarity before calibration. */
  readonly similarity: number;
}

export interface ModelManifest {
  readonly schemaVersion: 1;
  readonly modelId: string;
  readonly provider: "signrep" | "landmark-fallback";
  readonly baseCommit: string;
  readonly checkpointSha256: string;
  readonly installedAt: string;
  readonly license: "CC-BY-NC-SA-4.0" | "internal-fallback";
  readonly privateNonCommercial: boolean;
  readonly trainingSnapshot?: string;
  readonly metrics?: Readonly<Record<string, number>>;
  readonly priorModelId?: string;
}

export interface SignSample {
  readonly eventId: string;
  readonly mediaPath: string | null;
  readonly features: readonly (readonly number[])[];
  readonly quality?: number;
}

export interface RagPrototype {
  readonly rag: string;
  readonly embeddings: readonly (readonly number[])[];
  readonly acceptedTakes: number;
  readonly verificationPasses: number;
  readonly alwaysConfirm: boolean;
}

export interface SignModelResult {
  readonly modelId: string;
  readonly embedding: readonly number[];
  readonly candidates: readonly RankedRagCandidate[];
  readonly quality: number;
  readonly requiresConfirmation: boolean;
}

export interface SignModelProvider {
  readonly manifest: ModelManifest;
  embed(sample: SignSample): Promise<readonly number[]>;
  rank(sample: SignSample, prototypes: readonly RagPrototype[]): Promise<SignModelResult>;
  dispose(): void;
}

export function normalizeVector(values: readonly number[]): number[] {
  const magnitude = Math.sqrt(values.reduce((sum, value) => sum + value * value, 0));
  return magnitude > 0 ? values.map((value) => value / magnitude) : values.map(() => 0);
}

export function cosineSimilarity(left: readonly number[], right: readonly number[]): number {
  if (left.length === 0 || left.length !== right.length) return -1;
  const a = normalizeVector(left);
  const b = normalizeVector(right);
  return a.reduce((sum, value, index) => sum + value * (b[index] ?? 0), 0);
}

function meanEmbedding(embeddings: readonly (readonly number[])[]): number[] {
  const width = embeddings[0]?.length ?? 0;
  if (width === 0) return [];
  const mean = Array.from({ length: width }, () => 0);
  let count = 0;
  for (const embedding of embeddings) {
    if (embedding.length !== width) continue;
    count++;
    for (let index = 0; index < width; index++) mean[index] = (mean[index] ?? 0) + (embedding[index] ?? 0);
  }
  return count === 0 ? [] : normalizeVector(mean.map((value) => value / count));
}

export function rankEmbedding(
  embedding: readonly number[],
  prototypes: readonly RagPrototype[],
  limit = 5,
): RankedRagCandidate[] {
  const scored = prototypes.flatMap((prototype): RankedRagCandidate[] => {
    const mean = meanEmbedding(prototype.embeddings);
    if (mean.length !== embedding.length || mean.length === 0) return [];
    const similarity = cosineSimilarity(embedding, mean);
    return [{ rag: prototype.rag, similarity, confidence: 0 }];
  }).sort((left, right) => right.similarity - left.similarity || left.rag.localeCompare(right.rag));
  if (scored.length === 0) return [];
  const exponentials = scored.map((candidate) => Math.exp((candidate.similarity - scored[0]!.similarity) / 0.08));
  const total = exponentials.reduce((sum, value) => sum + value, 0);
  return scored.slice(0, limit).map((candidate, index) => ({
    ...candidate,
    confidence: total === 0 ? 0 : (exponentials[index] ?? 0) / total,
  }));
}

export function requiresTopFive(candidates: readonly RankedRagCandidate[], quality: number): boolean {
  const first = candidates[0];
  if (first === undefined || quality < 0.65) return true;
  const second = candidates[1];
  return first.confidence < 0.90 || (second !== undefined && first.confidence - second.confidence < 0.15);
}

/**
 * Compact pose fallback used before the private SignRep checkpoint is installed.
 * It deliberately remains a provider so installing SignRep changes no editor or
 * archive contracts.
 */
export class LandmarkSignModelProvider implements SignModelProvider {
  readonly manifest: ModelManifest = {
    schemaVersion: 1,
    modelId: "renown-landmark-fallback-v2",
    provider: "landmark-fallback",
    baseCommit: "builtin",
    checkpointSha256: "builtin",
    installedAt: new Date(0).toISOString(),
    license: "internal-fallback",
    privateNonCommercial: false,
  };

  async embed(sample: SignSample): Promise<readonly number[]> {
    if (sample.features.length === 0) return [];
    const width = Math.max(...sample.features.map((frame) => frame.length));
    const frames = sample.features.filter((frame) => frame.length === width);
    if (frames.length === 0 || width === 0) return [];
    const sampled = Array.from({ length: 18 }, (_, index) => {
      const position = frames.length === 1 ? 0 : index * (frames.length - 1) / 17;
      return frames[Math.round(position)]!;
    });
    const mean = Array.from({ length: width }, (_, column) =>
      sampled.reduce((sum, frame) => sum + (frame[column] ?? 0), 0) / sampled.length,
    );
    const spread = Array.from({ length: width }, (_, column) => Math.sqrt(
      sampled.reduce((sum, frame) => sum + ((frame[column] ?? 0) - (mean[column] ?? 0)) ** 2, 0) / sampled.length,
    ));
    const motion = Array.from({ length: width }, (_, column) =>
      sampled.slice(1).reduce((sum, frame, index) => sum + Math.abs((frame[column] ?? 0) - (sampled[index]?.[column] ?? 0)), 0) / 17,
    );
    return normalizeVector([...mean, ...spread, ...motion]);
  }

  async rank(sample: SignSample, prototypes: readonly RagPrototype[]): Promise<SignModelResult> {
    const embedding = await this.embed(sample);
    const candidates = rankEmbedding(embedding, prototypes);
    const populatedFrames = sample.features.filter((frame) => frame.some((value) => Number.isFinite(value))).length;
    const quality = Math.min(sample.quality ?? 1, populatedFrames / 18);
    return {
      modelId: this.manifest.modelId,
      embedding,
      candidates,
      quality,
      requiresConfirmation: requiresTopFive(candidates, quality),
    };
  }

  dispose(): void {}
}

interface WorkerResponse {
  readonly id: number;
  readonly embedding?: readonly number[];
  readonly error?: string;
}

/** Runs the user-installed SignRep checkpoint in a private local Python worker. */
export class SignRepModelProvider implements SignModelProvider {
  readonly manifest: ModelManifest;
  #worker: ChildProcessWithoutNullStreams | null = null;
  #lineBuffer = "";
  #nextId = 1;
  readonly #pending = new Map<number, { resolve: (embedding: readonly number[]) => void; reject: (error: Error) => void }>();

  constructor(
    private readonly python: string,
    private readonly workerScript: string,
    private readonly modelRoot: string,
    manifest?: ModelManifest,
  ) {
    this.manifest = manifest ?? JSON.parse(readFileSync(join(modelRoot, "model-manifest.json"), "utf8")) as ModelManifest;
  }

  private process(): ChildProcessWithoutNullStreams {
    if (this.#worker !== null) return this.#worker;
    const worker = spawn(this.python, [this.workerScript, "--model-root", this.modelRoot], { stdio: ["pipe", "pipe", "pipe"] });
    this.#worker = worker;
    worker.stdout.setEncoding("utf8");
    worker.stdout.on("data", (chunk: string) => this.consume(chunk));
    worker.stderr.setEncoding("utf8");
    worker.stderr.on("data", () => {});
    const fail = (reason: string) => {
      if (this.#worker === worker) this.#worker = null;
      for (const pending of this.#pending.values()) pending.reject(new Error(reason));
      this.#pending.clear();
    };
    worker.on("error", (error) => fail(error.message));
    worker.on("exit", (code) => fail(`SignRep worker exited with status ${String(code)}`));
    return worker;
  }

  private consume(chunk: string): void {
    this.#lineBuffer += chunk;
    for (;;) {
      const newline = this.#lineBuffer.indexOf("\n");
      if (newline < 0) return;
      const line = this.#lineBuffer.slice(0, newline).trim();
      this.#lineBuffer = this.#lineBuffer.slice(newline + 1);
      if (line === "") continue;
      let response: WorkerResponse;
      try { response = JSON.parse(line) as WorkerResponse; } catch { continue; }
      const pending = this.#pending.get(response.id);
      if (pending === undefined) continue;
      this.#pending.delete(response.id);
      if (response.error !== undefined) pending.reject(new Error(response.error));
      else if (Array.isArray(response.embedding)) pending.resolve(normalizeVector(response.embedding));
      else pending.reject(new Error("SignRep worker returned no embedding"));
    }
  }

  async embed(sample: SignSample): Promise<readonly number[]> {
    if (sample.mediaPath === null || !existsSync(sample.mediaPath)) throw new Error("SignRep needs the captured sign video before it is encrypted");
    const id = this.#nextId++;
    const rgb = await new Promise<readonly number[]>((resolve, reject) => {
      this.#pending.set(id, { resolve, reject });
      this.process().stdin.write(`${JSON.stringify({ id, command: "embed", path: sample.mediaPath })}\n`);
    });
    const landmarks = await new LandmarkSignModelProvider().embed(sample);
    if (landmarks.length === 0) return rgb;
    const rgbWeight = Math.sqrt(0.8);
    const landmarkWeight = Math.sqrt(0.2);
    return normalizeVector([
      ...rgb.map((value) => value * rgbWeight),
      ...landmarks.map((value) => value * landmarkWeight),
    ]);
  }

  async rank(sample: SignSample, prototypes: readonly RagPrototype[]): Promise<SignModelResult> {
    const embedding = await this.embed(sample);
    const candidates = rankEmbedding(embedding, prototypes);
    const populatedFrames = sample.features.filter((frame) => frame.some((value) => Number.isFinite(value) && value !== 0)).length;
    const quality = embedding.length >= 768 ? Math.min(sample.quality ?? 1, 0.7 + 0.3 * populatedFrames / 18) : 0;
    return {
      modelId: this.manifest.modelId,
      embedding,
      candidates,
      quality,
      requiresConfirmation: requiresTopFive(candidates, quality),
    };
  }

  dispose(): void {
    this.#worker?.kill("SIGTERM");
    this.#worker = null;
  }
}

export function sha256File(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

export function validSignRepInstall(modelRoot: string): boolean {
  const checkpoint = join(modelRoot, "ckpt.pt");
  const manifestPath = join(modelRoot, "model-manifest.json");
  if (!existsSync(checkpoint) || !existsSync(manifestPath)) return false;
  try {
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as ModelManifest;
    return manifest.modelId === SIGNREP_MODEL_ID
      && manifest.checkpointSha256 === SIGNREP_CHECKPOINT_SHA256
      && basename(checkpoint) === "ckpt.pt";
  } catch {
    return false;
  }
}
