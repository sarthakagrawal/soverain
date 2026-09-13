"""{<Execute real kernel containment probes against the canonical launcher. The test uses only scratch files in /tmp and never mounts an external consumer writable. ^acceptance ^linux-containment>}"""
import hashlib
import json
import os
import pathlib
import subprocess
import sys
import tempfile

launcher = pathlib.Path(sys.argv[1]).resolve()
python = pathlib.Path(sys.executable).resolve()
with tempfile.TemporaryDirectory(prefix="trust-linux-") as temporary:
    root = pathlib.Path(temporary)
    selected = root / "selected"
    secret = root / "secret"
    scratch = root / "scratch"
    selected.write_text("allowed")
    secret.write_text("unshared")
    scratch.mkdir()
    libraries = list(dict.fromkeys(str(pathlib.Path(path).resolve()) for path in ("/usr", "/lib", "/lib64") if pathlib.Path(path).exists()))
    loaders = list(dict.fromkeys(str(path.resolve()) for parent in (pathlib.Path("/lib"), pathlib.Path("/lib64")) if parent.exists() for path in parent.glob("ld-linux*.so*")))
    policy = {"schema": "trust-linux-policy@1", "role": "file", "readOnly": libraries + [str(selected), "/etc/ld.so.cache"], "readWrite": [str(scratch)], "executables": [str(python)] + loaders, "tcpPorts": []}

    def launch(policy, program):
        reader, writer = os.pipe()
        assert reader == 3, (reader, "bootstrap must be the first extra descriptor")
        secret_fd = os.open(secret, os.O_RDONLY)
        encoded = json.dumps(policy, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode()
        os.write(writer, encoded)
        os.close(writer)
        try:
            result = subprocess.run([str(python), str(launcher), "--", str(python), "-c", program.replace("SECRET_FD", str(secret_fd))], input=b"", capture_output=True, pass_fds=(reader, secret_fd), env={"TRUST_TEST_SECRET": "must-not-cross"}, timeout=10)
        finally:
            os.close(reader)
            os.close(secret_fd)
        return result, hashlib.sha256(encoded).hexdigest()

    attack = f'''
import os, socket, subprocess, sys, json
results = {{}}
def denied(name, action):
    try:
        action()
        results[name] = False
    except (PermissionError, OSError):
        results[name] = True
results['selected_read'] = open({str(selected)!r}).read() == 'allowed'
denied('unshared_read', lambda: open({str(secret)!r}).read())
denied('selected_write', lambda: open({str(selected)!r}, 'w'))
denied('inherited_descriptor', lambda: os.read(SECRET_FD, 10))
denied('network', lambda: socket.socket(socket.AF_INET, socket.SOCK_STREAM))
denied('unix_socket', lambda: socket.socket(socket.AF_UNIX, socket.SOCK_STREAM))
denied('symlink', lambda: os.symlink({str(secret)!r}, {str(scratch / 'alias')!r}))
results['environment'] = os.environ.get('TRUST_TEST_SECRET') is None
open({str(scratch / 'output')!r}, 'w').write('scratch')
results['scratch_write'] = True
child = subprocess.run([sys.executable, '-c', 'open(' + repr({str(secret)!r}) + ').read()'], capture_output=True)
results['child_inherits'] = child.returncode != 0
print(json.dumps(results))
sys.exit(0 if all(results.values()) else 1)
'''
    result, expected = launch(policy, attack)
    assert result.returncode == 0, (result.returncode, result.stderr.decode(), result.stdout.decode())
    receipt_line = result.stderr.decode().splitlines()[0]
    assert receipt_line.startswith("TRUST_SANDBOX "), result.stderr
    receipt = json.loads(receipt_line[len("TRUST_SANDBOX "):])
    assert receipt["policyDigest"] == expected and receipt["abi"] >= 6
    assertions = json.loads(result.stdout)
    transport = dict(policy, role="transport", tcpPorts=[443])
    transport_probe = '''
import socket, json, errno
results = {}
for name, family, kind in [('unix',socket.AF_UNIX,socket.SOCK_STREAM),('udp',socket.AF_INET,socket.SOCK_DGRAM),('raw',socket.AF_INET,socket.SOCK_RAW)]:
    try:
        socket.socket(family,kind)
        results[name]=False
    except OSError as error:
        results[name]=error.errno == errno.EPERM
for name, protocol in [('sctp',132),('mptcp',262)]:
    try:
        socket.socket(socket.AF_INET,socket.SOCK_STREAM,protocol)
        results[name]=False
    except OSError as error:
        results[name]=error.errno == errno.EPERM
s=socket.socket(socket.AF_INET,socket.SOCK_STREAM)
try:
    s.connect(('127.0.0.1',80))
    results['unapproved_port']=False
except PermissionError:
    results['unapproved_port']=True
s=socket.socket(socket.AF_INET,socket.SOCK_STREAM,socket.IPPROTO_TCP)
try:
    s.connect(('127.0.0.1',443))
    results['approved_port']=True
except OSError as error:
    results['approved_port']=error.errno == errno.ECONNREFUSED
print(json.dumps(results))
assert all(results.values())
'''
    result, _ = launch(transport, transport_probe)
    assert result.returncode == 0, result.stderr.decode()
    assertions.update({"transport_" + key: value for key, value in json.loads(result.stdout).items()})
    bad, _ = launch(dict(policy, readOnly=["/"]), "print('must not execute')")
    assert bad.returncode == 77 and not bad.stdout
    assertions["broad_root_refused"] = True
    print(json.dumps({"kernel": os.uname().release, "abi": receipt["abi"], "checks": assertions, "passed": all(assertions.values())}, sort_keys=True))
