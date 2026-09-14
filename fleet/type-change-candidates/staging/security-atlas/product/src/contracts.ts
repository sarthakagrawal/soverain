import { z } from 'zod';

export const id = z.string().regex(/^[a-z][a-z0-9-]{0,79}$/);
export const text = z.string().max(12000);
export const EpochSeconds = z.string().regex(/^(0|[1-9][0-9]{0,10})$/);
export const Fact = z.object({
  id, question: id, answer: text, basis: z.enum(['user-report', 'observation', 'assumption']),
  certainty: z.enum(['confirmed', 'suspected', 'unknown']), updatedAt: z.string(),
}).strict();
export const Entity = z.object({ id, label: z.string().min(1).max(100), kind: z.enum(['account','device','person','recovery','resource']), importance: z.enum(['essential','important','ordinary']), notes: z.string().max(1000) }).strict();
export const Relation = z.object({ id, from: id, to: id, kind: z.enum(['recovers','can-access','depends-on','protects','exposes']) }).strict();
export const ThreatScenario = z.object({ id, title: z.string().min(1).max(150), consequence: z.string().max(2000), severity: z.enum(['critical','high','moderate']), exposure: z.enum(['observed','possible','unknown']), assetIds: z.array(id).max(50), actorIds: z.array(id).max(50), actionIds: z.array(id).max(30).default([]), basis: z.literal('user-report') }).strict();
export const PlanningChoice = z.object({ actionId:id, prerequisites:z.enum(['unreviewed','ready','blocked']), burden:z.enum(['unknown','manageable','too-much']), preference:z.enum(['unranked','preferred','defer']), note:z.string().max(1000) }).strict();
export const Profile = z.object({
  id, name: z.string().max(100), jurisdiction: z.string().max(4),
  facts: z.array(Fact).max(200), completed: z.array(id).max(200),
  notes: z.string().max(6000),
  entities: z.array(Entity).max(100).default([]), relations: z.array(Relation).max(300).default([]), scenarios: z.array(ThreatScenario).max(100).default([]),
  planning: z.array(PlanningChoice).max(200).default([]),
}).strict();
export const Observation = z.object({
  id, check: z.enum(['os', 'filevault', 'gatekeeper', 'firewall', 'updates', 'locking']),
  status: z.enum(['protected', 'attention', 'unknown']), value: text, observedAt: EpochSeconds,
  basis: z.literal('observation'), consentId: z.string(),
}).strict();
export const Consent = z.object({
  id: z.string(), scope: z.array(z.enum(['os', 'filevault', 'gatekeeper', 'firewall', 'updates', 'locking', 'permissions', 'notifications'])),
  mode: z.enum(['checks', 'guardian']), grantedAt: EpochSeconds, expiresAt: EpochSeconds, revoked: z.boolean(),
  verificationKey: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  revokedAt: EpochSeconds.optional(),
}).strict();
export const Concept = z.object({
  id, aliases: z.array(text).max(30), definition: text, primitive: z.boolean(),
  components: z.array(id).max(14), revision: z.number().int().positive(),
}).strict();
export const Evidence = z.object({
  id, title: text, publisher: text, url: z.string().url(), published: z.string(), retrieved: z.string(),
  passage: z.string().max(150), summary: text, applicability: text, jurisdiction: z.array(z.string()),
  limitations: text, contradictions: z.array(id), concepts: z.array(id), reviewDue: z.string(),
  strength: z.enum(['official-guidance', 'specialist-guidance', 'peer-reviewed', 'preprint']),
}).strict();
export const Action = z.object({
  id, title: text, domain: id, condition: z.array(z.object({ question: id, values: z.array(text) }).strict()),
  severity: z.enum(['critical', 'high', 'moderate']), phase: z.enum(['now', 'next', 'maintain']),
  summary: text, benefit: text, effort: text, cost: z.enum(['free', 'optional-cost']),
  prerequisites: z.array(text), adverseEffects: z.array(text), steps: z.array(text),
  verification: text, recovery: text, alternatives: z.array(text),
  sourceIds: z.array(id).min(1), concepts: z.array(id), safetySensitive: z.boolean(),
}).strict();
export const Question = z.object({
  id, domain: id, title: text, why: text, options: z.array(text).min(2),
  prerequisite: z.object({ question: id, values: z.array(text) }).strict().nullable(),
}).strict();
export const Runtime = z.object({
  endpoint: z.literal('http://127.0.0.1:1234/v1'), model: z.string().max(200), token: z.string().max(500),
  context: z.literal(32768), attested: z.boolean(),
}).strict();
export const State = z.object({
  schema: z.literal('security-atlas/1'), revision: z.number().int().nonnegative(),
  activeProfile: id, profiles: z.array(Profile).min(1).max(20), observations: z.array(Observation).max(200),
  consents: z.array(Consent).max(100), history: z.array(z.object({
    id: z.string(), at: z.string(), kind: id, detail: text,
  }).strict()).max(1000),
  drafts: z.array(z.object({ id, source: z.string().max(200000), at: z.string(), reason: text }).strict()).max(50),
  nativeActions: z.array(z.object({ id: z.string().uuid(), kind: z.enum(['permissions','locking','backup','firewall']), before: z.string().max(2000), at: z.string(), status: z.enum(['prepared','verified','failed','rolled-back']), detail: z.string().max(2000) }).strict()).max(100).default([]),
  lockMinutes: z.number().int().min(1).max(30), runtime: Runtime,
}).strict();
export const Mutation = z.discriminatedUnion('operation', [
  z.object({ operation:z.literal('planning'), profileId:id, choice:PlanningChoice }).strict(),
  z.object({ operation: z.literal('entity'), profileId: id, entity: Entity }).strict(),
  z.object({ operation: z.literal('relation'), profileId: id, relation: Relation }).strict(),
  z.object({ operation: z.literal('scenario'), profileId: id, scenario: ThreatScenario }).strict(),
  z.object({ operation: z.literal('remove-entity'), profileId: id, entityId: id }).strict(),
  z.object({ operation: z.literal('answer'), profileId: id, question: id, answer: text, certainty: z.enum(['confirmed', 'suspected', 'unknown']) }).strict(),
  z.object({ operation: z.literal('profile'), name: z.string().min(1).max(100), jurisdiction: z.string().max(4) }).strict(),
  z.object({ operation: z.literal('switch'), profileId: id }).strict(),
  z.object({ operation: z.literal('complete'), profileId: id, actionId: id, completed: z.boolean() }).strict(),
  z.object({ operation: z.literal('notes'), profileId: id, notes: z.string().max(6000) }).strict(),
  z.object({ operation: z.literal('import'), source: z.string().max(200000) }).strict(),
  z.object({ operation: z.literal('delete-profile'), profileId: id }).strict(),
]);
export const ModelOutput = z.object({
  explanation: z.string().max(6000), uncertainty: z.array(z.string().max(1000)).max(12),
  sourceIds: z.array(id).min(1).max(12), suggestedActionIds: z.array(id).max(12),
  followUpQuestions: z.array(z.string().max(500)).max(5),
}).strict();
export type ProfileData = z.infer<typeof Profile>;
export type StateData = z.infer<typeof State>;
export type EvidenceData = z.infer<typeof Evidence>;
export type ActionData = z.infer<typeof Action>;
export type ConceptData = z.infer<typeof Concept>;
