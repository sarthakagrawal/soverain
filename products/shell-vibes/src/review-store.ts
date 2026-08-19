import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { atomicWrite, canonicalJson, readJson, sha256 } from "./canonical.ts";
import type { ProposalSet, PropositionReview, ReviewDocument, ReviewVerdict, WorkflowState } from "./types.ts";

export interface ReviewEvent {
  readonly schema: "shell-vibes/review-event@1";
  readonly at: string;
  readonly revision: number;
  readonly predecessorDigest: string | null;
  readonly reviewDigest: string;
  readonly review: ReviewDocument;
}

function gitPath(root: string, relative: string): string {
  const result = Bun.spawnSync(["git", "rev-parse", "--git-path", relative], { cwd: root, stdout: "pipe", stderr: "pipe" });
  if (result.exitCode !== 0) throw new Error(result.stderr.toString().trim());
  return resolve(root, result.stdout.toString().trim());
}

function cleanText(value: unknown, label: string, max: number): string {
  if (typeof value !== "string") throw new Error(`${label} must be a string`);
  if (Buffer.byteLength(value) > max) throw new Error(`${label} is too large`);
  return value;
}

function verdict(value: unknown): ReviewVerdict {
  if (value !== "true" && value !== "partly" && value !== "wrong" && value !== "unanswered") throw new Error("invalid verdict");
  return value;
}

export class ReviewStore {
  readonly #directory: string;
  readonly #snapshot: string;
  readonly #events: string;
  readonly #token: string;

  constructor(root: string, runId: string) {
    this.#directory = gitPath(root, `shell-vibes/${runId}`);
    this.#snapshot = resolve(this.#directory, "review.json");
    this.#events = resolve(this.#directory, "events.jsonl");
    this.#token = resolve(this.#directory, "csrf-token");
    mkdirSync(this.#directory, { recursive: true, mode: 0o700 });
  }

  initialize(state: WorkflowState, proposalSet: ProposalSet, token: string, now = new Date().toISOString()): ReviewDocument {
    if (existsSync(this.#snapshot)) return this.read();
    atomicWrite(this.#token, `${token}\n`);
    const review: ReviewDocument = Object.freeze({
      schema: "shell-vibes/review@1",
      runId: state.runId,
      revision: 0,
      predecessorDigest: null,
      requestDigest: state.requestDigest,
      proposalSetDigest: state.proposalSetDigest!,
      contextManifestDigest: state.contextManifestDigest!,
      baseTree: state.baseTree,
      selectedProposalId: null,
      propositions: Object.freeze(proposalSet.propositions.map((entry): PropositionReview => Object.freeze({ propositionId: entry.id, verdict: "unanswered", correction: "", note: "", revealedConfidence: false }))),
      generalNote: "",
      sealed: false,
      actor: "human-user",
      updatedAt: now,
    });
    this.#write(review);
    return review;
  }

  token(): string { return readFileSync(this.#token, "utf8").trim(); }
  read(): ReviewDocument { return readJson<ReviewDocument>(this.#snapshot); }

  update(raw: unknown, expectedRevision: number, proposalSet: ProposalSet, now = new Date().toISOString()): ReviewDocument {
    const current = this.read();
    if (current.revision !== expectedRevision) throw Object.assign(new Error(`stale review revision ${expectedRevision}; current is ${current.revision}`), { code: "STALE_REVIEW" });
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw new Error("review update must be an object");
    const value = raw as Record<string, unknown>;
    const selectedProposalId = value.selectedProposalId === null ? null : cleanText(value.selectedProposalId, "selectedProposalId", 128);
    if (selectedProposalId !== null && !proposalSet.proposals.some((proposal) => proposal.id === selectedProposalId)) throw new Error("selected proposal is unknown");
    if (!Array.isArray(value.propositions) || value.propositions.length !== proposalSet.propositions.length) throw new Error("review proposition set is incomplete");
    const byId = new Map((value.propositions as unknown[]).map((rawEntry) => {
      if (typeof rawEntry !== "object" || rawEntry === null || Array.isArray(rawEntry)) throw new Error("invalid proposition review");
      const entry = rawEntry as Record<string, unknown>;
      const id = cleanText(entry.propositionId, "propositionId", 128);
      return [id, entry] as const;
    }));
    const propositions = proposalSet.propositions.map((source): PropositionReview => {
      const entry = byId.get(source.id);
      if (entry === undefined) throw new Error(`missing review for ${source.id}`);
      const selectedVerdict = verdict(entry.verdict);
      const correction = cleanText(entry.correction ?? "", "correction", 16 * 1024);
      if ((selectedVerdict === "partly" || selectedVerdict === "wrong") && correction.trim() === "") throw new Error(`${selectedVerdict} requires a correction`);
      return Object.freeze({ propositionId: source.id, verdict: selectedVerdict, correction, note: cleanText(entry.note ?? "", "note", 16 * 1024), revealedConfidence: selectedVerdict !== "unanswered" });
    });
    const sealed = value.sealed === true;
    if (sealed && (selectedProposalId === null || propositions.some((entry) => entry.verdict === "unanswered"))) throw new Error("a sealed review requires one proposal and every proposition judgment");
    const predecessorDigest = sha256(canonicalJson(current));
    const next: ReviewDocument = Object.freeze({ ...current, revision: current.revision + 1, predecessorDigest, selectedProposalId, propositions: Object.freeze(propositions), generalNote: cleanText(value.generalNote ?? "", "generalNote", 32 * 1024), sealed, updatedAt: now });
    this.#write(next);
    return next;
  }

  #write(review: ReviewDocument): void {
    const bytes = canonicalJson(review);
    atomicWrite(this.#snapshot, bytes);
    const event: ReviewEvent = Object.freeze({ schema: "shell-vibes/review-event@1", at: review.updatedAt, revision: review.revision, predecessorDigest: review.predecessorDigest, reviewDigest: sha256(bytes), review });
    appendFileSync(this.#events, `${JSON.stringify(event)}\n`, { encoding: "utf8", mode: 0o600 });
  }

  exportTracked(runRoot: string): { readonly review: ReviewDocument; readonly eventCount: number; readonly digest: string } {
    const review = this.read();
    const events = readFileSync(this.#events, "utf8");
    const parsed = events.split("\n").filter(Boolean).map((line) => JSON.parse(line) as ReviewEvent);
    for (let index = 0; index < parsed.length; index += 1) {
      const event = parsed[index];
      if (event === undefined) throw new Error(`review event ${index} is missing`);
      if (event.revision !== index) throw new Error(`review event ${index} has a non-contiguous revision`);
      const predecessor = parsed[index - 1];
      if (index > 0 && (predecessor === undefined || event.predecessorDigest !== predecessor.reviewDigest)) throw new Error(`review event ${index} has a broken predecessor`);
    }
    const target = resolve(runRoot, "review");
    mkdirSync(target, { recursive: true });
    atomicWrite(resolve(target, "final.json"), canonicalJson(review));
    atomicWrite(resolve(target, "events.jsonl"), events);
    return Object.freeze({ review, eventCount: parsed.length, digest: sha256(canonicalJson(review)) });
  }
}
