import {authorExamples,learning} from './core.mjs';

export function interval(values){
 if(!values.length)return {n:0,mean:null,lower:0,upper:1};
 const n=values.length,mean=values.reduce((a,b)=>a+b,0)/n,z=1.96,den=1+z*z/n,center=(mean+z*z/(2*n))/den,margin=z*Math.sqrt(mean*(1-mean)/n+z*z/(4*n*n))/den;
 return {n,mean,lower:Math.max(0,center-margin),upper:Math.min(1,center+margin),method:'Wilson approximation for bounded explicit usefulness; provisional'};
}
export function experiment(state,incumbent='prompt-1',candidate='prompt-2'){
 const observations=learning(state,incumbent),baseline=interval((observations.groups[incumbent]||[]).map(x=>x.usefulness)),challenger=interval((observations.groups[candidate]||[]).map(x=>x.usefulness));
 const ready=baseline.n>=5,improved=ready&&challenger.n>=5&&challenger.lower>baseline.upper;
 return {schema:'midian-prompt-experiment/1',incumbent,candidate,baseline,challenger,ready,improved,status:!ready?'insufficient-feedback':improved?'fresh-review-required':'inconclusive-incumbent-retained',feedbackIds:Object.values(observations.groups).flat().map(x=>x.eventId),examples:authorExamples(state).slice(-3),agreement:'separate',factualTruth:'separate',calibration:'uncalibrated',weightTraining:false};
}
export function eligiblePromotion(record,attestation,candidateDigest,evidenceDigest){
 return record.improved===true&&attestation?.kind==='attestation'&&attestation.verdict==='accept'&&attestation.reviewer!==attestation.author&&attestation.candidateDigest===candidateDigest&&attestation.evidenceDigest===evidenceDigest;
}
export function resolvePrompt(policy,requested,record){
 const incumbent=policy?.incumbent||'prompt-1';
 if(requested==='incumbent'||!requested)return incumbent;
 if(requested==='candidate')return record.ready?(incumbent==='prompt-1'?'prompt-2':'prompt-1'):incumbent;
 return ['prompt-1','prompt-2'].includes(requested)?requested:incumbent;
}
