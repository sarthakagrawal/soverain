/** Shore's public records. ArkType is the single source for runtime and JSON-schema validation. */
import { type } from "arktype";

const isoUtc = type("string").narrow((value) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(value));
const sha256Hex = type("string").narrow((value) => /^[0-9a-f]{64}$/.test(value));
const nonEmpty = type("string").narrow((value) => value.length > 0);
const probability = type("number").narrow((value) => value >= 0.05 && value <= 0.95);
const unit = type("number").narrow((value) => value >= 0 && value <= 1);
const nonNegativeInteger = type("number").narrow((value) => Number.isInteger(value) && value >= 0);

const deskGrantSchema = type({
  "+": "reject",
  root: nonEmpty,
  desk: nonEmpty,
  definitionDigest: sha256Hex,
  treeRef: nonEmpty,
  snapshotDigest: sha256Hex,
  members: nonNegativeInteger,
});

const egressSchema = type({
  "+": "reject",
  mode: "'none' | 'review-required'",
  provider: "string | null",
  model: "string | null",
});

export const corpusGrantSchema = type({
  "+": "reject",
  schema: "'shore/corpus-grant@1'",
  grantId: nonEmpty,
  name: nonEmpty,
  desks: deskGrantSchema.array(),
  enforcement: "'advisory' | 'native'",
  modelEgress: egressSchema,
  createdAt: isoUtc,
  revokedAt: isoUtc.or(type("null")),
});

const sourceIdentitySchema = type({
  "+": "reject",
  root: nonEmpty,
  commit: nonEmpty,
  blobSha: nonEmpty,
  path: nonEmpty,
  startByte: nonNegativeInteger,
  endByte: nonNegativeInteger,
  quoteDigest: sha256Hex,
  eventDate: "string | null",
});

export const evidenceSchema = type({
  "+": "reject",
  schema: "'shore/evidence@1'",
  evidenceId: nonEmpty,
  grantId: nonEmpty,
  source: sourceIdentitySchema,
  sourceCategory: nonEmpty,
  domain: nonEmpty,
  relation: "'supports' | 'contradicts' | 'limits'",
  summary: nonEmpty,
  createdAt: isoUtc,
});

const coverageSchema = type({
  "+": "reject",
  visibleDesks: "string[]",
  visiblePeriods: "string[]",
  visibleMedia: "string[]",
  visibleDomains: "string[]",
  absent: "string[]",
  excluded: "string[]",
  band: "'thin' | 'partial' | 'broad'",
});

const propositionSchema = type({
  "+": "reject",
  handle: nonEmpty,
  version: nonNegativeInteger,
  text: nonEmpty,
  digest: sha256Hex,
  predecessorDigest: sha256Hex.or(type("null")),
  editKind: "'initial' | 'clarify' | 'narrow' | 'widen' | 'split' | 'merge'",
});

const competingSchema = type({
  "+": "reject",
  text: nonEmpty,
  evidenceIds: "string[]",
  prediction: nonEmpty,
});

const statementSchema = type({
  "+": "reject",
  statementId: nonEmpty,
  proposition: propositionSchema,
  evidenceIds: "string[]",
  supportStrength: unit,
  bet: probability,
  band: "'settled' | 'firm' | 'provisional' | 'speculative'",
  domain: nonEmpty,
  rationale: nonEmpty,
  anchor: "boolean",
  competing: competingSchema.or(type("null")),
});

const judgeManifestSchema = type({
  "+": "reject",
  provider: "'none' | 'recorded' | 'command'",
  model: "string | null",
  promptVersion: nonEmpty,
  promptDigest: sha256Hex,
  outputDigest: sha256Hex,
  decoding: { "+": "reject", temperature: "string", seed: "string | null" },
});

export const readingSchema = type({
  "+": "reject",
  schema: "'shore/reading@1'",
  readingId: nonEmpty,
  subject: nonEmpty,
  corpusGrantDigest: sha256Hex,
  evidenceSnapshotDigest: sha256Hex,
  scorerVersion: nonEmpty,
  judge: judgeManifestSchema,
  coverage: coverageSchema,
  statements: statementSchema.array(),
  presentationSeed: nonEmpty,
  sprintManifestDigest: sha256Hex,
  generatedAt: isoUtc,
  seal: sha256Hex,
  lineage: { "+": "reject", priorReadingSeal: sha256Hex.or(type("null")) },
});

const correctionSchema = type({
  "+": "reject",
  proposition: propositionSchema,
  relation: "'supersedes' | 'splits' | 'merges'",
});

const evidenceChallengeSchema = type({
  "+": "reject",
  evidenceId: nonEmpty,
  reason: nonEmpty,
});

export const resolutionSchema = type({
  "+": "reject",
  schema: "'shore/resolution@1'",
  resolutionId: nonEmpty,
  readingSeal: sha256Hex,
  statementDigest: sha256Hex,
  resolverId: nonEmpty,
  resolverRole: "'self' | 'trusted-reader'",
  verdict: "'true' | 'false' | 'partly' | 'unclear'",
  correction: correctionSchema.or(type("null")),
  note: "string",
  resolvedAt: isoUtc,
  evidenceChallenge: evidenceChallengeSchema.or(type("null")),
});

const reviewStatementSchema = type({
  "+": "reject",
  statementDigest: sha256Hex,
  statementId: nonEmpty,
  proposition: propositionSchema,
  domain: nonEmpty,
});

export const reviewPackSchema = type({
  "+": "reject",
  schema: "'shore/review-pack@1'",
  readingSeal: sha256Hex,
  subject: nonEmpty,
  statements: reviewStatementSchema.array(),
  selectedEvidence: type({ "+": "reject", evidenceId: nonEmpty, excerpt: nonEmpty }).array(),
  createdAt: isoUtc,
  digest: sha256Hex,
});

const calibrationBinSchema = type({
  "+": "reject",
  lo: unit,
  hi: unit,
  samples: nonNegativeInteger,
  meanBet: unit,
  observedAgreement: unit,
  suppressed: "boolean",
});

export const calibrationSchema = type({
  "+": "reject",
  schema: "'shore/calibration@1'",
  generatedAt: isoUtc,
  minimumBinSamples: nonNegativeInteger,
  segments: type({
    "+": "reject",
    scorerVersion: nonEmpty,
    domain: nonEmpty,
    coverageBand: "'thin' | 'partial' | 'broad'",
    resolverRole: "'self' | 'trusted-reader'",
    samples: nonNegativeInteger,
    brier: "number | null",
    bins: calibrationBinSchema.array(),
  }).array(),
});

export type CorpusGrant = typeof corpusGrantSchema.infer;
export type Evidence = typeof evidenceSchema.infer;
export type Reading = typeof readingSchema.infer;
export type Resolution = typeof resolutionSchema.infer;
export type ReviewPack = typeof reviewPackSchema.infer;
export type Calibration = typeof calibrationSchema.infer;
export type ShoreStatement = Reading["statements"][number];
export type PropositionVersion = ShoreStatement["proposition"];
export type Coverage = Reading["coverage"];

export const publicSchemas = {
  "shore/corpus-grant@1": corpusGrantSchema,
  "shore/evidence@1": evidenceSchema,
  "shore/reading@1": readingSchema,
  "shore/resolution@1": resolutionSchema,
  "shore/review-pack@1": reviewPackSchema,
  "shore/calibration@1": calibrationSchema,
} as const;

export class ShoreValidationError extends Error {
  constructor(readonly schema: string, readonly summary: string) {
    super(`${schema}: ${summary}`);
    this.name = "ShoreValidationError";
  }
}

export function validateRecord<K extends keyof typeof publicSchemas>(schema: K, value: unknown): (typeof publicSchemas)[K]["infer"] {
  const checked = publicSchemas[schema](value);
  if (checked instanceof type.errors) throw new ShoreValidationError(schema, checked.summary);
  return checked as (typeof publicSchemas)[K]["infer"];
}
