import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {stripDocument,markdownProfile} from '@soverain/renown-core';
import {atlasRoot,repositoryRoot} from '../atlas.ts';
import {loadTransferCases,publicQuestion} from './transfer-cases.ts';
import {invokeLuna} from './luna-runner.ts';
import {grade,finalObject} from './grader.ts';
import type {Question} from './build-bank.ts';

const cases=loadTransferCases();
const questions:Question[]=cases.map(c=>({id:c.id,prompt:c.scenario+'\n\n'+c.prompt,options:c.options,expected:c.expected,phase:'heldout',persona:'baseline',category:'transfer',derivation:c.derivation}));
const instructions=stripDocument(readFileSync(resolve(atlasRoot,'evaluation/baseline-instructions.rn'),'utf8'),{profile:markdownProfile});
if(!instructions.ok)throw new Error('invalid instructions');
const result=await invokeLuna(instructions.output+'\n\n'+JSON.stringify(questions.map(publicQuestion)),'transfer-baseline-1');
const answer=finalObject(result.stdout);
const score=grade(questions,answer.answers);
writeFileSync(resolve(repositoryRoot,'fleet/.local/insight-atlas/transfer-baseline-result.json'),JSON.stringify({score,findings:answer.findings,exitCode:result.exitCode},null,2));
process.stdout.write(JSON.stringify({correct:score.correct,total:score.total,score:score.score,findings:answer.findings})+'\n');
