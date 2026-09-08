import { execFileSync } from "node:child_process";

/** {<Human terminal discovery uses LM Studio's local CLI inventory, which works with HTTP authentication enabled. It exposes only model metadata; the Pi engine receives no local command tool or controller credential. ^contract ^model-discovery>} */
export function localModelInventory(program = "lms") {
  const read = (command: "ls" | "ps") => {
    const result = JSON.parse(execFileSync(program, [command, "--json"], { encoding: "utf8", timeout: 15000, maxBuffer: 2_000_000, stdio: ["ignore", "pipe", "pipe"] }));
    if (!Array.isArray(result)) throw new Error("LM Studio inventory must be an array");
    return result as Record<string, unknown>[];
  };
  return { available: read("ls").map(model => ({ model: model["modelKey"], name: model["displayName"], format: model["format"], quantization: model["quantization"], contextLimit: model["maxContextLength"] })),
    loaded: read("ps").map(model => ({ model: model["modelKey"], identifier: model["identifier"], contextLength: model["contextLength"], status: model["status"] })) };
}
