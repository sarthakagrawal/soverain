import { PiEngine, type EngineOptions } from "./engine.js";
import { RenownRpc } from "./rpc.js";
import { payload, renown } from "./renown.js";
import { encodeReply } from "./protocol.js";

/** {<The contained worker has one authenticated stdio channel and no filesystem tools or model credentials. The same PiEngine executes in both placements. ^contract ^worker>} */
export function serveWorker(): void {
  if (process.platform !== "linux" || process.env["HARKNESS_ENFORCEMENT"] !== "native") throw new Error("worker requires verified native Harkness launch");
  let active = false;
  const peer: RenownRpc = new RenownRpc(process.stdin, process.stdout, async (document): Promise<string> => {
    if (active) throw new Error("one active Pi loop is permitted");
    active = true;
    const start = payload<{ options: Omit<EngineOptions, "transport" | "progress">; prompt: string; resume: boolean }>(document, ["launch", "scope"]);
    try {
      const engine = new PiEngine({ ...start.options, placement: "hetzner", transport: peer.transport() });
      return encodeReply(await engine.run(start.prompt, start.resume));
    } finally { active = false; }
  });
}
if (import.meta.main) serveWorker();
