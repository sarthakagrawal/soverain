import { Concept, type ConceptData } from './contracts.ts';
import { core } from './authority.ts';
import { digest, encode, parse, words, type Value } from './renown.ts';
const BOUNDARY_FUNCTION_WORDS = new Set('a an the and or of to in on for from with without at by as is are be been being was were it its this that these those i me my we our you your they their them someone some all each every any no not do does can could may might must should would will have has had but if when where who what how than then so only also before after about under over into per use using used choose consider review confirm keep retain restore reduce reduces protect protected verify contact inspect plan start establish find need needs read see make take turn enable enabled change changes changing depends depend include includes apply applies applies requires required available previous next current known safe safer new essential important private public other another one two three few several same more most less such both even now promptly appropriate feasible unclear untested sure yes prefer say tested exists sent controls controlled authorized supporting support'.split(/\s+/));

export function semanticRecords(corpus: {evidence: any[]; actions: any[]; questions: any[]; prompt?: Value; jurisdictions?: Value}) {
  const fields = ['title','publisher','passage','summary','applicability','limitations','benefit','prerequisites','adverseEffects','steps','verification','recovery','alternatives','why','options'];
  return {...Object.fromEntries([...corpus.evidence,...corpus.actions,...corpus.questions].map(record => [record.id+'.rn', encode(Object.fromEntries(fields.filter(key=>key in record).map(key=>[key,record[key]])))])),
    ...(corpus.prompt ? {'model-prompt.rn':encode(corpus.prompt)} : {}),
    ...(corpus.jurisdictions ? {'jurisdictions.rn':encode(corpus.jurisdictions)} : {})};
}

export function checkVocabulary(input: unknown[]) {
  const concepts = input.map(c => Concept.parse(c));
  const byId = new Map(concepts.map(c => [c.id, c]));
  if (byId.size !== concepts.length) throw new Error('Repeated concept identifier.');
  const visited = new Set<string>(), visiting = new Set<string>();
  const visit = (id: string) => {
    const c = byId.get(id);
    if (!c) throw new Error('Undefined concept: ' + id);
    if (visiting.has(id)) throw new Error('Definition cycle: ' + id);
    if (visited.has(id)) return;
    if (c.primitive ? c.components.length !== 0 : c.components.length === 0) throw new Error('Concept must terminate in explicit primitives.');
    visiting.add(id);
    c.components.forEach(visit);
    visiting.delete(id); visited.add(id);
  };
  concepts.forEach(c => visit(c.id));
  const aliases = new Map<string, string>();
  for (const c of concepts) for (const alias of [c.id, ...c.aliases]) {
    const key = alias.toLocaleLowerCase('en');
    if (aliases.has(key) && aliases.get(key) !== c.id) throw new Error('Ambiguous concept alias: ' + alias);
    aliases.set(key, c.id);
  }
  return { concepts, byId, aliases, digest: digest(encode(concepts as Value)) };
}

export function definitionRag(id: string, vocabulary: ReturnType<typeof checkVocabulary>): string {
  const c = vocabulary.byId.get(id);
  if (!c) throw new Error('Undefined concept: ' + id);
  return c.id + (c.components.length ? '(' + c.components.map(component => definitionRag(component, vocabulary)).join(',') + ')' : '');
}

export function discover(records: Record<string, string>, concepts: ConceptData[], proposed: string[] = []) {
  const vocabulary = checkVocabulary(concepts);
  const occurrences: { record: string; concept: string; startByte: number; endByte: number; sequence: string }[] = [];
  const repeats = new Map<string, Set<string>>();
  for (const [path, source] of Object.entries(records)) {
    const p = parse(source, path);
    for (const row of p.graph.sequences.values()) {
      if (row.virtualKind || p.graph.ragIds.has(row.id as never) || row.sequence[2].length !== 1) continue;
      const rag = p.graph.sequences.get(row.sequence[2][0]!)!;
      if (rag.sequence[1] !== 'literal') continue;
      const value = row.sequence[1].slice(1, -1).toLocaleLowerCase('en');
      for (const [alias, concept] of vocabulary.aliases) {
        let at = value.indexOf(alias);
        while (at !== -1) {
          const before = value[at - 1] ?? ' ', after = value[at + alias.length] ?? ' ';
          if (!/[\p{L}\p{N}]/u.test(before + after)) occurrences.push({ record: path, concept, startByte: row.span!.startByte, endByte: row.span!.endByte, sequence: row.id });
          at = value.indexOf(alias, at + alias.length);
        }
      }
      const tokens = words(value).map(w => w.segment.toLocaleLowerCase('en'));
      for (let n = 2; n <= 4; n++) for (let i = 0; i + n <= tokens.length; i++) {
        const phrase = tokens.slice(i, i + n).join(' ');
        repeats.set(phrase, new Set([...(repeats.get(phrase) ?? []), path]));
      }
    }
  }
  const candidates = [...new Set([...proposed, ...[...repeats].filter(([phrase, paths]) => paths.size >= 2 && !BOUNDARY_FUNCTION_WORDS.has(phrase.split(' ')[0]!) && !BOUNDARY_FUNCTION_WORDS.has(phrase.split(' ').at(-1)!)).map(([p]) => p)])].sort();
  const unresolved = candidates.filter(candidate => !vocabulary.aliases.has(candidate.toLocaleLowerCase('en')));
  return { occurrences, candidates, unresolved, corpusDigest: digest(encode(records)), vocabularyDigest: vocabulary.digest };
}

export function admission(records: Record<string, string>, concepts: ConceptData[], review: {
  corpusDigest: string; vocabularyDigest: string; revision: number; evaluator: string; model: string;
  dispositions: Record<string, { kind: 'not-concept'; reason: string }>;
}, proposed: string[] = []) {
  const result = discover(records, concepts, proposed);
  if (review.corpusDigest !== result.corpusDigest || review.vocabularyDigest !== result.vocabularyDigest) throw new Error('Semantic review is stale.');
  const gaps = result.unresolved.filter(c => !review.dispositions[c]?.reason || review.dispositions[c]?.kind !== 'not-concept');
  if (gaps.length) throw new Error('Unresolved reusable concepts: ' + gaps.slice(0, 20).join(', '));
  if (!review.evaluator || !review.model || review.revision < 1) throw new Error('Incomplete admission identity.');
  return { ...result, ...review, status: 'admitted', discovery: 'english-content-field-ngrams-2-to-4-boundary-filter-plus-proposals/1' };
}
