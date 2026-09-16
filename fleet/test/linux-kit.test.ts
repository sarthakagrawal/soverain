import { describe, expect, test } from "bun:test";
import { accessSync, constants, readFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { REPO_ROOT } from "../src/util.ts";

describe("Linux deployment kit", () => {
  const scripts = [
    "fleet/linux/podman/verify-project.sh",
    "fleet/linux/podman/prepare-dependencies.sh",
    "fleet/linux/bin/provision.sh",
    "fleet/linux/bin/run-promotion-request.sh",
    "fleet/linux/bin/run-consumer.sh",
    "fleet/linux/bin/doctor.sh",
    "fleet/fixtures/hostile/run.sh",
  ];

  test("shell entrypoints are executable and syntactically valid", () => {
    for (const script of scripts) {
      const path = join(REPO_ROOT, script);
      accessSync(path, constants.X_OK);
      const result = spawnSync("bash", ["-n", path], { encoding: "utf8" });
      expect(result.status, `${script}: ${result.stderr}`).toBe(0);
    }
  });

  test("verification is read-only, unprivileged, credential-free, and offline by default", () => {
    const text = readFileSync(join(REPO_ROOT, "fleet/linux/podman/verify-project.sh"), "utf8");
    for (const pin of ["--network=none", "--read-only", "--cap-drop=all", "--security-opt=no-new-privileges", ":/external-project:ro", ":/workspace/soverain2:ro", ":/dependency-bundle:ro", "@sha256:"]) {
      expect(text).toContain(pin);
    }
    expect(text).not.toContain("docker.sock");
    expect(text).not.toContain("SSH_AUTH_SOCK");
    expect(text).toContain('archive "$commit"');
    expect(text).toContain("dependency archive contains a non-node_modules path");
  });

  test("{<Dependency preparation is bounded, scriptless, and digest-bound. ^contract ^dependencies>}", () => {
    const prepare = readFileSync(join(REPO_ROOT, "fleet/linux/podman/prepare-dependencies.sh"), "utf8");
    const verify = readFileSync(join(REPO_ROOT, "fleet/linux/podman/verify-project.sh"), "utf8");
    expect(prepare).toContain("--ignore-scripts");
    expect(prepare).toContain("git -c safe.directory=/external-project");
    expect(prepare).toContain("dependencies.tar");
    expect(prepare).toContain("dependency archive contains Soverain package material");
    expect(prepare).toContain("dependency tree contains a packaged Soverain authority");
    expect(prepare).toContain("requires a non-root verifier account");
    expect(verify).toContain('sha256sum "$bundle_root/dependencies.tar"');
    expect(verify).toContain("dependency archive contains a non-node_modules path");
    expect(verify).toContain("dependency tree contains a packaged Soverain authority");
    expect(verify).toContain("Soverain exports resolve through canonical read-only links");
    expect(verify).toContain("FLEET_EXECUTION_METADATA");
    expect(verify).toContain("requires a non-root verifier account");
    expect(verify).not.toContain("npm install");
    expect(verify).not.toContain("bun install");
  });

  test("hostile fixture covers filesystem, secret, socket, and network attempts", () => {
    const text = readFileSync(join(REPO_ROOT, "fleet/fixtures/hostile/run.sh"), "utf8");
    for (const phrase of ["write external source", "rename external source", "chmod external source", "symlink escape", "parent traversal", "host secret read", "docker socket", "podman socket", "network egress"]) {
      expect(text).toContain(phrase);
    }
  });

  test("consumer launch is epoch-bound and refuses a direct shell path", () => {
    const wrapper = readFileSync(join(REPO_ROOT, "fleet/linux/bin/run-consumer.sh"), "utf8");
    const unit = readFileSync(join(REPO_ROOT, "fleet/linux/systemd/soverain-fleet-consumer@.service"), "utf8");
    const runtime = readFileSync(join(REPO_ROOT, "fleet/src/linux-runtime-entry.ts"), "utf8");
    expect(wrapper).toContain("direct launch refused");
    expect(unit).toContain("User=soverain-runtime");
    expect(unit).toContain("ProtectSystem=strict");
    expect(runtime).toContain("receiptDigests.includes");
    expect(runtime).toContain("loadDeploymentEntrypoint");
  });
});
