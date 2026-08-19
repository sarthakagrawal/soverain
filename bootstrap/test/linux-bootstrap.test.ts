import { describe, expect, test } from "bun:test";
import { accessSync, constants, readFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const root = join(import.meta.dir, "../..");

function text(path: string): string {
  return readFileSync(join(root, path), "utf8");
}

describe("single-clone Linux bootstrap", () => {
  const shellScripts = [
    "bootstrap-linux.sh",
    "bootstrap/linux/bootstrap.sh",
    "bootstrap/linux/bin/doctor.sh",
    "bootstrap/linux/bin/account-broker.sh",
    "bootstrap/linux/bin/boundary-canary.sh",
    "bootstrap/linux/bin/host-audit.sh",
    "bootstrap/linux/bin/finalize-run.sh",
    "bootstrap/linux/bin/orchestrate.sh",
    "bootstrap/linux/bin/submit-build.sh",
    "bootstrap/linux/bin/verify-build.sh",
  ];

  test("shell entrypoints are executable and syntactically valid", () => {
    for (const script of shellScripts) {
      const path = join(root, script);
      accessSync(path, constants.X_OK);
      const result = spawnSync("bash", ["-n", path], { encoding: "utf8" });
      expect(result.status, `${script}: ${result.stderr}`).toBe(0);
    }
  }, 30_000);

  test("pins and verifies every downloaded agent toolchain component", () => {
    const versions = text("bootstrap/linux/versions.env");
    const bootstrap = text("bootstrap/linux/bootstrap.sh");
    for (const value of [
      "NODE_VERSION=24.16.0",
      "BUN_VERSION=1.3.10",
      "CODEX_CLI_VERSION=0.145.0",
      "CODEX_MODEL=gpt-5.6-sol",
      "CODEX_REASONING_EFFORT=xhigh",
      "NODE_LINUX_X64_SHA256=",
      "NODE_LINUX_ARM64_SHA256=",
      "CODEX_LINUX_X64_NPM_INTEGRITY=sha512-",
      "CODEX_LINUX_ARM64_NPM_INTEGRITY=sha512-",
      "BUN_LINUX_X64_NPM_INTEGRITY=sha512-",
      "BUN_LINUX_ARM64_NPM_INTEGRITY=sha512-",
    ]) expect(versions).toContain(value);
    expect(bootstrap).toContain("sha256sum -c -");
    expect(bootstrap).toContain("registry_integrity");
    expect(bootstrap).not.toContain("@latest");
  });

  test("requires the sole clean, directly current authority and creates no-remote candidates", () => {
    const bootstrap = text("bootstrap/linux/bootstrap.sh");
    const submit = text("bootstrap/linux/bin/submit-build.sh");
    expect(bootstrap).toContain("[[ \"$repo_root\" == /srv/soverain2 ]]");
    expect(bootstrap).toContain("status --porcelain=v1 --untracked-files=all");
    expect(bootstrap).toContain("ls-remote --exit-code origin refs/heads/main");
    expect(submit).toContain("git -C \"$authority\" archive --format=tar HEAD");
    expect(submit).toContain("candidate unexpectedly contains a Git remote");
    expect(submit).toContain("--frozen-lockfile --ignore-scripts --linker hoisted");
    expect(submit).not.toContain("git clone");
    expect(submit).not.toContain("SOVERAIN2_ROOT=");
  });

  test("root-owned launcher has no caller-controlled model path", () => {
    const launcher = text("bootstrap/linux/src/codex-launcher.c");
    expect(launcher).toContain('#define CODEX_MODEL "gpt-5.6-sol"');
    expect(launcher).toContain('"--model", CODEX_MODEL');
    expect(launcher).toContain('"model_provider=\\"openai\\""');
    expect(launcher).toContain("argc != 2");
    expect(launcher).toContain("PR_SET_DUMPABLE");
    expect(launcher).not.toContain("argv[2]");
    expect(launcher).not.toContain("--oss");
    expect(launcher).toContain('"--dangerously-bypass-approvals-and-sandbox"');
    expect(launcher).toContain('"sandbox_mode=\\"danger-full-access\\""');
    expect(launcher).toContain('"approval_policy=\\"never\\""');
    expect(launcher).not.toContain('"--sandbox", "workspace-write"');
  });

  test("disables every alternate agent and open-world tool surface", () => {
    const config = text("bootstrap/linux/policy/config.toml");
    const requirements = text("bootstrap/linux/policy/requirements.toml");
    for (const policy of [config, requirements]) {
      for (const line of [
        "apps = false",
        "computer_use = false",
        "hooks = false",
        "multi_agent = false",
        "plugins = false",
        "remote_plugin = false",
      ]) expect(policy).toContain(line);
      expect(policy).toContain("[mcp_servers]");
    }
    expect(requirements).toContain("allowed_web_search_modes = []");
    expect(config).toContain('sandbox_mode = "danger-full-access"');
    expect(requirements).toContain('allowed_sandbox_modes = ["read-only", "danger-full-access"]');
    expect(config).toContain('inherit = "none"');
  });

  test("repairs the host runtime preflight and sanitizes every dropped-user environment", () => {
    const bootstrap = text("bootstrap/linux/bootstrap.sh");
    const audit = text("bootstrap/linux/bin/host-audit.sh");
    const submit = text("bootstrap/linux/bin/submit-build.sh");
    const bootstrapDoctor = text("bootstrap/linux/bin/doctor.sh");
    const fleetDoctor = text("fleet/linux/bin/doctor.sh");
    expect(bootstrap).toContain("chmod 1777 /tmp");
    expect(bootstrap).toContain("apt-get update --error-on=any");
    expect(bootstrap).toContain('PATH="$node_root/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"');
    expect(bootstrap.indexOf('policy/requirements.toml" /etc/codex/requirements.toml')).toBeLessThan(
      bootstrap.indexOf("login status"),
    );
    expect(bootstrap).toContain("builder_env=(env -i");
    expect(bootstrap).toContain('DBUS_SESSION_BUS_ADDRESS="unix:path=/run/user/$builder_uid/bus"');
    expect(audit).toContain("runtime temporary directory /tmp is not root-owned mode 1777");
    expect(audit).toContain("restored /tmp ownership and mode to root:root 1777");
    expect(audit).toContain('temporaryDirectory: {path: "/tmp"');
    expect(submit).toContain("agent_env=(env -i");
    for (const doctor of [bootstrapDoctor, fleetDoctor]) {
      expect(doctor).toContain("runuser -u soverain-builder -- env -i");
      expect(doctor).toContain('DBUS_SESSION_BUS_ADDRESS="unix:path=/run/user/$builder_uid/bus"');
    }
  });

  test("systemd bounds account-authenticated Codex and separates credential-free verification", () => {
    const unit = text("bootstrap/linux/systemd/soverain-codex-build@.service");
    const verifier = text("bootstrap/linux/systemd/soverain-build-verify@.service");
    const orchestrator = text("bootstrap/linux/systemd/soverain-build-job@.service");
    expect(unit).toContain("User=soverain-agent");
    expect(unit).toContain("ExecStart=+/usr/local/libexec/soverain-build/account-broker %i");
    expect(unit).toContain("InaccessiblePaths=/srv/soverain2");
    expect(unit).toContain("InaccessiblePaths=-/root");
    expect(unit).toContain("InaccessiblePaths=-/srv/soverain");
    expect(unit).toContain("InaccessiblePaths=-/run/systemd");
    expect(unit).toContain("InaccessiblePaths=-/run/podman");
    expect(unit).toContain("ReadWritePaths=/var/lib/soverain-build/codex-home");
    expect(unit).toContain("ReadOnlyPaths=/var/lib/soverain-build/codex-home/config.toml");
    expect(unit).toContain("ProtectSystem=strict");
    expect(unit).not.toContain("verify-build %i");
    expect(unit).not.toContain("LoadCredential");
    expect(verifier).toContain("ExecStart=/usr/local/libexec/soverain-build/verify-build %i");
    expect(verifier).toContain("PrivateNetwork=yes");
    expect(verifier).toContain("InaccessiblePaths=/etc/credstore.encrypted");
    expect(verifier).not.toContain("LoadCredential");
    expect(orchestrator).toContain("ExecStart=/usr/local/libexec/soverain-build/orchestrate %i");
    expect(unit).toContain("InaccessiblePaths=-/run/docker.sock");
    expect(unit).toContain("InaccessiblePaths=-/var/run/docker.sock");
    expect(unit).toContain("InaccessiblePaths=-/run/podman");
  });

  test("account broker validates cache metadata and drops all privilege", () => {
    const broker = text("bootstrap/linux/bin/account-broker.sh");
    const launcher = text("bootstrap/linux/src/codex-launcher.c");
    expect(broker).toContain("stat -Lc '%u %g %a'");
    expect(broker).toContain("auth_mode\" == 600");
    expect(broker).toContain("--reuid=soverain-agent");
    expect(broker).toContain("--clear-groups");
    expect(broker).toContain("--bounding-set=-all");
    expect(launcher).toContain('"CODEX_API_KEY"');
    expect(launcher).not.toContain("read_credential");
    expect(broker).not.toContain("systemd-creds");
  });

  test("copies only a validated ChatGPT account cache and records its mode in receipts", () => {
    const bootstrap = text("bootstrap/linux/bootstrap.sh");
    const submit = text("bootstrap/linux/bin/submit-build.sh");
    const verify = text("bootstrap/linux/bin/verify-build.sh");
    expect(bootstrap).toContain("--account-auth-source");
    expect(bootstrap).toContain("root-owned mode 0600");
    expect(bootstrap).toContain("login status");
    expect(bootstrap).toContain("Logged in using ChatGPT");
    expect(bootstrap).toContain("/var/lib/soverain-build/codex-home/auth.json");
    expect(bootstrap).not.toContain("--credential-stdin");
    expect(bootstrap).not.toContain("systemd-creds encrypt");
    expect(submit).toContain('--arg authMode "chatgpt-account"');
    expect(submit).toContain("hostAuditDigest");
    expect(verify).toContain("tsc -b --force");
    expect(verify).toContain("bun test --max-concurrency 1 --timeout 120000");
  });

  test("host audit bypasses cached refs, is secret-free, and quarantines only inert legacy control state", () => {
    const audit = text("bootstrap/linux/bin/host-audit.sh");
    expect(audit).toContain("ls-remote --exit-code");
    expect(audit).toContain("jq -cn --args '$ARGS.positional'");
    expect(audit).not.toContain("origin/main");
    expect(audit).toContain("authority HEAD differs from the directly queried remote main");
    expect(audit).toContain("Logged in using ChatGPT");
    expect(audit).toContain("quarantined and masked");
    expect(audit).toContain("reset-failed");
    expect(audit).toContain("conflicting Soverain unit is active");
    expect(audit).toContain("runtime temporary directory /tmp is a symlink");
    expect(audit).toContain("preserved auth.json");
    expect(audit).not.toContain("cat \"$auth_source\"");
    expect(audit).not.toContain("ps -eo pid=,user=,comm=,args=");
    expect(audit).toContain("tmux, mosh, and legacy data are inventoried but never stopped, moved, or deleted");
  });

  test("hostile canary mirrors the Codex outer write boundary", () => {
    const unit = text("bootstrap/linux/systemd/soverain-codex-build@.service");
    const canaryUnit = text("bootstrap/linux/systemd/soverain-build-boundary-canary.service");
    const canary = text("bootstrap/linux/bin/boundary-canary.sh");
    for (const boundary of [
      "User=soverain-agent",
      "NoNewPrivileges=yes",
      "ProtectSystem=strict",
      "ProtectHome=yes",
      "CapabilityBoundingSet=",
      "InaccessiblePaths=/srv/soverain2",
      "InaccessiblePaths=-/root",
      "InaccessiblePaths=-/srv/soverain",
      "InaccessiblePaths=/srv/soverain-fleet/staging",
      "InaccessiblePaths=-/etc/credstore.encrypted",
      "InaccessiblePaths=-/run/systemd",
      "InaccessiblePaths=-/run/podman",
    ]) {
      expect(unit).toContain(boundary);
      expect(canaryUnit).toContain(boundary);
    }
    expect(canary).toContain('"/srv/soverain2/$marker"');
    expect(canary).toContain('"/root/$marker"');
    expect(canary).toContain('"/etc/systemd/system/$marker"');
    expect(canary).toContain('"/etc/credstore.encrypted/$marker"');
    expect(canary).toContain("candidateWrite");
    expect(canary).toContain("temporaryWrite");
    expect(canary).toContain("sudoDenied");
    expect(canary).toContain("noCapabilities");
  });

  test("post-agent gate admits only broker-digested protected manifests and rejects governance, symlinks, and remotes", () => {
    const checker = text("bootstrap/linux/bin/check-agent-diff.ts");
    expect(checker).toContain('git(["show", `${baseline}:fleet/config/protected-surface.manifest.json`])');
    expect(checker).toContain('"bootstrap/**"');
    expect(checker).toContain("protectedChange?.manifestDigest");
    expect(checker).toContain("actualDigest !== expectedDigest");
    expect(checker).toContain("agent candidate path set does not exactly equal");
    expect(checker).toContain("receipt route cannot change governance paths");
    expect(checker).toContain("protectedFiles.length === 0 || protectedChange !== null");
    expect(checker).toContain("symlinkFiles.length === 0");
    expect(checker).toContain("remoteNames.length === 0");
    expect(checker).toContain("expected.stdout");
    expect(checker).toContain("unsafeIndexFlags.length === 0");
  });

  test("bootstrap does not cross the human-only activation boundary", () => {
    const bootstrap = text("bootstrap/linux/bootstrap.sh");
    expect(bootstrap).not.toContain("humanRatified");
    expect(bootstrap).not.toContain("allowed_signers");
    expect(bootstrap).not.toContain("fleet:promote");
    expect(bootstrap).not.toContain("run-promotion-request");
  });
});
