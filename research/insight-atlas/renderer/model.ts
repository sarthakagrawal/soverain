import type {Insight} from '../atlas.ts';

export interface PublicRecord {
  line: number;
  fields: Record<string, string[]>;
  text?: string;
}

export interface AtlasData {
  cards: Insight[];
  reviews: Record<string, PublicRecord[]>;
  types: PublicRecord[];
  coverage: PublicRecord[];
  sources: PublicRecord[];
  glossary: PublicRecord[];
  orientation: string[];
  coverageBoundary: string;
  sourceDigest: string;
  vocabularies: Record<string, readonly string[]>;
}

export const first = (record: PublicRecord, field: string) => record.fields[field]?.[0] ?? '';
export const value = (card: Insight, field: string) => card.fields[field]?.[0] ?? '';
export const human = (text: string) => text.replaceAll('-', ' ');
export const escapeHTML = (text: string) => String(text).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
export const safeJSON = (data: unknown) => JSON.stringify(data).replaceAll('<','\\u003c').replaceAll('>','\\u003e').replaceAll('&','\\u0026').replaceAll('\u2028','\\u2028').replaceAll('\u2029','\\u2029');

export const labels: Record<string, string> = {
  id: 'Insight identifier', title: 'Title', domain: 'Subject', origin: 'Claim origin', claim: 'Claim',
  'plain-language': 'Plain-language explanation', mechanism: 'Mechanism', relevance: 'Why it matters',
  applicability: 'When to use it', 'non-applicability': 'When it does not apply', novelty: 'Novelty',
  'novelty-basis': 'Basis for the novelty assessment', 'prior-art-gap': 'What the prior-art comparison leaves unresolved',
  implementation: 'Implementation', 'evidence-strength': 'Evidence strength', limitation: 'Main limitation',
  falsifier: 'What would change this conclusion', example: 'Example', counterexample: 'Counterexample',
  'design-implication': 'Design implication', 'visual-model': 'Proposed visual model', interaction: 'Proposed interaction',
  prerequisites: 'Prerequisites', glossary: 'Glossary', confidence: 'Reviewer confidence',
  'next-experiment': 'Next experiment', reviewer: 'Reviewer', 'review-verdict': 'Review verdict',
  source: 'Repository evidence and source traces', 'prior-art': 'Prior art and primary sources', relation: 'Authored relationships',
  'type-reference': 'Explicit type references', 'prior-claim': 'Earlier claims', 'test-fact': 'Learning checkpoints',
  'insight-id': 'Insight identifier', 'relevance-review': 'Review of relevance', 'relevance-assessment': 'Assessment of relevance',
  'applicability-review': 'Review of applicability', 'applicability-assessment': 'Assessment of applicability',
  'novelty-review': 'Review of novelty', 'novelty-assessment': 'Assessment of novelty', 'evidence-review': 'Review of evidence',
  'evidence-audit': 'Evidence audit', 'review-rationale': 'Review rationale', 'adversarial-review': 'Adversarial challenge',
  verdict: 'Review verdict', 'reviewed-artifact-digest': 'Reviewed artifact SHA-256',
};

export const valueLabels: Record<string, string> = {
  claimed: 'Claimed in the repository', inferred: 'Inferred in this review',
  'established-foundation': 'Established foundation', 'distinctive-integration': 'Distinctive integration',
  'candidate-novel-mechanism': 'Candidate novel mechanism', 'speculative-hypothesis': 'Speculative hypothesis',
  'contradicted-claim': 'Contradicted claim', 'normative-and-code': 'Normative and code',
  'code-and-tests': 'Code and tests', 'design-only': 'Design only', 'inference-only': 'Inference only',
  'accepted-with-limits': 'Accepted with limits', implemented: 'Implemented', partial: 'Partial', proposed: 'Proposed',
  historical: 'Historical', unverified: 'Unverified', conflicting: 'Conflicting', high: 'High', medium: 'Medium', low: 'Low',
  revised: 'Revised', rejected: 'Rejected',
};

export const meanings: Record<string, string> = {
  implemented: 'Identified code realizes the bounded mechanism. This does not mean production readiness, passing every test, or proven operating-system isolation.',
  partial: 'Some important part exists, and some part is missing.',
  proposed: 'Described, but not verified as implemented in the surveyed tree.',
  historical: 'This finding concerns an earlier design or package.',
  unverified: 'The review lacks enough direct evidence to characterize present operation.',
  'established-foundation': 'An established idea supplies the main mechanism.',
  'distinctive-integration': 'The arrangement or application is the contribution.',
  'candidate-novel-mechanism': 'A specific difference warrants investigation; historical priority is unestablished.',
  'speculative-hypothesis': 'The key benefit or mechanism is untested.',
  'contradicted-claim': 'The proposition is defeated as stated. Read the claim and limitation together.',
  'normative-and-code': 'The evidence ties a stated contract to identified implementation.',
  'code-and-tests': 'The evidence includes concrete tests; disclosed failures and scope still matter.',
  'design-only': 'The evidence is a proposed design.',
  'inference-only': 'The support is the reviewer’s deduction.',
  conflicting: 'The sources disagree, or code and prose disagree.',
};

export const domainNames: Record<string, string> = {
  renown: 'Renown', types: 'Types', memory: 'Memory', economics: 'Economics', isolation: 'Isolation',
  orchestration: 'Orchestration', versioning: 'Versioning', philosophy: 'Philosophy', interface: 'Interface', methodology: 'Methodology',
};

export const domainDescriptions: Record<string, string> = {
  renown: 'Queryable structure around exact spans of writing.', types: 'Rules for valid composition and explicit differences.',
  memory: 'Recorded events, attributed interpretations, and selected views.', economics: 'Value calculations relative to an evaluator.',
  isolation: 'Policy, grounded authority, and separately verified enforcement.', orchestration: 'Executable workflows, judgments, and shared stack governance.',
  versioning: 'Recorded content, changes, and reproducible views.', philosophy: 'Claims about meaning, knowledge, and human purpose.',
  interface: 'Tools for reading, authoring, selecting, and inspecting.', methodology: 'Evidence, evaluation, and revisable research practice.',
};

export function explicitTypeReference(reference: string,name: string,path: string): boolean {
  if(!reference.includes(path))return false;
  let at=reference.indexOf(name);
  while(at>=0){
    const before=reference[at-1]??'',after=reference[at+name.length]??'';
    if(!/[\p{L}\p{N}_$]/u.test(before)&&!/[\p{L}\p{N}_$]/u.test(after))return true;
    at=reference.indexOf(name,at+1);
  }
  return false;
}

export interface Filters { q: string; domain: string; implementation: string; novelty: string; 'evidence-strength': string; origin: string; confidence: string; }
export const emptyFilters = (): Filters => ({q:'',domain:'',implementation:'',novelty:'','evidence-strength':'',origin:'',confidence:''});
export const filterFields = ['domain','implementation','novelty','evidence-strength','origin','confidence'] as const;
export function filterCards(cards: Insight[], filters: Filters): Insight[] {
  const terms = filters.q.toLocaleLowerCase('en').trim().split(/\s+/).filter(Boolean);
  return cards.filter(card => filterFields.every(field => !filters[field] || value(card,field) === filters[field]) &&
    terms.every(term => Object.values(card.fields).flat().join('\n').toLocaleLowerCase('en').includes(term)));
}

export function parseIds(raw: string, cards: Insight[]): {ids: string[]; error?: string} {
  let decoded: string;
  try { decoded = decodeURIComponent(raw); } catch { return {ids:[],error:'The reading link contains an invalid encoded identifier.'}; }
  if (!decoded) return {ids:[],error:'Choose one or more insights to make a reading collection.'};
  const ids = decoded.split(',');
  const known = new Set(cards.map(c => c.id));
  if (ids.length > cards.length || ids.some(id => !/^[a-z]+(?:-[a-z]+)*-\d+$/.test(id) || !known.has(id))) return {ids:[],error:'This reading link contains an unknown insight identifier. Use the subject index to choose an existing insight.'};
  return {ids:[...new Set(ids)]};
}

export const studyPaths = [
  {id:'new-reader', name:'New reader', aim:'Learn the basic distinctions before following the wider research.', ids:['rn-001','ty-001','me-001','me-007','iso-001','iso-005','wf-001','wf-008']},
  {id:'language-designer', name:'Language designer', aim:'Follow occurrence identity, scope, interpretation, and type boundaries.', ids:['rn-001','rn-002','rn-003','rn-005','rn-013','rn-016','ty-003','ty-006']},
  {id:'systems-engineer', name:'Systems engineer', aim:'Separate descriptions of authority from launch, enforcement, and reproducibility.', ids:['iso-001','iso-005','iso-006','iso-008','iso-017','wf-001','wf-009','wf-010']},
  {id:'economist', name:'Economist', aim:'Inspect the evaluator, accounting rules, attribution, and value choices.', ids:['me-007','me-008','me-009','me-010','me-015','me-018','me-023','me-025']},
  {id:'skeptical-researcher', name:'Skeptical researcher', aim:'Investigate priority, counterexamples, assumptions, and what evidence could defeat a claim.', ids:['rn-031','rn-025','rn-027','ty-006','ty-008','me-026','wf-027','wf-053']},
  {id:'interface-designer', name:'Interface designer', aim:'Connect readable distinctions, equal information, provenance, and evaluation limits.', ids:['rn-001','wf-018','wf-023','wf-014','wf-031','ty-008','wf-034','wf-053']},
];
