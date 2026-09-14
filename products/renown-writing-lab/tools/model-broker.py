import argparse,datetime,json,re,subprocess,threading,shutil,os,pathlib,sys,importlib.util
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from urllib.request import Request,urlopen


class Broker:
    def __init__(self,lms,glm,clients=None):self.lms=lms;self.glm=glm;self.clients=clients;self.lock=threading.Lock()
    def models(self):
        models=[]
        try:
            result=subprocess.run([self.lms,'ps','--json'],capture_output=True,text=True,timeout=10,check=True)
            for m in json.loads(result.stdout):models.append({'id':m['identifier'],'label':m.get('displayName',m['identifier']),'provider':'LM Studio','available':True,'actualIdentifier':m['identifier'],'declaredCapabilities':{'vision':m.get('vision'),'tools':m.get('trainedForToolUse'),'contextLength':m.get('contextLength')},'verifiedCapabilities':{'text':True,'structuredOutput':None,'tools':None},'strength':{'declared':None,'measured':None},'configuration':{'architecture':m.get('architecture'),'quantization':m.get('quantization'),'weightDigest':None}})
        except Exception:pass
        if self.clients:models.extend(self.clients.status())
        else:
            for name,cmd in [('Codex managed authentication','codex'),('Claude Code programmatic client','claude'),('Gemini CLI','gemini')]:models.append({'id':cmd,'label':name+' · connection setup pending','available':False,'clientInstalled':shutil.which(cmd) is not None,'authentication':'managed client; not inspected','usageAvailability':'unknown','credentialType':'subscription client, not API credential','reason':'Configure the supported client adapter.'})
        models.append({'id':'glm','label':'Remote GLM'+('' if self.glm else ' · endpoint not configured'),'available':bool(self.glm),'provider':'OpenAI-compatible endpoint','verifiedCapabilities':{'text':None,'structuredOutput':None,'tools':None},'strength':{'declared':None,'measured':None}})
        return {'models':models,'transport':'SSH reverse tunnel to trusted Mac controller','authentication':'LM Studio supported client session; no API credential exported'}
    def generate(self,p):
        if not isinstance(p.get('prompt'),str) or len(p['prompt'])>160000:raise ValueError('Bounded prompt required')
        if p.get('model') in ['codex','claude','gemini']:
            if not self.clients:raise ValueError('Supported subscription clients are not configured')
            return self.clients.generate(p['model'],p['prompt'])
        if p['model']=='glm':
            if not self.glm:raise ValueError('GLM endpoint is not configured')
            config=json.load(open(self.glm));body={'model':config['model'],'messages':[{'role':'user','content':p['prompt']}]};headers={'Content-Type':'application/json'}
            if config.get('keyEnv'):headers['Authorization']='Bearer '+os.environ[config['keyEnv']]
            with urlopen(Request(config['baseUrl'].rstrip('/')+'/chat/completions',data=json.dumps(body).encode(),headers=headers),timeout=600) as r:answer=json.load(r)
            return {'text':answer['choices'][0]['message']['content'],'model':answer['model'],'provider':config.get('provider','GLM endpoint'),'timestamp':datetime.datetime.now(datetime.timezone.utc).isoformat(),'configuration':{'supplied':body|{'messages':'recorded in prompt packet'},'returnedUsage':answer.get('usage'),'strength':'unknown'},'transport':'Configured compatible API; tool and structured output support not assumed'}
        observed=next((m for m in self.models()['models'] if m['id']==p['model'] and m['provider']=='LM Studio'),None)
        if not observed:raise ValueError('Choose a currently loaded LM Studio model')
        with self.lock:result=subprocess.run([self.lms,'chat',p['model'],'--dont-fetch-catalog','-y','-p',p['prompt']],capture_output=True,text=True,timeout=600)
        if result.returncode:raise ValueError('Supported LM Studio client failed')
        text=re.sub(r'\x1b\[[0-9;?]*[A-Za-z]','',result.stdout).split('</think>')[-1].strip()
        if not text:raise ValueError('No model text returned')
        return {'text':text,'model':observed['actualIdentifier'],'provider':'LM Studio','timestamp':datetime.datetime.now(datetime.timezone.utc).isoformat(),'configuration':{'supplied':{'client':'lms chat','dontFetchCatalog':True},'generationSettings':'LM Studio defaults; not supplied or observed','loadedModel':observed['configuration']},'transport':'Supported LM Studio CLI through SSH controller tunnel'}


def main():
    p=argparse.ArgumentParser();p.add_argument('--port',type=int,default=47733);p.add_argument('--lms',default='/Users/atlantic-01/.lmstudio/bin/lms');p.add_argument('--glm-config');p.add_argument('--native-config');p.add_argument('--clients-config');args=p.parse_args();clients=None
    if args.clients_config:
        spec=importlib.util.spec_from_file_location('subscription_clients',pathlib.Path(__file__).with_name('subscription-clients.py'));module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module);clients=module.Clients(json.load(open(args.clients_config)))
    broker=Broker(args.lms,args.glm_config,clients)
    class Handler(BaseHTTPRequestHandler):
        def log_message(self,*args):pass
        def answer(self,data,status=200):
            content=json.dumps(data).encode();self.send_response(status);self.send_header('Content-Type','application/json');self.send_header('Content-Length',str(len(content)));self.end_headers();self.wfile.write(content)
        def do_GET(self):
            if self.path!='/models':return self.answer({'error':'Not found'},404)
            self.answer(broker.models())
        def do_POST(self):
            if self.headers.get('Origin') or self.headers.get('Content-Type','').split(';')[0]!='application/json':return self.answer({'error':'Trusted JSON transport required'},403)
            if self.path not in ['/generate','/review-learning']:return self.answer({'error':'Not found'},404)
            length=int(self.headers.get('Content-Length','0'))
            if length>200000:return self.answer({'error':'Prompt too large'},413)
            try:
                payload=json.loads(self.rfile.read(length))
                if self.path=='/review-learning':
                    if not args.native_config:raise ValueError('Native review controller is not configured; incumbent retained')
                    result=subprocess.run([sys.executable,str(pathlib.Path(__file__).with_name('review-learning.py')),'--config',args.native_config],input=json.dumps(payload),capture_output=True,text=True,timeout=900,check=True);self.answer(json.loads(result.stdout.strip().splitlines()[-1]))
                else:self.answer(broker.generate(payload))
            except Exception as e:self.answer({'error':str(e)},503)
    print(json.dumps({'address':'127.0.0.1','port':args.port,'role':'trusted model transport'}),flush=True);ThreadingHTTPServer(('127.0.0.1',args.port),Handler).serve_forever()


if __name__=='__main__':main()
