#!/usr/bin/env python3
"""{<Linux worker boundary for the standalone Trust service. The launcher consumes a trusted policy on descriptor three before applying Landlock and seccomp, closing all extra descriptors, and executing the worker. A receipt describes applied controls, not immunity to kernel compromise. ^contract ^linux-containment>}"""
import ctypes
import ctypes.util
import errno
import hashlib
import json
import os
import platform
import stat
import sys


def refuse(code):
    sys.stderr.write(code + "\n")
    raise SystemExit(77)


def require(condition, code):
    if not condition:
        refuse(code)


def main():
    require(sys.platform == "linux" and platform.machine() in ("aarch64", "x86_64"), "TRUST_LINUX_UNSUPPORTED")
    libc = ctypes.CDLL(None, use_errno=True)
    abi = libc.syscall(444, 0, 0, 1)
    require(abi >= 6, "TRUST_LANDLOCK_ABI_REQUIRED")
    require(len(sys.argv) > 2 and sys.argv[1] == "--", "TRUST_LAUNCH_ARGUMENTS")
    encoded = bytearray()
    while True:
        part = os.read(3, 65536)
        if not part:
            break
        encoded.extend(part)
        require(len(encoded) <= 1048576, "TRUST_CONTROL_LIMIT")
    policy = json.loads(encoded.decode("utf-8"))
    require(set(policy) == {"schema", "role", "readOnly", "readWrite", "executables", "tcpPorts"}, "TRUST_POLICY_FIELDS")
    require(policy["schema"] == "trust-linux-policy@1" and policy["role"] in ("file", "signer", "transport", "renderer"), "TRUST_POLICY_SCHEMA")
    for key in ("readOnly", "readWrite", "executables", "tcpPorts"):
        require(isinstance(policy[key], list) and len(policy[key]) <= 1024, "TRUST_POLICY_LIST")
    require(policy["role"] == "transport" or not policy["tcpPorts"], "TRUST_NETWORK_ROLE")
    require(len(os.listdir("/proc/self/task")) == 1, "TRUST_LAUNCH_THREADS")
    command = sys.argv[2:]
    require(os.path.isabs(command[0]) and command[0] in policy["executables"], "TRUST_EXECUTABLE_DENIED")
    for fd in (0, 1, 2):
        require(stat.S_ISFIFO(os.fstat(fd).st_mode) or os.readlink("/proc/self/fd/" + str(fd)) == "/dev/null", "TRUST_INHERITED_STDIO")
    require(libc.prctl(38, 1, 0, 0, 0) == 0 and libc.prctl(4, 0, 0, 0, 0) == 0, "TRUST_NO_NEW_PRIVS")

    class Ruleset(ctypes.Structure):
        _fields_ = [("fs", ctypes.c_uint64), ("net", ctypes.c_uint64), ("scoped", ctypes.c_uint64)]

    class PathRule(ctypes.Structure):
        _pack_ = 1
        _fields_ = [("access", ctypes.c_uint64), ("parent", ctypes.c_int32)]

    class PortRule(ctypes.Structure):
        _fields_ = [("access", ctypes.c_uint64), ("port", ctypes.c_uint64)]

    ruleset = Ruleset((1 << 16) - 1, 3, 3)
    ruleset_fd = libc.syscall(444, ctypes.byref(ruleset), ctypes.sizeof(ruleset), 0)
    require(ruleset_fd >= 0, "TRUST_LANDLOCK_CREATE")
    read = (1 << 2) | (1 << 3)
    write = read | (1 << 1) | (1 << 4) | (1 << 5) | (1 << 7) | (1 << 8) | (1 << 14)
    paths = {}
    for key, access in (("readOnly", read), ("readWrite", write), ("executables", 1 | (1 << 2))):
        for path in policy[key]:
            require(isinstance(path, str) and os.path.isabs(path) and path != "/" and os.path.realpath(path) == path, "TRUST_POLICY_PATH")
            paths[path] = paths.get(path, 0) | access
    for path, access in paths.items():
        fd = os.open(path, os.O_PATH | os.O_CLOEXEC | os.O_NOFOLLOW)
        info = os.fstat(fd)
        require(stat.S_ISDIR(info.st_mode) or stat.S_ISREG(info.st_mode) or path in ("/dev/null", "/dev/urandom"), "TRUST_POLICY_FILE_TYPE")
        if not stat.S_ISDIR(info.st_mode):
            access &= 1 | (1 << 1) | (1 << 2) | (1 << 14)
        rule = PathRule(access, fd)
        require(libc.syscall(445, ruleset_fd, 1, ctypes.byref(rule), 0) == 0, "TRUST_LANDLOCK_RULE")
        os.close(fd)
    for port in policy["tcpPorts"]:
        require(type(port) is int and 1 <= port <= 65535, "TRUST_POLICY_PORT")
        rule = PortRule(2, port)
        require(libc.syscall(445, ruleset_fd, 2, ctypes.byref(rule), 0) == 0, "TRUST_LANDLOCK_PORT")

    library = ctypes.util.find_library("seccomp")
    require(library is not None, "TRUST_SECCOMP_REQUIRED")
    seccomp = ctypes.CDLL(library, use_errno=True)
    seccomp.seccomp_init.argtypes = [ctypes.c_uint32]
    seccomp.seccomp_init.restype = ctypes.c_void_p
    seccomp.seccomp_syscall_resolve_name.argtypes = [ctypes.c_char_p]
    seccomp.seccomp_rule_add.argtypes = [ctypes.c_void_p, ctypes.c_uint32, ctypes.c_int, ctypes.c_uint]
    seccomp.seccomp_load.argtypes = [ctypes.c_void_p]
    seccomp.seccomp_release.argtypes = [ctypes.c_void_p]
    context = seccomp.seccomp_init(0x7FFF0000)
    require(context is not None, "TRUST_SECCOMP_CREATE")
    blocked = ["ptrace", "process_vm_readv", "process_vm_writev", "pidfd_getfd", "mount", "umount2", "pivot_root", "chroot", "unshare", "setns", "setsid", "setpgid", "bpf", "perf_event_open", "keyctl", "add_key", "request_key", "open_by_handle_at", "io_uring_setup", "userfaultfd"]
    if policy["role"] != "transport":
        blocked += ["socket", "socketpair", "connect", "bind", "listen", "accept", "accept4", "sendto", "sendmsg", "sendmmsg", "recvfrom", "recvmsg", "recvmmsg"]
    else:
        blocked += ["socketpair", "bind", "listen", "accept", "accept4"]
        class Comparison(ctypes.Structure):
            _fields_ = [("arg", ctypes.c_uint), ("op", ctypes.c_uint), ("a", ctypes.c_uint64), ("b", ctypes.c_uint64)]
        seccomp.seccomp_rule_add_array.argtypes = [ctypes.c_void_p, ctypes.c_uint32, ctypes.c_int, ctypes.c_uint, ctypes.POINTER(Comparison)]
        socket_call = seccomp.seccomp_syscall_resolve_name(b"socket")
        for comparison in [Comparison(0, 2, 2, 0), Comparison(0, 6, 10, 0)] + [Comparison(0, 4, family, 0) for family in range(3, 10)]:
            require(seccomp.seccomp_rule_add_array(context, 0x00050000 | errno.EPERM, socket_call, 1, ctypes.byref(comparison)) == 0, "TRUST_SECCOMP_FAMILY")
        # {<Landlock mediates TCP, so an allowed stream socket must use the default TCP protocol or explicit IPPROTO_TCP. Other stream protocols cannot bypass the port policy. ^invariant ^network-containment>}
        for comparison in [Comparison(2, 6, 6, 0)] + [Comparison(2, 4, protocol, 0) for protocol in range(1, 6)]:
            require(seccomp.seccomp_rule_add_array(context, 0x00050000 | errno.EPERM, socket_call, 1, ctypes.byref(comparison)) == 0, "TRUST_SECCOMP_PROTOCOL")
        # {<Permit stream sockets only; UDP and raw sockets remain unavailable even on ABI six, which mediates TCP ports only. ^invariant ^network-containment>}
        for value in [value for value in range(16) if value != 1]:
            comparison = Comparison(1, 7, 15, value)
            require(seccomp.seccomp_rule_add_array(context, 0x00050000 | errno.EPERM, socket_call, 1, ctypes.byref(comparison)) == 0, "TRUST_SECCOMP_SOCKET_TYPE")
    for name in blocked:
        number = seccomp.seccomp_syscall_resolve_name(name.encode())
        if number >= 0:
            require(seccomp.seccomp_rule_add(context, 0x00050000 | errno.EPERM, number, 0) == 0, "TRUST_SECCOMP_RULE")
    require(libc.syscall(446, ruleset_fd, 0) == 0, "TRUST_LANDLOCK_APPLY")
    os.close(ruleset_fd)
    require(seccomp.seccomp_load(context) == 0, "TRUST_SECCOMP_APPLY")
    seccomp.seccomp_release(context)
    require(libc.syscall(436, 3, ctypes.c_uint(-1), 0) == 0, "TRUST_CLOSE_DESCRIPTORS")
    receipt = {"schema": "trust-linux-receipt@1", "abi": abi, "policyDigest": hashlib.sha256(encoded).hexdigest(), "role": policy["role"], "landlock": True, "seccomp": True, "inheritedDescriptorsClosed": True}
    os.write(2, ("TRUST_SANDBOX " + json.dumps(receipt, separators=(",", ":")) + "\n").encode())
    os.chdir(policy["readWrite"][0] if policy["readWrite"] else "/")
    os.execve(command[0], command, {"PATH": "/usr/bin:/bin:/usr/local/bin", "LANG": "C.UTF-8", "PYTHONDONTWRITEBYTECODE": "1"})


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, KeyError, TypeError):
        refuse("TRUST_LINUX_LAUNCH_FAILED")
