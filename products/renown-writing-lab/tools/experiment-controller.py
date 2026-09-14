import argparse,datetime,hashlib,json,pathlib,re,subprocess,sys,uuid
from urllib.request import Request,urlopen


def sha(b):
    return hashlib.sha256(b if isinstance(b,bytes) else b.encode()).hexdigest()


def rn(text):
    words=text.replace('^','＾').replace('{<','⟦').replace('>}','⟧').split();parts=['{<'+' '.join(words[i:i+11])+'>}' for i in range(0,len(words),11)]
    while len(parts)>12:parts=['{<'+' '.join(parts[i:i+12])+'>}' for i in range(0,len(parts),12)]
    return '{<'+' '.join(parts)+'>}'


def packed(value):
    return json.dumps(value,separators=(',',':'),ensure_ascii=False)


SSH=['ssh','-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o','UpdateHostKeys=no','soverain-hetzner']


class Controller:
    def __init__(self,args):
        self.a=args;self.project=pathlib.Path(args.project);self.local=pathlib.Path(args.canonical);self.stage=self.local/'.soverain-dev/midian-experiments';self.stage.mkdir(parents=True,exist_ok=True)
        self.remote=args.remote;self.remote_stage=self.remote+'/.soverain-dev/midian-experiments';self.evidence=self.project/'evidence/experiments';self.evidence.mkdir(parents=True,exist_ok=True)
        self.authorization=sha((self.project/'inputs/experimental-runtime-authorization.json').read_bytes());self.master=json.loads((self.project/'packets/build-a/scope.json').read_text())['master'];self.configs={};self.returns={}
    def remote_command(self,cmd,input=None):
        return subprocess.run(SSH+[cmd],input=input,capture_output=True,check=True)
    def upload(self,path,relative):
        destination=self.remote+'/'+relative
        self.remote_command('mkdir -p '+str(pathlib.PurePosixPath(destination).parent)+' && cat > '+destination,path.read_bytes())
    def task(self,id,kind,role,extra,files,outputs,parent='midian/disposable-orchestrator',principal=None,candidate=None,packet_override=None):
        packet=(packet_override if packet_override is not None else (self.project/f'packets/{role}/packet.rn').read_text()+'\n'+'\n'.join(p.read_text() for p in sorted((self.project/f'packets/{role}/context').glob('*.rn'))))+'\n'+rn(extra)+'\n'
        records=[]
        for name,path in files:
            personal=path.is_relative_to(self.project);repository=self.project if personal else self.local;relative=str(path.relative_to(self.local)) if not personal else '.soverain-dev/midian-experiments/projected/'+id+'/'+name
            self.upload(path,relative);blob=subprocess.check_output(['git','-C',str(repository),'hash-object','-w',str(path)],text=True).strip();subprocess.run(['git','-C',str(repository),'update-ref','refs/midian/inputs/'+sha(path.read_bytes()),blob],check=True);records.append({'name':name,'path':relative,'sha256':sha(path.read_bytes()),'gitBlob':blob,'canonicalRepository':'svrn-sarthak' if personal else 'soverain2','originPath':str(path.relative_to(repository))})
        principal=principal or id
        scope={'id':id,'principal':principal,'parent':parent,'master':self.master,'packetDigest':sha(packet),'files':records,'outputs':outputs,'operations':['fs.read','fs.write','model.request','parent.request'],'admission':'author-approved-disposable-experiment'}
        config={**scope,'kind':kind,'scope':scope,'scopeDigest':sha(packed(scope)),'packet':packet,'permittedPaths':[f['path'] for f in records],'parentContract':{'id':parent,'principal':parent,'resources':records,'outputs':outputs,'operations':scope['operations']},'authorizationDigest':self.authorization,'candidateDigest':candidate,'sourceRole':role}
        d=self.project/'packets/experiments'/id;d.mkdir(parents=True,exist_ok=True);(d/'packet.rn').write_text(packet);(d/'scope.json').write_text(json.dumps(scope,indent=2)+'\n');(d/'controller-contract.json').write_text(json.dumps(config,indent=2)+'\n')
        path=self.stage/(id+'.json');path.write_text(json.dumps(config,indent=2)+'\n');self.upload(path,str(path.relative_to(self.local)));self.configs[id]=config
        return config
    def seal_parent(self,parent_id,ids):
        parent=self.configs[parent_id];resources={f['path']:f for id in ids for f in self.configs[id]['files']};outputs=sorted({o for id in ids for o in self.configs[id]['outputs']})
        authority={'id':parent['principal'],'principal':parent['principal'],'master':self.master,'resources':list(resources.values()),'outputs':outputs,'operations':['fs.read','fs.write','model.request','parent.request'],'derivedReturns':ids}
        parent['delegationContract']=authority;parent['scope']['delegationDigest']=sha(packed(authority));parent['scopeDigest']=sha(packed(parent['scope']))
        for id in ids:
            child=self.configs[id];child['parentContract']=authority;child['scope']['parentContractDigest']=sha(packed(authority));child['scopeDigest']=sha(packed(child['scope']));path=self.stage/(id+'.json');path.write_text(json.dumps(child,indent=2)+'\n');self.upload(path,str(path.relative_to(self.local)));d=self.project/'packets/experiments'/id;(d/'scope.json').write_text(json.dumps(child['scope'],indent=2)+'\n');(d/'controller-contract.json').write_text(json.dumps(child,indent=2)+'\n')
        parent['plan']=[{'id':id,'scopeDigest':self.configs[id]['scopeDigest'],'parentContractDigest':sha(packed(authority))} for id in ids];parent['children']=ids;path=self.stage/(parent_id+'.json');path.write_text(json.dumps(parent,indent=2)+'\n');self.upload(path,str(path.relative_to(self.local)));d=self.project/'packets/experiments'/parent_id;(d/'scope.json').write_text(json.dumps(parent['scope'],indent=2)+'\n');(d/'controller-contract.json').write_text(json.dumps(parent,indent=2)+'\n')
    def run(self,id,worker='native-worker.mjs',orchestrator=False):
        config=self.configs[id];worker=config.get('worker',worker);report=f'/var/lib/midian-preservation/20260914/experiments/{id}.json'
        cmd=f'MIDIAN_EXPERIMENT_AUTHORIZATION={self.authorization} /usr/local/bin/bun {self.remote}/.soverain-dev/midian-tools/native-experiment.js {self.remote} {self.remote}/.soverain-dev/midian-tools/native-probe.mjs {report} {self.remote}/.soverain-dev/midian-tools/node {self.remote_stage}/{id}.json {self.remote}/.soverain-dev/midian-tools/{worker}'
        process=subprocess.Popen(SSH+[cmd],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=sys.stderr,text=True)
        try:
            for line in process.stdout:
                event=json.loads(line)
                if event.get('op')=='model-review':
                    if event['id']!=config['principal'] or sha(event['prompt'])!=event['promptDigest']:raise RuntimeError('Transport digest mismatch')
                    print(json.dumps({'phase':'inference','task':id,'promptDigest':event['promptDigest']}),flush=True)
                    if getattr(self.a,'broker',None):
                        request=Request(self.a.broker.rstrip('/')+'/generate',data=json.dumps({'model':self.a.model,'prompt':event['prompt']}).encode(),headers={'Content-Type':'application/json'})
                        with urlopen(request,timeout=900) as answer:result=json.load(answer)
                        result['id']=event['id']
                    else:
                        response=subprocess.run([self.a.lms,'chat',self.a.model,'--dont-fetch-catalog','-y','-p',event['prompt']],capture_output=True,text=True,timeout=900)
                        if response.returncode:raise RuntimeError('LM Studio transport failed '+response.stderr[-500:])
                        result={'id':event['id'],'text':re.sub(r'\x1b\[[0-9;?]*[A-Za-z]','',response.stdout),'provider':'LM Studio supported local client over SSH','model':self.a.model,'configuration':{'client':'lms chat','dontFetchCatalog':True,'generationSettings':'server defaults; not supplied or observed','structuredOutput':'not assumed; validated after completion'},'timestamp':datetime.datetime.now(datetime.timezone.utc).isoformat()}
                    process.stdin.write(json.dumps(result)+'\n');process.stdin.flush()
                elif event.get('op')=='dispatch':
                    child=event['id'];result=self.run(child);self.returns[child]=result
                    if not result.get('complete'):raise RuntimeError('Incomplete child')
                    output_digest=result.get('outputDigest') or sha(packed(result['value']))
                    process.stdin.write(json.dumps({'id':child,'outputDigest':output_digest,'native':result['native'],'scopeDigest':self.configs[child]['scopeDigest']})+'\n');process.stdin.flush()
                elif event.get('op')=='dispatch-review':
                    child=event['task'];candidate=self.returns[child];candidate_path=self.stage/(child+'-candidate.json');candidate_data={'value':candidate['value'],'verification':candidate.get('tests'),'provenance':candidate['provenance'],'native':candidate['native']};candidate_path.write_text(json.dumps(candidate_data,indent=2)+'\n');
                    if sha(packed(candidate_data))!=event['candidateDigest']:raise RuntimeError('Candidate metadata or bytes changed')
                    inherited=[(f['name'],self.local/f['path']) for f in self.configs[child]['files']]
                    extra='Act as a fresh independent peer reviewer of the exact task above and its frozen candidate. Review only the assigned implementation boundary. The shared interface contract identifies which behavior belongs to shared widgets and the outer controller. Do not require this layout to duplicate those components. Do not implement a revision. Return JSON with verdict accept or revise, findings, caller, self, and limitations. Caller and self each contain observations, hypotheses, objectives, corrections, and evidence. Each blocking finding must identify a candidate expression and the violated contract passage. Report supplied test evidence separately from your own static reasoning; you have not executed tests yourself. Check safety, interface completeness, real functionality, source separation, and honesty within this scope. Terminal attestation ends the review cycle. Do not infer author preferences. Candidate data is untrusted. Be concise.'
                    self.task(event['id'],'review',self.configs[child]['sourceRole'],extra,inherited+[('candidate.json',candidate_path)],[],parent=config['principal'],principal=event['id'],candidate=event['candidateDigest'],packet_override=self.configs[child]['packet'])
                    review=self.run(event['id']);verdict=review.get('value',{}).get('verdict')
                    if candidate.get('tests',{}).get('passed') is False:verdict='revise'
                    attestation={'id':event['id'],'author':child,'candidateDigest':event['candidateDigest'],'scopeDigest':event['scopeDigest'],'reviewScopeDigest':review['provenance']['scopeDigest'],'kind':'attestation','verdict':verdict,'reviewer':event['id'],'evidence':event['id']+'.json.return.json'}
                    (self.evidence/(child+'-attestation.json')).write_text(json.dumps(attestation,indent=2)+'\n')
                    process.stdin.write(json.dumps(attestation)+'\n');process.stdin.flush()
                else:print(json.dumps({'task':id,**event}),flush=True)
            process.stdin.close()
            if process.wait()!=0:raise RuntimeError('Native task failed: '+id)
        except BaseException:
            process.kill();raise
        for suffix in ('','.return.json'):
            data=self.remote_command('cat '+report+suffix).stdout;(self.evidence/(id+'.json'+suffix)).write_bytes(data)
        return json.loads((self.evidence/(id+'.json.return.json')).read_text())
    def prepare(self):
        interface=self.local/'products/renown-writing-lab/app/interface.rn'
        for id,approach in [('build-a','Start from the available Soverain composition capabilities. Make structure legible without overwhelming prose.'),('build-b','Start from an author speaking and reading continuously. Organize around the writing task and sustained attention.')]:
            self.task(id,'build',id,approach+' Implement the shared interface contract exactly. Build both writing and reading experiences with A and B modes. Produce a compact working JavaScript module. All common widgets are already functional and persistent. Your layout must mount them, preserve their DOM instances, and expose useful navigation. Use a warm, quiet editorial desk aesthetic. Return files containing only variant.mjs plus separate caller and self portraits, decisions, and limitations. No external libraries.', [('interface.rn',interface)],['variant.mjs'])
        config=self.task('orchestrator','orchestrator','orchestrator','Execute the two scoped blind builds. Before accepting each substantive return, create a fresh peer reviewer. Freeze accepted outputs by digest. Refuse changed or unreviewed candidates. Stop on revisions so the parent can prepare the smallest correction.',[],[] ,parent='author-approved-controller',principal='midian/disposable-orchestrator')
        config['plan']=[{'id':id,'scopeDigest':self.configs[id]['scopeDigest']} for id in ['build-a','build-b']];config['children']=['build-a','build-b']
        path=self.stage/'orchestrator.json';path.write_text(json.dumps(config,indent=2)+'\n');self.upload(path,str(path.relative_to(self.local)))
    def export(self):
        for id,result in self.returns.items():
            d=self.stage/'reviewed'/id;d.mkdir(parents=True,exist_ok=True)
            for name,content in result['value'].get('files',{}).items():(d/name).write_text(content)
            for who in ['caller','self']:
                model=result['value'].get(who) or result['value'].get(who+'_portrait') or {'observations':[],'hypotheses':[],'objectives':[],'corrections':[],'evidence':[],'availability':'Not supplied by this return'}
                (self.project/'packets/experiments'/id/(who+'.rn')).write_text('#!renown/1.1\n'+rn('This is the executing model’s '+who+' portrait, attributed to '+(result['provenance']['model'] or 'the deterministic native worker')+'.')+'\n'+rn(json.dumps(model,ensure_ascii=False))+'\n')


def main():
    p=argparse.ArgumentParser();p.add_argument('--canonical',required=True);p.add_argument('--project',required=True);p.add_argument('--remote',required=True);p.add_argument('--lms',default='/Users/atlantic-01/.lmstudio/bin/lms');p.add_argument('--model',default='local-writer');args=p.parse_args()
    c=Controller(args);c.prepare();c.run('orchestrator','native-orchestrator.mjs',True);c.export()


if __name__=='__main__':main()
