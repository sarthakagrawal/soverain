import argparse
import datetime
import hashlib
import json
import re
import subprocess
import sys


def main():
    p = argparse.ArgumentParser()
    p.add_argument('--remote-command', required=True)
    p.add_argument('--model', default='local-writer')
    args = p.parse_args()
    if not re.fullmatch(r'[a-zA-Z0-9_./ -]+', args.remote_command):
        raise SystemExit('Only a fixed trusted remote command is supported')
    connection = subprocess.Popen(['ssh', '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes', '-o', 'UpdateHostKeys=no', 'soverain-hetzner', args.remote_command], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=sys.stderr, text=True)
    requests = 0
    for line in connection.stdout:
        event = json.loads(line)
        if event.get('op') == 'model-review':
            requests += 1
            if requests != 1 or hashlib.sha256(event['prompt'].encode()).hexdigest() != event['promptDigest']:
                connection.kill()
                raise SystemExit('Review transport binding failed')
            print('Native reviewer started; transporting one frozen public-source review.', flush=True)
            # {<This client transports public code review only; it is not a manuscript adapter. ^constraint>}
            response = subprocess.run(['/Users/atlantic-01/.lmstudio/bin/lms', 'chat', args.model, '--dont-fetch-catalog', '-y', '-p', event['prompt']], capture_output=True, text=True, timeout=600)
            if response.returncode:
                connection.kill()
                raise SystemExit('LM Studio review transport failed: '+response.stderr[-1000:])
            text = re.sub(r'\x1b\[[0-9;?]*[A-Za-z]', '', response.stdout)
            result = {'id':event['id'], 'text':text, 'provider':'LM Studio local client', 'model':args.model,
                      'configuration':{'client':'lms chat','dontFetchCatalog':True,'generationSettings':'LM Studio defaults; not supplied or observed','weightDigest':None},
                      'timestamp':datetime.datetime.now(datetime.timezone.utc).isoformat()}
            connection.stdin.write(json.dumps(result)+'\n')
            connection.stdin.flush()
        elif event.get('op') == 'review-complete':
            print(json.dumps(event), flush=True)
        else:
            print(json.dumps({'nativePreflight':event.get('passed'),'report':event.get('report')}), flush=True)
    connection.stdin.close()
    raise SystemExit(connection.wait())


if __name__ == '__main__':
    main()
