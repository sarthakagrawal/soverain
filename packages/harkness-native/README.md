# `harkness-native`

Linux-only native containment and revocation launcher for Renown certified AI.
It has no crates.io dependencies and does not replace `harkness-core`'s policy
decision: it enforces the already-authorized worker boundary.

`probe` reports runtime capabilities. `run` fails unless it is already running
under the configured dedicated worker UID, a delegated and bounded cgroup v2
exists, Landlock ABI 10 is active, and all namespace/mount/rlimit/Landlock/
seccomp/pidfd steps succeed. The built-in worker runs in memory after a tmpfs
`pivot_root`, so the inherited host filesystem—including the repository—is not
mounted in its root. It receives only bounded stdin and has only stdin, stdout,
and stderr open. `revoke` uses `cgroup.kill` and waits for `populated 0` before
emitting a revocation proof.

The macOS build exists solely to return an unavailable probe and exercise pure
argument tests. A macOS build, a kernel-version check, or advisory Harkness is
never a certification. Linux release requires the root-run integration and
escape suites described in `test/linux-certified.sh` on the exact deployment
kernel.

Primary references:

- <https://cdn.kernel.org/doc/html/latest/userspace-api/landlock.html>
- <https://docs.kernel.org/userspace-api/seccomp_filter.html>
- <https://docs.kernel.org/userspace-api/no_new_privs.html>
- <https://docs.kernel.org/admin-guide/cgroup-v2.html>
- <https://man7.org/linux/man-pages/man2/unshare.2.html>
- <https://man7.org/linux/man-pages/man2/pidfd_open.2.html>

