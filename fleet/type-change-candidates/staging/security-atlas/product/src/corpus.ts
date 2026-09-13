import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { z } from 'zod';
import { Action, Evidence, Question, Concept } from './contracts.ts';
import { decode, digest } from './renown.ts';
import { checkVocabulary, admission, semanticRecords } from './concepts.ts';

export const corpusRoot = resolve(import.meta.dir, '../corpus');
export const authorityFiles = ['evidence','actions','questions','concepts','model-prompt','jurisdictions','definitions'] as const;
export function authorityDigest(sources: Record<string,string>) {
  return digest(authorityFiles.map(name=>name+'.rn:'+digest(sources[name]!)).join('\n'));
}
export async function loadCorpus(requireAdmission = true, root = corpusRoot) {
  const sources = Object.fromEntries(await Promise.all([...authorityFiles,'admission','occurrences'].map(async name=>[name,await readFile(resolve(root,name+'.rn'),'utf8')])));
  const load = async (name: string) => decode(sources[name]!);
  const evidence = z.array(Evidence).parse(await load('evidence'));
  const actions = z.array(Action).parse(await load('actions'));
  const questions = z.array(Question).parse(await load('questions'));
  const concepts = z.array(Concept).parse(await load('concepts'));
  const vocabulary = checkVocabulary(concepts);
  for (const row of [...actions, ...evidence]) for (const c of row.concepts) if (!vocabulary.byId.has(c)) throw new Error('Undefined concept reference.');
  for (const action of actions) for (const source of action.sourceIds) if (!evidence.some(e => e.id === source)) throw new Error('Unsupported citation.');
  const corpus = { evidence, actions, questions, concepts, prompt: await load('model-prompt'), jurisdictions: await load('jurisdictions') };
  if (requireAdmission) {
    const review = await load('admission') as any;
    if(review.authorityDigest !== authorityDigest(sources)) throw new Error('Corpus authority changed; a new review is required.');
    if(review.occurrenceFile !== 'occurrences.rn' || review.occurrenceDigest !== digest(sources.occurrences!)) throw new Error('Concept occurrence map is stale.');
    admission(semanticRecords(corpus),concepts,review);
  }
  return corpus;
}
export type Corpus = Awaited<ReturnType<typeof loadCorpus>>;
