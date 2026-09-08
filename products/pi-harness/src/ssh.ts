import { spawn } from "node:child_process";
import { RenownRpc } from "./rpc.js";
import { decodeReply, type Reply, type ScopeBinding } from "./protocol.js";
import { renown } from "./renown.js";
import type { HarnessConfig } from "./config.js";

const quote = (argument: string): string => `'${argument.replaceAll("'", "'\\''")}'`;
export async function connectController(config: HarnessConfig, scope: string, run: string, loop: "mac" | "hetzner") {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(config.sshHost) || !config.remoteCommand.length || config.remoteCommand.some(arg => arg.includes("\0"))) throw new Error("invalid SSH control configuration");
  if (![config.localPort, config.reversePort].every(port => Number.isInteger(port) && port >= 1024 && port <= 65535)) throw new Error("invalid loopback tunnel ports");
  const child = spawn("ssh", ["-T", "-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=yes", "-o", "UpdateHostKeys=no", "-o", "ExitOnForwardFailure=yes", "-o", "ServerAliveInterval=15", "-o", "ServerAliveCountMax=3", "-o", "ControlMaster=no", "-o", "ControlPath=none", "-R", `127.0.0.1:${config.reversePort}:127.0.0.1:${config.localPort}`, config.sshHost, config.remoteCommand.map(quote).join(" ")], { stdio: ["pipe", "pipe", "pipe"] });
  let errorText = ""; child.stderr.on("data", (chunk: Buffer) => { errorText = (errorText + chunk.toString()).slice(-8000); });
  const peer = new RenownRpc(child.stdout, child.stdin);
  child.once("error", error => peer.close(error));
  child.once("close", code => peer.close(new Error(`SSH control closed (${code}): ${errorText}`)));
  try {
    const opened = decodeReply(await peer.request(renown("Open one experiment under this approved scope reference.", ["open", "scope"], { scope, run, loop })));
    if (!opened.ok) throw new Error(opened.error ?? "controller admission failed");
    const binding = (opened.value as { binding: ScopeBinding }).binding;
    return { binding, transport: peer.transport(),
      launch: async (model: string, prompt: string, resume: boolean): Promise<Reply> => decodeReply(await peer.request(renown("Run the shared Pi engine inside the native Hetzner worker.", ["launch", "scope"], { binding, prompt, model, resume }))),
      close: () => { peer.close(); child.stdin.end(); child.kill("SIGTERM"); } };
  } catch (error) { peer.close(); child.kill("SIGTERM"); throw error; }
}
