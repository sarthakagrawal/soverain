import datetime,json,os,pathlib,select,subprocess,tempfile,time

class Rpc:
 def __init__(self,command,cwd,env):
  self.p=subprocess.Popen(command,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,text=True,bufsize=1,cwd=cwd,env=env);self.n=0
  self.call('initialize',{'clientInfo':{'name':'midian_model_connections','version':'1.0.0'}});self.send({'method':'initialized','params':{}})
 def send(self,value):self.p.stdin.write(json.dumps(value)+'\n');self.p.stdin.flush()
 def call(self,method,params):
  self.n+=1;id=self.n;self.send({'id':id,'method':method,'params':params});deadline=time.monotonic()+20
  while time.monotonic()<deadline:
   if not select.select([self.p.stdout],[],[],max(0,deadline-time.monotonic()))[0]:break
   line=self.p.stdout.readline()
   if not line:raise RuntimeError('Managed client disconnected')
   message=json.loads(line)
   if message.get('id')==id:
    if 'error' in message:raise RuntimeError('Managed client rejected '+method)
    return message.get('result',{})
  raise TimeoutError('Managed client status timed out')
 def close(self):self.p.terminate();self.p.wait(timeout=10)

class Clients:
 def __init__(self,config):
  self.config=config;self.cache=None;self.checked=0;self.root=pathlib.Path(config['runtimeDirectory']);self.root.mkdir(parents=True,exist_ok=True);self.env=os.environ.copy()
  if config.get('nodeDirectory'):self.env['PATH']=config['nodeDirectory']+os.pathsep+self.env.get('PATH','')
 def status(self):
  if self.cache is not None and time.monotonic()-self.checked<60:return self.cache
  models=[]
  for name in ['codex','claude','gemini']:
   path=self.config.get(name);entry={'id':name,'label':name.title()+' · connection unavailable','provider':name,'available':False,'clientInstalled':bool(path and pathlib.Path(path).exists()),'authentication':'unknown','usageAvailability':'unknown','credentialType':'supported managed client; not an API credential','declaredCapabilities':{'tools':False},'verifiedCapabilities':{'text':None,'structuredOutput':None,'tools':None},'strength':{'declared':None,'measured':None}}
   if entry['clientInstalled']:
    try:
     if name=='claude':
      r=subprocess.run([path,'auth','status','--json'],capture_output=True,text=True,timeout=15,env=self.env);auth=json.loads(r.stdout);entry['authentication']=auth.get('authMethod','unknown');entry['available']=auth.get('loggedIn') is True;entry['label']='Claude Code'+('' if entry['available'] else ' · sign in required')
     elif name=='codex':
      rpc=Rpc([path,'app-server','--stdio'],str(self.root),self.env)
      try:
       account=rpc.call('account/read',{'refreshToken':False});kind=(account.get('account') or {}).get('type');entry['authentication']=kind or 'not signed in';entry['discoveredModels']=rpc.call('model/list',{'limit':20}).get('data',[])
       if kind=='chatgpt':entry['usageAvailability']=rpc.call('account/rateLimits/read',{})
       entry['label']='Codex · managed account connected' if kind else 'Codex · sign in required';entry['reason']='Status and model discovery connected. Inference remains disabled until the installed client has a verified text-only execution scope.'
      finally:rpc.close()
     else:
      entry['label']='Gemini CLI · availability checked on request';entry['available']=True;entry['authentication']='managed client; availability checked by headless request';entry['reason']='Requests use a tools-disabled client and preserve unknown quota until returned.'
    except Exception as error:entry['reason']=type(error).__name__+' while inspecting supported client status'
   models.append(entry)
  self.cache=models;self.checked=time.monotonic();return models
 def generate(self,name,prompt):
  entry=next(x for x in self.status() if x['id']==name)
  if not entry['available']:raise ValueError(entry.get('reason',entry['label']))
  with tempfile.TemporaryDirectory(prefix='transport-',dir=self.root) as directory:
   if name=='claude':
    command=[self.config[name],'--safe-mode','--tools','','--disallowedTools','mcp__*','--disable-slash-commands','--no-session-persistence','--max-turns','1','--output-format','json','-p'];r=subprocess.run(command,input=prompt,capture_output=True,text=True,timeout=600,cwd=directory,env=self.env);answer=json.loads(r.stdout)
    if r.returncode or answer.get('is_error'):raise RuntimeError('Claude Code unavailable; authentication or usage may require attention')
    models=list(answer.get('modelUsage',{}));text=answer.get('result');configuration={'supplied':{'safeMode':True,'tools':[],'mcpTools':'denied','maxTurns':1},'returnedUsage':answer.get('modelUsage'),'usageAvailability':answer.get('rate_limit_info','unknown')}
   elif name=='gemini':
    root=pathlib.Path(directory);(root/'.gemini').mkdir();settings={'tools':{'core':[]},'admin':{'mcp':{'enabled':False}},'hooksConfig':{'enabled':False},'context':{'fileName':'MIDIAN-'+root.name+'.rn','includeDirectoryTree':False,'discoveryMaxDirs':0},'general':{'disableAutoUpdate':True}};(root/'.gemini/settings.json').write_text(json.dumps(settings));policy=root/'deny-tools.toml';policy.write_text('[[rule]]\ntoolName = "*"\ndecision = "deny"\npriority = 999\n');command=[self.config[name],'--extensions','none','--admin-policy',str(policy),'--output-format','json','-p','{<Respond to the supplied writing packet without tools.>}'];r=subprocess.run(command,input=prompt,capture_output=True,text=True,timeout=600,cwd=directory,env=self.env)
    if r.returncode:
     diagnostic=r.stderr.lower();reason='sign-in required' if any(x in diagnostic for x in ['authenticat','log in','login','credential','api key']) else 'quota unavailable' if any(x in diagnostic for x in ['quota','429','rate limit']) else 'headless client failed';raise RuntimeError('Gemini CLI: '+reason)
    answer=json.loads(r.stdout);stats=answer.get('stats',{});models=list(stats.get('models',{}));text=answer.get('response');calls=stats.get('tools',{}).get('totalCalls',0)
    if calls:raise RuntimeError('Text-only transport refused a tool call')
    configuration={'supplied':settings,'extensions':'none','toolPolicy':'deny every tool','returnedUsage':stats,'usageAvailability':'request succeeded'}
   else:raise ValueError('Codex inference scope is not verified')
   if not models or not isinstance(text,str):raise RuntimeError('Client did not report exact model attribution and text')
   return {'text':text,'model':models[0] if len(models)==1 else 'multiple: '+', '.join(models),'provider':entry['provider'],'timestamp':datetime.datetime.now(datetime.timezone.utc).isoformat(),'configuration':configuration|{'actualModelIdentifiers':models},'transport':'Supported subscription client with tools disabled; no credential exported'}
