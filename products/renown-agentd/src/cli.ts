import { startAgentServer, type AgentServiceMode } from "./server.js";
import { createProductionCoordinator } from "./production.js";
import { ValidatedSystemdListener } from "@soverain/renown-secure-ipc";

function uid(name: string): number {
  const value = Number(process.env[name] ?? "");
  if (!Number.isSafeInteger(value) || value <= 0) throw new Error(`${name} must be a positive numeric UID`);
  return value;
}

const configuredMode = process.env["RENOWN_AGENT_MODE"];
if (configuredMode !== undefined && configuredMode !== "local-preview" && configuredMode !== "certified-linux") {
  process.stderr.write("renown-agentd: RENOWN_AGENT_MODE must be local-preview or certified-linux\n");
  process.exit(78);
}
const mode: AgentServiceMode = configuredMode ?? "local-preview";
const token = process.env["LM_STUDIO_API_KEY"] ?? "";

if (token === "") {
  process.stderr.write("renown-agentd: LM_STUDIO_API_KEY is required\n");
  process.exitCode = 78;
} else {
  let certifiedCoordinator;
  let listener;
  try {
    certifiedCoordinator = mode === "certified-linux" ? createProductionCoordinator(token) : undefined;
    listener = mode === "certified-linux" ? ValidatedSystemdListener.claim([{
      name: "agent", path: process.env["RENOWN_AGENT_SOCKET"] ?? "/run/renown/agentd.sock",
      clientUid: uid("RENOWN_VSCODE_UID"),
    }])[0] : undefined;
  } catch (error) {
    process.stderr.write(`renown-agentd: certified configuration rejected: ${error instanceof Error ? error.message : "invalid configuration"}\n`);
    process.exit(78);
  }
  const running = await startAgentServer({ mode, token,
    ...(listener === undefined ? {} : { listener }),
    ...(certifiedCoordinator === undefined ? {} : { certifiedCoordinator }),
  });
  process.stdout.write(`renown-agentd: ${mode} ready on ${running.path}\n`);

  const stop = (): void => {
    void running.close().finally(() => process.exit(0));
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
}
