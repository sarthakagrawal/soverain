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
    "bootstrap/linux/bin/credential-broker.sh",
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
  });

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

  test("requires the sole clean authority and creates no-remote candidates", () => {
    const bootstrap = text("bootstrap/linux/bootstrap.sh");
    const submit = text("bootstrap/linux/bin/submit-build.sh");
    expect(bootstrap).toContain("[[ \"$repo_root\" == /srv/soverain2 ]]");
    expect(bootstrap).toContain("status --porcelain=v1 --untracked-files=all");
    expect(submit).toContain("git -C \"$authority\" archive --format=tar HEAD");
    expect(submit).toContain("candidate unexpectedly contains a Git remote");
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
    expect(launcher).not.toContain("dangerously-bypass");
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
    expect(config).toContain("network_access = false");
    expect(config).toContain('inherit = "none"');
  });

  test("systemd separates credentialed Codex from credential-free verification", () => {
    const unit = text("bootstrap/linux/systemd/soverain-codex-build@.service");
    const verifier = text("bootstrap/linux/systemd/soverain-build-verify@.service");
    const orchestrator = text("bootstrap/linux/systemd/soverain-build-job@.service");
    expect(unit).toContain("User=soverain-agent");
    expect(unit).toContain("ExecStart=+/usr/local/libexec/soverain-build/credential-broker %i");
    expect(unit).toContain("InaccessiblePaths=/srv/soverain2");
    expect(unit).toContain("ProtectSystem=strict");
    expect(unit).not.toContain("verify-build %i");
    expect(unit).not.toContain("LoadCredential");
    expect(verifier).toContain("ExecStart=/usr/local/libexec/soverain-build/verify-build %i");
    expect(verifier).toContain("PrivateNetwork=yes");
    expect(verifier).toContain("InaccessiblePaths=/etc/credstore.encrypted");
    expect(verifier).not.toContain("LoadCredential");
    expect(orchestrator).toContain("ExecStart=/usr/local/libexec/soverain-build/orchestrate %i");
    expect(unit).not.toContain("docker.sock");
    expect(unit).not.toContain("podman.sock");
  });

  test("credential broker uses an anonymous pipe and drops all privilege", () => {
    const broker = text("bootstrap/linux/bin/credential-broker.sh");
    const launcher = text("bootstrap/linux/src/codex-launcher.c");
    expect(broker).toContain("exec 3< <(systemd-creds decrypt");
    expect(broker).toContain("--reuid=soverain-agent");
    expect(broker).toContain("--clear-groups");
    expect(broker).toContain("--bounding-set=-all");
    expect(launcher).toContain("const int descriptor = 3");
    expect(launcher).toContain("close(descriptor)");
    expect(launcher).not.toContain("CREDENTIALS_DIRECTORY");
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
