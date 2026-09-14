import argparse,json,os,pathlib,shlex,subprocess,sys,time
from urllib.request import urlopen

def alive(url):
 try:
  with urlopen(url,timeout=30) as response:return json.load(response)
 except Exception:return None

def main():
 p=argparse.ArgumentParser();p.add_argument('action',choices=['start','status']);p.add_argument('--config',required=True);a=p.parse_args();config=json.load(open(a.config));root=pathlib.Path(config['canonical']);project=pathlib.Path(config['project']);state=root/'.soverain-dev/midian-lab';state.mkdir(parents=True,exist_ok=True);ssh=['ssh','-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o','UpdateHostKeys=no','-o','ConnectTimeout=10','-o','ServerAliveInterval=15','-o','ServerAliveCountMax=3',config.get('sshHost','soverain-hetzner')]
 if a.action=='start':
  proof=json.load(open(project/'evidence/native-preflight-candidate-fix.json'))
  if not proof.get('passed') or not (project/'inputs/experimental-runtime-authorization.json').exists():raise RuntimeError('Verified disposable runtime and author authorization are required')
  if not alive('http://127.0.0.1:47733/models'):
   log=open(state/'model-broker.log','ab');command=[sys.executable,str(root/'products/renown-writing-lab/tools/model-broker.py'),'--lms',config['lms'],'--native-config',str(project/'runtime/native-controller.json'),'--clients-config',str(project/'runtime/subscription-clients.json')]
   if config.get('glmConfig'):command+=['--glm-config',config['glmConfig']]
   child=subprocess.Popen(command,stdout=log,stderr=log,stdin=subprocess.DEVNULL,start_new_session=True);(state/'model-broker.pid').write_text(str(child.pid))
  remote_root=config['remote'];remote_project=config.get('remoteProject','/srv/midian/svrn-sarthak/.worktrees/midian/midian');remote_state=remote_root+'/.soverain-dev/midian-lab'
  program="""import json,os,pathlib,subprocess,urllib.request
root=CONFIG
try:
 with urllib.request.urlopen('http://127.0.0.1:47832/api/state',timeout=2) as r:
  result=json.load(r)
 if result.get('authority',{}).get('scope')!='Disposable prototype writing branch':raise RuntimeError('Unexpected service on prototype port')
 print(json.dumps({'reused':True}))
except urllib.error.URLError:
 directory=pathlib.Path(root['state']);directory.mkdir(parents=True,exist_ok=True);log=open(directory/'controller.log','ab');environment=os.environ.copy();environment.update({'SOVERAIN2_ROOT':root['canonical'],'DIALECTIC_CANDIDATE_ROOT':root['dialectical'],'MIDIAN_PROJECT':root['project'],'PORT':'47832','GIT_AUTHOR_NAME':'Midian controller','GIT_AUTHOR_EMAIL':'midian-controller@localhost','GIT_COMMITTER_NAME':'Midian controller','GIT_COMMITTER_EMAIL':'midian-controller@localhost'})
 child=subprocess.Popen(['/usr/local/bin/bun',root['canonical']+'/products/renown-writing-lab/app/server.ts'],env=environment,cwd=root['canonical'],stdin=subprocess.DEVNULL,stdout=log,stderr=log,start_new_session=True);(directory/'controller.pid').write_text(str(child.pid));print(json.dumps({'started':child.pid}))
""".replace('CONFIG',repr({'state':remote_state,'canonical':remote_root,'dialectical':config.get('remoteDialectical','/srv/soverain2/.worktrees/midian-dialectical'),'project':remote_project}))
  subprocess.run(ssh+['python3 -c '+shlex.quote(program)],check=True)
  if not alive('http://127.0.0.1:47832/api/state'):
   log=open(state/'tunnel.log','ab');child=subprocess.Popen(ssh[:-1]+['-o','ExitOnForwardFailure=yes','-N','-L','127.0.0.1:47832:127.0.0.1:47832','-R','127.0.0.1:47733:127.0.0.1:47733',ssh[-1]],stdout=log,stderr=log,stdin=subprocess.DEVNULL,start_new_session=True);(state/'tunnel.pid').write_text(str(child.pid))
  for _ in range(30):
   if alive('http://127.0.0.1:47832/api/state'):break
   time.sleep(.3)
 server=alive('http://127.0.0.1:47832/api/state');models=alive('http://127.0.0.1:47733/models');print(json.dumps({'url':'http://127.0.0.1:47832/','controllerAvailable':bool(server),'modelTransportAvailable':bool(models),'authority':server.get('authority') if server else None,'productionActivated':False}))
 raise SystemExit(0 if server and models else 1)

if __name__=='__main__':main()
