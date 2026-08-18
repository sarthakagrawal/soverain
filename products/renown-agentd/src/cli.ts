import { startAgentServer, type AgentServiceMode } from "./server.js";

const configuredMode = process.env["RENOWN_AGENT_MODE"];
const mode: AgentServiceMode = configuredMode === "certified-linux" ? "certified-linux" : "local-preview";
const token = process.env["LM_STUDIO_API_KEY"] ?? "";

if (token === "") {
  process.stderr.write("renown-agentd: LM_STUDIO_API_KEY is required\n");
  process.exitCode = 78;
} else {
  const running = await startAgentServer({ mode, token });
  process.stdout.write(`renown-agentd: ${mode} ready on ${running.path}\n`);

  const stop = (): void => {
    void running.close().finally(() => process.exit(0));
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
}
