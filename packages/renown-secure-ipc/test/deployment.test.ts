import { describe, expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const DEPLOY = fileURLToPath(new URL("../../../deploy/renown-local-ai/", import.meta.url));

function read(relative: string): string {
  return readFileSync(join(DEPLOY, relative), "utf8");
}

function directive(source: string, name: string): readonly string[] {
  return source.split("\n")
    .map((line) => line.trim())
    .filter((line) => line.startsWith(`${name}=`))
    .map((line) => line.slice(name.length + 1));
}

describe("the static certified deployment contract", () => {
  test("four client-owned 0600 sockets map exact names to distinct service UIDs", () => {
    const expected = new Map([
      ["renown-agentd.socket", ["/run/renown/agentd.sock", "agent", "@VSCODE_USER@", "renown-agentd.service"]],
      ["renown-applyd.socket", ["/run/renown/applyd.sock", "apply", "renown-agent", "renown-applyd.service"]],
      ["renown-audit-agent.socket", ["/run/renown/audit-agent.sock", "audit-agent", "renown-agent", "renown-auditd.service"]],
      ["renown-audit-apply.socket", ["/run/renown/audit-apply.sock", "audit-apply", "renown-apply", "renown-auditd.service"]],
    ] as const);
    const files = readdirSync(join(DEPLOY, "systemd")).filter((name) => name.endsWith(".socket")).sort();
    expect(files).toEqual([...expected.keys()].sort());
    for (const [name, [path, fdName, user, service]] of expected) {
      const source = read(`systemd/${name}`);
      expect(directive(source, "ListenStream")).toEqual([path]);
      expect(directive(source, "FileDescriptorName")).toEqual([fdName]);
      expect(directive(source, "SocketMode")).toEqual(["0600"]);
      expect(directive(source, "SocketUser")).toEqual([user]);
      expect(directive(source, "DirectoryMode")).toEqual(["0755"]);
      expect(directive(source, "RemoveOnStop")).toEqual(["yes"]);
      expect(directive(source, "Service")).toEqual([service]);
      expect(source).not.toContain("SocketGroup=");
    }
  });

  test("service sandboxing preserves actor separation and denies agent repository writes", () => {
    const services = new Map([
      ["renown-agentd.service", "renown-agent"],
      ["renown-applyd.service", "renown-apply"],
      ["renown-auditd.service", "renown-audit"],
    ] as const);
    expect(new Set(services.values()).size).toBe(3);
    for (const [name, user] of services) {
      const source = read(`systemd/${name}`);
      expect(directive(source, "User")).toEqual([user]);
      expect(directive(source, "Group")).toEqual([user]);
      expect(directive(source, "UMask")).toEqual(["0077"]);
      expect(directive(source, "NoNewPrivileges")).toEqual(["yes"]);
      expect(directive(source, "ProtectSystem")).toEqual(["strict"]);
      expect(directive(source, "ProtectHome")).toEqual(["yes"]);
      expect(directive(source, "PrivateDevices")).toEqual(["yes"]);
      expect(directive(source, "ProtectProc")).toEqual(["invisible"]);
      expect(directive(source, "RestrictAddressFamilies")).toEqual(["AF_UNIX"]);
      expect(directive(source, "CapabilityBoundingSet")).toEqual([""]);
      expect(directive(source, "AmbientCapabilities")).toEqual([""]);
      expect(source).not.toMatch(/Environment=.*(?:KEY|TOKEN|SECRET)/u);
    }
    const agent = read("systemd/renown-agentd.service");
    const apply = read("systemd/renown-applyd.service");
    const audit = read("systemd/renown-auditd.service");
    expect(directive(agent, "ReadOnlyPaths")).toEqual(["@REPOSITORY_ROOT@"]);
    expect(directive(agent, "ReadWritePaths").join(" ").split(/\s+/u)).not.toContain("@REPOSITORY_ROOT@");
    expect(directive(apply, "ReadWritePaths").join(" ").split(/\s+/u)).toContain("@REPOSITORY_ROOT@");
    expect(directive(audit, "ReadWritePaths")).toEqual(["/var/lib/renown/audit"]);
  });

  test("runtime directories, secrets, and independent Unix tunnels remain least-privilege", () => {
    const tmpfiles = read("tmpfiles.d/renown.conf");
    for (const line of [
      "d /run/renown 0755 root root -",
      "d /run/renown/lm 0700 renown-agent renown-agent -",
      "d /run/renown/witness 0700 renown-audit renown-audit -",
      "d /run/renown/sandboxes 0700 renown-agent renown-agent -",
      "d /var/lib/renown/apply 0700 renown-apply renown-apply -",
      "d /var/lib/renown/audit 0700 renown-audit renown-audit -",
      "d /var/lib/renown/checkpoints 0700 renown-agent renown-agent -",
    ]) expect(tmpfiles.split("\n")).toContain(line);

    const agentEnv = read("agentd.env.example");
    expect(agentEnv).toContain("LM_STUDIO_API_KEY=@INSTALL_LOCALLY_DO_NOT_COMMIT@");
    expect(agentEnv).toContain("RENOWN_IDENTITY_ROOT=@IDENTITY_ROOT@");
    expect(read("applyd.env.example")).not.toContain("LM_STUDIO_API_KEY");
    expect(read("auditd.env.example")).not.toContain("LM_STUDIO_API_KEY");

    const ssh = read("macos/ssh-config.example");
    expect(ssh).toContain("RemoteForward /run/renown/lm/lm-studio.sock 127.0.0.1:1234");
    expect(ssh).toContain("RemoteForward /run/renown/witness/witness.sock @MAC_WITNESS_SOCKET@");
    expect(ssh.match(/ExitOnForwardFailure yes/gu)).toHaveLength(2);
    expect(ssh.match(/StreamLocalBindUnlink no/gu)).toHaveLength(2);
    expect(ssh.match(/StreamLocalBindMask 0177/gu)).toHaveLength(2);
    expect(ssh.match(/SessionType none/gu)).toHaveLength(2);
    expect(ssh).not.toMatch(/RemoteForward\s+(?:0\.0\.0\.0|\[::\]|\*):/u);
  });
});
