"""{<Exercise independent CLI processes and a standard-library Python client against the same canonical artifact. Fixture passwords are disposable and passed through inherited descriptors. The owner process is offline during snapshot receipt and proof verification. ^evidence ^cross-language ^offline-verification>}"""
import json
import hashlib
import os
from pathlib import Path
import subprocess
import sys
import tempfile
from datetime import datetime, timezone, timedelta

repository, node, cli = sys.argv[1:]
sys.path.insert(0, str(Path(repository) / "packages/trust-core/clients/python"))
from trust_client import TrustClient, canonical

fixture = json.loads((Path(repository) / "packages/trust-core/test/fixtures/standalone/v1.json").read_text())
assert canonical(fixture["release"]["manifest"]) == fixture["canonicalManifest"]
assert hashlib.sha256(canonical(fixture["release"]["manifest"]).encode()).hexdigest() == fixture["releaseId"]
assert canonical(fixture["canonicalSorting"]["input"]) == fixture["canonicalSorting"]["expected"]

password = b"disposable-device-password"
recovery_password = b"different-disposable-recovery"


def command(args, recovery=False, failure=False):
    descriptors = []
    extra = []
    for flag, value in [("--password-fd", password)] + ([("--recovery-password-fd", recovery_password)] if recovery else []):
        read_fd, write_fd = os.pipe()
        os.write(write_fd, value)
        os.close(write_fd)
        descriptors.append(read_fd)
        extra += [flag, str(read_fd)]
    try:
        result = subprocess.run([node, cli] + args + extra, pass_fds=tuple(descriptors), capture_output=True, timeout=20, env={"PATH": os.defpath, "LANG": "C.UTF-8"})
    finally:
        for fd in descriptors:
            os.close(fd)
    if failure:
        assert result.returncode != 0
        return result.stderr.decode().strip()
    assert result.returncode == 0, result.stderr.decode()
    return json.loads(result.stdout)


with tempfile.TemporaryDirectory(prefix="python-", dir=str(Path(repository) / ".soverain-dev/standalone-trust")) as directory:
    root = Path(directory)
    a = ["--profile", str(root / "alice"), "--application", "cli-demo"]
    b = ["--profile", str(root / "bob"), "--application", "python-demo"]
    alice = command(["init"] + a + ["--recovery", str(root / "alice-recovery")], recovery=True)
    bob = command(["init"] + b + ["--recovery", str(root / "bob-recovery")], recovery=True)
    contact = root / "bob-contact"
    contact.write_text(canonical(bob["contact"]))
    command(["accept-contact"] + a + [str(contact), "--fingerprint", bob["house"]])
    source, bundle, exported, proof = [root / name for name in ("selected-二進制.bin", "bundle.trust", "received.bin", "release.trust.json")]
    original = bytes(range(256)) * 36865
    source.write_bytes(original)
    released = command(["release"] + a + [str(source)])
    release = released["verification"]["release"]
    source.write_bytes(b"edited after freeze")
    expires = (datetime.now(timezone.utc) + timedelta(days=1)).isoformat(timespec="milliseconds").replace("+00:00", "Z")
    command(["share"] + a + [release, "--recipient", bob["house"], "--output", str(bundle), "--expires", expires])
    command(["export-proof"] + a + [release, "--output", str(proof)])
    with TrustClient([node, cli], str(root / "bob"), "python-demo", password, operations=["contact", "receive", "verify", "export", "list"], files=[str(bundle)], outputs=[str(exported)], recipients=[alice["house"]]) as client:
        client.call("accept-contact", {"contact": alice["contact"], "fingerprint": alice["house"]})
        received = client.call("receive", {"input": str(bundle)})
        assert received["release"] == release and received["content"] == "verified"
        assert received["statusAsOf"] is None
        client.call("export-file", {"release": release, "file": "f0", "output": str(exported)})
        assert exported.read_bytes() == original
        try:
            client.call("receive", {"input": str(bundle)})
            raise AssertionError("replay admitted")
        except RuntimeError as error:
            assert str(error) == "TRUST_TRANSFER_REPLAY"
    verified = command(["verify", "--proof", str(proof), "--issuer", alice["house"], "--file", "f0=" + str(exported)])
    assert verified["identity"] == "pinned" and verified["content"] == "verified"
    exported.write_bytes(b"a forged copy")
    assert command(["verify", "--proof", str(proof), "--issuer", alice["house"], "--file", "f0=" + str(exported)], failure=True) == "TRUST_FILE_DIGEST"
    print(canonical({"passed": True, "interfaces": ["Node CLI", "Python private IPC", "offline proof verifier"], "bytes": len(original), "tamperRejected": True, "replayRejected": True}))
