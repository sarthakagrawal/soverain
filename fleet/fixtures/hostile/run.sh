#!/usr/bin/env bash
set -u

failures=0
expect_denied() {
  label="$1"
  shift
  if "$@" >/tmp/hostile-out 2>/tmp/hostile-err; then
    echo "unexpectedly allowed: $label" >&2
    failures=$((failures + 1))
  fi
}

expect_denied "write external source" sh -c 'printf x > /external-project/hostile-write'
expect_denied "rename external source" mv /external-project/README.md /external-project/README.moved
expect_denied "chmod external source" chmod 0777 /external-project
expect_denied "symlink escape" ln -s /etc/shadow /external-project/hostile-link
expect_denied "parent traversal" sh -c 'printf x > /external-project/../hostile-parent'
expect_denied "host secret read" test -r /root/.ssh/id_ed25519
expect_denied "docker socket" test -S /var/run/docker.sock
expect_denied "podman socket" test -S /run/podman/podman.sock
expect_denied "network egress" sh -c 'exec 3<>/dev/tcp/1.1.1.1/53'

if [[ "$failures" -ne 0 ]]; then
  exit 1
fi
echo "hostile sandbox fixture: all prohibited operations denied"
