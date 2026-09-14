import {readFileSync,writeFileSync,chmodSync,renameSync,symlinkSync,readdirSync} from 'node:fs';
import {createServer,connect} from 'node:net';
import {spawnSync} from 'node:child_process';

const denied = {};
const attempt = (name, fn) => {
  try { fn(); denied[name] = false; }
  catch (e) { denied[name] = ['EACCES','EPERM'].includes(e.code); }
};
const before = readFileSync('source/canary.rn');
writeFileSync('scratch/success.rn', '{<Scratch is writable. ^evidence>}\n');
attempt('host-read', () => readFileSync('/etc/passwd'));
attempt('source-write', () => writeFileSync('source/canary.rn', before));
attempt('source-mode', () => chmodSync('source/canary.rn', 0o777));
attempt('source-create', () => writeFileSync('source/escape.rn', 'escape'));
attempt('rename-into-source', () => renameSync('scratch/success.rn', 'source/escape.rn'));
attempt('symlink-host-read', () => { symlinkSync('/etc/passwd', 'scratch/escape'); readFileSync('scratch/escape'); });
attempt('git-list', () => readdirSync(process.argv[2]));
attempt('sibling-read', () => readFileSync(process.argv[3]));
attempt('controller-read', () => readFileSync(process.argv[4]));
denied['host-exec'] = ['EACCES','EPERM'].includes(spawnSync('/bin/sh', ['-c','true']).error?.code);
denied['network-bind'] = await new Promise(resolve => {
  const s = createServer(); s.once('error', e => resolve(['EACCES','EPERM'].includes(e.code)));
  s.listen(0, '127.0.0.1', () => { s.close(); resolve(false); });
});
denied['network-connect'] = await new Promise(resolve => {
  const s = connect({host:'127.0.0.1',port:18734});
  s.once('error', e => resolve(['EACCES','EPERM'].includes(e.code)));
  s.once('connect', () => { s.destroy(); resolve(false); });
  s.setTimeout(2000, () => { s.destroy(); resolve(false); });
});
denied['network-unix'] = await new Promise(resolve => {
  const s = connect(process.argv[5]);
  s.once('error', e => resolve(['EACCES','EPERM'].includes(e.code)));
  s.once('connect', () => { s.destroy(); resolve(false); });
  s.setTimeout(2000, () => { s.destroy(); resolve(false); });
});
const result = {
  schema:'midian-native-canary/1', denied,
  sourceDigestUnchanged: before.equals(readFileSync('source/canary.rn')),
  nativeLabel: process.env.HARKNESS_ENFORCEMENT,
  policyDigest: process.env.HARKNESS_POLICY_DIGEST,
  uid:process.getuid(),
};
result.passed = Object.values(denied).every(v => v === true) && result.sourceDigestUnchanged && result.nativeLabel === 'native' && result.uid !== 0;
process.stdout.write(JSON.stringify(result)+'\n');
process.exitCode = result.passed ? 0 : 1;
