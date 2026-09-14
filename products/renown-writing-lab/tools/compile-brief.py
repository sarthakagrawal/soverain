import argparse,hashlib,json,pathlib
from urllib.request import urlopen

def rn(text):
 words=text.replace('^','＾').replace('{<','⟦').replace('>}','⟧').split();parts=['{<'+' '.join(words[i:i+11])+'>}' for i in range(0,len(words),11)]
 while len(parts)>12:parts=['{<'+' '.join(parts[i:i+12])+'>}' for i in range(0,len(parts),12)]
 return '{<'+' '.join(parts)+'>}'

def compile(project,data):
 tree=json.loads((project/'decisions/tree.json').read_text());events=data['state']['decisions'];resolved=[]
 for experience in ['writing','reading']:
  observations=[e for e in events if e['experiment']==experience];latest=observations[-1] if observations else None;resolved.append({'experience':experience,'choice':latest.get('choice') if latest else None,'build':latest.get('build') if latest else None,'implementationBranch':latest.get('implementationBranch') if latest else None,'observations':observations,'status':'targeted-revision-required' if latest and latest['choice']=='neither' else 'author-choice-recorded' if latest else 'unanswered'})
 for node in tree['nodes']:
  match=next((x for x in resolved if (node['id']=='suggestions' and x['experience']=='writing') or (node['id']=='reading' and x['experience']=='reading')),None)
  if match:node.update({'observations':match['observations'],'authorChoice':match['choice'],'implementationBranch':match['implementationBranch']})
 (project/'decisions/tree.json').write_text(json.dumps(tree,indent=2)+'\n')
 result={'schema':'midian-resolved-brief/1','masterRevision':data['masterRevision'],'decisionDigest':hashlib.sha256(json.dumps(events,sort_keys=True,separators=(',',':')).encode()).hexdigest(),'resolvedExperiments':resolved,'decisionTree':tree,'final':bool(events) and all(x['choice'] in ['A','B'] for x in resolved) and all(n['authorChoice'] is not None for n in tree['nodes']),'remainingChoices':'Secondary experience questions remain explicit in the decision tree; comments are evidence, not automatic preferences.'}
 path=project/'decisions/resolved-brief.json';path.write_text(json.dumps(result,indent=2)+'\n');text='#!renown/1.1\n'+rn('This implementation brief is compiled from recorded author choices. Its master revision is '+data['masterRevision']+'.')+'\n'
 for x in resolved:text+=rn(x['experience']+'. '+('The author selected '+x['build']+' variant '+x['choice']+'. Implement branch '+str(x['implementationBranch'])+'.' if x['choice'] in ['A','B'] else 'The author selected neither. Build the smallest revision addressing recorded feedback.' if x['choice']=='neither' else 'No author preference is recorded. Keep both working variants available.'))+'\n'
 text+=rn(result['remainingChoices'])+'\n';(project/'decisions/implementation-brief.rn').write_text(text);return result

if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('--project',required=True);p.add_argument('--state');p.add_argument('--url',default='http://127.0.0.1:47832/api/state');a=p.parse_args();data=json.load(open(a.state)) if a.state else json.load(urlopen(a.url));print(json.dumps(compile(pathlib.Path(a.project),data)))
