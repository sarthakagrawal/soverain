"""{<A standard-library Python client for the canonical Trust service. It sends protocol requests through private inherited pipes and contains no copied signing or Renown implementation. Host approval is supplied when the process is created, never by a request. ^contract ^cross-language ^canonical-authority>}"""
import json
import os
import subprocess
import uuid


def canonical(value):
    if value is None or type(value) is bool:
        return json.dumps(value)
    if type(value) is int and abs(value) <= 9007199254740991:
        return str(value)
    if isinstance(value, str):
        value.encode("utf-8")
        return json.dumps(value, ensure_ascii=False, separators=(",", ":"))
    if isinstance(value, list):
        return "[" + ",".join(canonical(item) for item in value) + "]"
    if isinstance(value, dict) and all(isinstance(key, str) for key in value):
        return "{" + ",".join(canonical(key) + ":" + canonical(value[key]) for key in sorted(value, key=lambda key: key.encode("utf-16-be"))) + "}"
    raise ValueError("TRUST_CANONICAL_VALUE")


class TrustClient:
    def __init__(self, command, profile, application, password, operations=(), files=(), outputs=(), recipients=()):
        if not isinstance(password, bytes) or len(password) > 1024:
            raise ValueError("TRUST_SECRET_LENGTH")
        read_fd, write_fd = os.pipe()
        args = list(command) + ["serve", "--profile", profile, "--application", application, "--password-fd", str(read_fd)]
        for flag, values in (("operation", operations), ("file", files), ("output", outputs), ("recipient", recipients)):
            for value in values:
                args += ["--allow-" + flag, value]
        try:
            self.process = subprocess.Popen(args, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, pass_fds=(read_fd,), env={"PATH": os.defpath, "LANG": "C.UTF-8"})
            os.close(read_fd)
            read_fd = -1
            os.write(write_fd, password)
        finally:
            if read_fd >= 0:
                os.close(read_fd)
            os.close(write_fd)

    def call(self, method, params=None):
        request_id = str(uuid.uuid4())
        line = canonical({"schema": "trust-local-request@1", "id": request_id, "method": method, "params": params or {}}).encode("utf-8")
        if len(line) > 1048576:
            raise ValueError("TRUST_CONTROL_LIMIT")
        self.process.stdin.write(line + b"\n")
        self.process.stdin.flush()
        response = self.process.stdout.readline(1048578)
        if not response.endswith(b"\n") or len(response) > 1048577:
            raise RuntimeError("TRUST_CLIENT_RESPONSE")
        value = json.loads(response)
        if canonical(value).encode("utf-8") != response[:-1] or value.get("schema") != "trust-local-reply@1" or value.get("id") != request_id or type(value.get("ok")) is not bool:
            raise RuntimeError("TRUST_CLIENT_RESPONSE")
        if not value["ok"]:
            raise RuntimeError(value["error"]["code"])
        return value["value"]

    def close(self):
        self.process.stdin.close()
        try:
            self.process.wait(timeout=5)
        except subprocess.TimeoutExpired:
            self.process.kill()
            self.process.wait()
        finally:
            self.process.stdout.close()
            self.process.stderr.close()

    def __enter__(self):
        return self

    def __exit__(self, *_):
        self.close()
