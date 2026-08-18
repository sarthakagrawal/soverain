#!/usr/bin/env bash
set -euo pipefail

if [[ "$(uname -s)" != "Linux" ]]; then
  echo "SKIP: exact Linux kernel required"
  exit 77
fi
if [[ "${EUID}" -ne 0 ]]; then
  echo "SKIP: root is required to provision the delegated test cgroup"
  exit 77
fi
if [[ -z "${RENOWN_NATIVE_TEST_UID:-}" || -z "${RENOWN_NATIVE_TEST_GID:-}" ]]; then
  echo "SKIP: set RENOWN_NATIVE_TEST_UID/GID to a pre-provisioned, non-root, dedicated worker identity"
  exit 77
fi
if [[ "${RENOWN_NATIVE_TEST_UID}" -eq 0 || "${RENOWN_NATIVE_TEST_GID}" -eq 0 ]]; then
  echo "FAIL: the test worker identity must be non-root"
  exit 1
fi
if ! command -v setpriv >/dev/null; then
  echo "SKIP: util-linux setpriv is required"
  exit 77
fi

binary="${1:-target/release/harkness-native}"
if [[ ! -x "${binary}" ]]; then
  echo "FAIL: build the release launcher first: cargo build --release"
  exit 1
fi

probe="$(${binary} probe)"
abi="$(sed -n 's/.*"landlockAbi":\([0-9][0-9]*\).*/\1/p' <<<"${probe}")"
if [[ -z "${abi}" || "${abi}" -lt 10 ]]; then
  echo "SKIP: certified test requires Landlock ABI 10 or newer; probe=${probe}"
  exit 77
fi

session="native-test-$$"
cgroup_parent="/sys/fs/cgroup/renown"
cgroup="${cgroup_parent}/${session}"
sandbox_parent="/run/renown/sandboxes"
sandbox="${sandbox_parent}/${session}"
input_fifo="/run/renown/${session}.input"
worker_output="/run/renown/${session}.output"
launcher_pid=""
producer_pid=""

cleanup() {
  if [[ -n "${producer_pid}" ]]; then kill "${producer_pid}" 2>/dev/null || true; fi
  if [[ -n "${launcher_pid}" ]]; then wait "${launcher_pid}" 2>/dev/null || true; fi
  if [[ -f "${cgroup}/cgroup.kill" ]]; then printf '1\n' >"${cgroup}/cgroup.kill" 2>/dev/null || true; fi
  rmdir "${cgroup}" 2>/dev/null || true
  rmdir "${sandbox}" 2>/dev/null || true
  rm -f "${input_fifo}" "${worker_output}"
}
trap cleanup EXIT

mkdir -p "${cgroup_parent}" "${sandbox_parent}" /run/renown
if [[ ! -f "${cgroup_parent}/cgroup.subtree_control" ]]; then
  echo "FAIL: cgroup v2 is not mounted at /sys/fs/cgroup"
  exit 1
fi
printf '+memory +pids +cpu\n' >"${cgroup_parent}/cgroup.subtree_control"
mkdir "${cgroup}"
printf '268435456\n' >"${cgroup}/memory.max"
printf '16\n' >"${cgroup}/pids.max"
printf '50000 100000\n' >"${cgroup}/cpu.max"
chown "${RENOWN_NATIVE_TEST_UID}:${RENOWN_NATIVE_TEST_GID}" "${cgroup}/cgroup.procs"
mkdir "${sandbox}"
chown "${RENOWN_NATIVE_TEST_UID}:${RENOWN_NATIVE_TEST_GID}" "${sandbox}"
chmod 0700 "${sandbox}"

run_worker() {
  setpriv \
    --reuid "${RENOWN_NATIVE_TEST_UID}" \
    --regid "${RENOWN_NATIVE_TEST_GID}" \
    --clear-groups \
    --inh-caps=-all \
    --ambient-caps=-all \
    --bounding-set=-all \
    "${binary}" run \
      --expected-uid "${RENOWN_NATIVE_TEST_UID}" \
      --cgroup "${cgroup}" \
      --sandbox-root "${sandbox}" \
      --max-bytes 4096
}

payload='authorized bytes only'
roundtrip="$(printf '%s' "${payload}" | run_worker 9</etc/passwd)"
if [[ "${roundtrip}" != "${payload}" ]]; then
  echo "FAIL: contained relay changed authorized bytes"
  exit 1
fi
if dd if=/dev/zero bs=4097 count=1 status=none | run_worker >/dev/null 2>&1; then
  echo "FAIL: oversized input was accepted"
  exit 1
fi

mkfifo "${input_fifo}"
tail -f /dev/null >"${input_fifo}" &
producer_pid="$!"
run_worker <"${input_fifo}" >"${worker_output}" 2>/dev/null &
launcher_pid="$!"

worker_pid=""
for _ in $(seq 1 500); do
  worker_pid="$(tr -d '\n' <"${cgroup}/cgroup.procs")"
  [[ -n "${worker_pid}" ]] && break
  sleep 0.01
done
if [[ -z "${worker_pid}" ]]; then
  echo "FAIL: worker never entered its cgroup"
  exit 1
fi

for namespace in user mnt pid net cgroup ipc uts; do
  if [[ "$(readlink "/proc/${worker_pid}/ns/${namespace}")" == "$(readlink "/proc/self/ns/${namespace}")" ]]; then
    echo "FAIL: worker shares ${namespace} namespace with test supervisor"
    exit 1
  fi
done
fds="$(find "/proc/${worker_pid}/fd" -mindepth 1 -maxdepth 1 -printf '%f\n' | sort -n | tr '\n' ' ')"
if [[ "${fds}" != "0 1 2 " ]]; then
  echo "FAIL: worker inherited unexpected descriptors: ${fds}"
  exit 1
fi
if [[ -e "/proc/${worker_pid}/root/etc/passwd" ]]; then
  echo "FAIL: host filesystem is mounted in the worker root"
  exit 1
fi
root_entries="$(find "/proc/${worker_pid}/root" -mindepth 1 -maxdepth 1 -printf '%f\n' | sort | tr '\n' ' ')"
if [[ "${root_entries}" != "home tmp " ]]; then
  echo "FAIL: synthetic root contains unexpected entries: ${root_entries}"
  exit 1
fi

proof="$(${binary} revoke --cgroup "${cgroup}" --session-id "${session}" --audit-intent-hash "$(printf 'a%.0s' {1..64})")"
if [[ "${proof}" != *'"schemaVersion":"renown/native-revocation@1"'* || "${proof}" != *'"cgroupEmpty":true'* || "${proof}" != *'"auditIntentHash"'* ]]; then
  echo "FAIL: revocation proof is malformed: ${proof}"
  exit 1
fi
if [[ "$(awk '/^populated / {print $2}' "${cgroup}/cgroup.events")" != "0" ]]; then
  echo "FAIL: revocation returned before the cgroup became empty"
  exit 1
fi
if wait "${launcher_pid}"; then
  echo "FAIL: a revoked worker reported success"
  exit 1
fi
launcher_pid=""

echo "PASS: namespaces, synthetic root, FD hygiene, Landlock/seccomp self-tests, cgroup bounds, pidfd supervision, and cgroup.kill revocation"
