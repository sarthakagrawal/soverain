import {readFileSync,writeFileSync,readdirSync,copyFileSync,constants,existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {atlasRoot,repositoryRoot,digest} from '../atlas.ts';
import {assessVersion} from './scoreboard.ts';
import {parseDocument,markdownProfile,type DocumentId} from '@soverain/renown-core';
import {verifyRenownBank} from './verify-bank.ts';

const version=process.argv[2];
if(!version)throw new Error('accepted version required');
const assessment=assessVersion(version);
if(!assessment.accepted)throw new Error('publication requires all acceptance criteria');
const bankVerification=verifyRenownBank();
if(bankVerification.jsonDigest!==assessment.bankDigest)throw new Error('publication bank differs from accepted bank');
const state=resolve(repositoryRoot,'fleet/.local/insight-atlas');
const escape=(value:string)=>value.replaceAll('\\','\\\\').replaceAll('{<','\\{<').replaceAll('>}','\\>}').replaceAll('^','\\^');
const field=(name:string,value:unknown)=>`{<${escape(String(value))} ^${name}>}`;
const record=(tag:string,values:Record<string,unknown>)=>`{< ^${tag} ${Object.entries(values).map(([name,value])=>field(name,value)).join(' ')} >}`;
const records=readdirSync(state).filter(name=>/^v\d+-(main|heldout|navigation)-.+\.result\.json$/.test(name)).sort().map(name=>{
  const bytes=readFileSync(resolve(state,name));return {path:'fleet/.local/insight-atlas/'+name,digest:digest(bytes),result:JSON.parse(bytes.toString())};
});
const requests=readdirSync(state).filter(name=>/^v\d+-(main|heldout|navigation)-.+\.request\.json$/.test(name)).sort().map(name=>{
  const bytes=readFileSync(resolve(state,name)),request=JSON.parse(bytes.toString()),label=name.replace(/\.request\.json$/,''),trial=label.replace(/-turn-\d+$/,'');
  return {path:'fleet/.local/insight-atlas/'+name,digest:digest(bytes),'prompt-digest':request.promptDigest,'response-schema-digest':request.responseSchema?.digest??'',model:request.model,'reasoning-effort':request.reasoningEffort,'output-recorded':existsSync(resolve(state,label+'.jsonl')),'close-receipt-recorded':existsSync(resolve(state,label+'.status.json')),'trial-result-recorded':existsSync(resolve(state,trial+'.result.json'))};
});
const report=[
  '#!renown/1.1','# Rendered research comprehension results',
  record('final-result',{version,accepted:assessment.accepted,correct:assessment.correct,total:assessment.total,score:assessment.score,'document-digest':assessment.documentDigest,'renderer-digest':assessment.rendererDigest,'bank-digest':assessment.bankDigest,'renown-bank-digest':bankVerification.digest,'model':'gpt-5.6-luna','reasoning-effort':'max'}),
  '{<All eight main perspectives and all eight held-out perspectives independently meet the exact integer 99 percent threshold. All eight separate viewport-navigation tasks also complete. The table records the actual denominators; navigation anchors do not enlarge the comprehension denominator. ^result ^acceptance>}',
  '{<These results measure this frozen document, website, bank, model and broker protocol. Main packets include rendered text or accessible presentation of fully expanded study views and three screenshots. Navigation uses actual viewport screenshots and reader-chosen actions. The result does not establish human comprehension, learning gains, universal accessibility, historical research priority, correctness of the source claims or native Harkness isolation. ^measurement-limit ^limitation>}',
  '{<Main and held-out submissions use a required response form generated solely from the public question identifiers. Answer strings remain unrestricted and receive the unchanged exact grading. The form supplies no correct answers and does not repair a submitted answer. This controls whole-response omissions; it cannot correct missing members inside a set answer. The reported performance belongs to the complete revised renderer and response protocol, not to an isolated visual-design treatment. ^response-form ^causal-limit ^constraint>}',
  '{<The research document contains 148 Astra-max domain-reviewed cards, 182 source identity records, a 1,954-declaration and schema-node type inventory, and a complete crosswalk from the earlier 137-claim catalog. Inventory is distinguished from close reading. Each claim exposes its usefulness, applicability, non-applicability, implementation status, evidence, novelty basis, uncertainty and falsifier. ^coverage ^limitation>}',
  ...assessment.cells.map(c=>record('reading-result',{persona:c.persona,phase:c.phase,eligible:c.eligible,correct:c.correct,total:c.total,passes:c.passes,categories:JSON.stringify(c.categories)})),
  ...assessment.navigation.map(n=>record('navigation-result',{persona:n.persona,eligible:n.eligible,completed:n.passes,correct:n.correct,total:n.total,turns:n.turns,actions:n.actions})),
  '{<Every scored response is bound to browser-fetched asset hashes. The Harkness-backed observation broker admits frozen screenshots and rendered presentations while the Luna runtime disables executable source-access capabilities. macOS Harkness enforcement remains advisory, so the guarantee is conditional on the trusted broker and disabled reader capabilities; no operating-system isolation claim is made. ^isolation-boundary ^limitation>}',
  '{<The question bank was frozen before the first scored dispatch. Main results can inform repairs; held-out dispatch is gated on passing main and navigation trials and is recorded in an exclusive exposure ledger. Earlier invalid and failed attempts are preserved below. A future repair informed by these held-out results requires a new unexposed bank. ^experimental-control ^constraint>}',
  '{<Automatic approval review rejected an optional no-observation baseline because it would send repository-derived scenarios to Luna without rendered website observations. The baseline was not run or retried. No empirical learning-gain or baseline-adjusted claim is made. ^blocked-action ^measurement-limit>}',
  ...records.map(r=>record('trial-record',{path:r.path,digest:r.digest,version:r.result.version,phase:r.result.phase,persona:r.result.persona,eligible:r.result.eligible,correct:r.result.score?.correct,total:r.result.score?.total,completed:r.result.completed??'',violation:r.result.violation??''})),
  '{<The following request inventory includes dispatched attempts even if they have no completed trial result. Close receipts were added for v3; their absence in v1 or v2 is not silently interpreted as an exit code of zero. ^attempt-accounting ^constraint>}',
  ...requests.map(r=>record('dispatched-request',r)),
  '{<Reproduce artifact validation with the renderer tests and verify-atlas.ts. Reconstruct a specific trial from its versioned evaluator inputs, exact private request bytes, observation receipts, CLI event stream and deterministic grader. The published Renown question bank provides public answer derivations after acceptance; the private canary and executable runtime state remain excluded. ^reproduction>}',
].join('\n\n')+'\n';
const parsed=parseDocument(report,{documentId:'evaluation/results.rn' as DocumentId,profile:markdownProfile});
if(!parsed.ok)throw new Error(JSON.stringify(parsed.diagnostics));
writeFileSync(resolve(atlasRoot,'evaluation/results.rn'),report,{flag:'wx'});
copyFileSync(resolve(state,'private-bank.rn'),resolve(atlasRoot,'evaluation/question-bank.rn'),constants.COPYFILE_EXCL);
writeFileSync(resolve(state,'accepted-scoreboard.json'),JSON.stringify(assessment,null,2),{flag:'wx'});
process.stdout.write(JSON.stringify({version,correct:assessment.correct,total:assessment.total,report:'research/insight-atlas/evaluation/results.rn'})+'\n');
