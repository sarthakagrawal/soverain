import {test,expect} from 'bun:test';
import {mkdirSync,writeFileSync,symlinkSync,rmSync} from 'node:fs';
import {resolve} from 'node:path';
import {observationScope} from './observation-scope.ts';
import {repositoryRoot} from '../atlas.ts';

const root=resolve(repositoryRoot,'fleet/.local/insight-atlas/observations/scope-tests');
mkdirSync(root,{recursive:true});
const observation='Visible observation bytes.';

test('scoped-observation-admission-and-negative-decisions',()=>{
  writeFileSync(resolve(root,'page.txt'),observation);
  const grant=observationScope(root,'scope-tests',['page.txt']);
  expect(grant.read('page.txt').toString()).toBe(observation);
  expect(grant.probes.every(p=>!p.decision.allowed)).toBe(true);
  for(const forbidden of ['../private-canary.rn','answer-key.json','insights.rn','renderer/index.html'])expect(()=>grant.read(forbidden)).toThrow();
  expect(grant.boundary.nativeContainment).toBe(false);
  expect(grant.boundary.harknessEnforcement).toBe('advisory');
});

test('frozen-observation-byte-replacement-is-rejected',()=>{
  writeFileSync(resolve(root,'page.txt'),observation);
  const grant=observationScope(root,'scope-tests',['page.txt']);
  writeFileSync(resolve(root,'page.txt'),'Changed observation.');
  expect(()=>grant.read('page.txt')).toThrow('observation bytes changed');
});

test('source-extension-and-symlink-are-rejected-before-grounding',()=>{
  writeFileSync(resolve(root,'source.rn'),'#!renown/1.1\n');
  expect(()=>observationScope(root,'scope-tests',['source.rn'])).toThrow('only rendered observations');
  const link=resolve(root,'alias.txt');
  rmSync(link,{force:true});
  symlinkSync(resolve(root,'source.rn'),link);
  expect(()=>observationScope(root,'scope-tests',['alias.txt'])).toThrow('symlink or path escape');
  rmSync(link,{force:true});
});
