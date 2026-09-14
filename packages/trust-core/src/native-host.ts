import { realpath, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { NativeMeshService } from "./native-service.js";
import { EncryptedLocalState } from "./local-state.js";
import { localDiskInventory, isLocalPlaceholder } from "./disks.js";
import type { MeshBrowserRequest } from "./browser-api.js";
import type { MeshWillAdapter } from "./will-view.js";
import { ReleasedArtifactStore } from "./public-store.js";

async function* boundedFrames(input: NodeJS.ReadableStream): AsyncGenerator<string> {
  let pending = Buffer.alloc(0);
  for await (const value of input) {
    const chunk = Buffer.isBuffer(value) ? value : Buffer.from(value); let start = 0;
    while (start < chunk.length) {
      const newline = chunk.indexOf(10, start), end = newline < 0 ? chunk.length : newline;
      if (pending.length + end - start > 16_000_000) throw new Error("TRUST_NATIVE_MESSAGE_TOO_LARGE");
      pending = Buffer.concat([pending, chunk.subarray(start, end)]);
      if (newline >= 0) { yield new TextDecoder("utf-8", { fatal: true }).decode(pending); pending = Buffer.alloc(0); }
      start = end + 1;
    }
  }
  if (pending.length) throw new Error("TRUST_NATIVE_INCOMPLETE_FRAME");
}

/** {<The canonical host speaks only over inherited standard streams to privileged browser chrome. Keys never appear in URLs, process arguments, web content, or a listening local HTTP socket. The first frame binds the profile and OS-keystore key. ^contract ^native-broker>} */
export async function runNativeMeshHost(hueSource: string, willAdapter?: MeshWillAdapter, openWillAdapter?: (path: string) => MeshWillAdapter): Promise<void> {
  let service: NativeMeshService | null = null;
  let state: EncryptedLocalState | null = null;
  try { for await (const line of boundedFrames(process.stdin)) {
    let id: unknown = null;
    try {
      if (Buffer.byteLength(line) > 16_000_000) throw new Error("TRUST_NATIVE_MESSAGE_TOO_LARGE");
      const frame = JSON.parse(line); id = frame.id;
      if (typeof id !== "string" || id.length > 128) throw new Error("TRUST_NATIVE_ID_INVALID");
      if (!service) {
        if (frame.method !== "initialize" || typeof frame.directory !== "string" || typeof frame.key !== "string" || typeof frame.private !== "boolean") throw new Error("TRUST_NATIVE_INITIALIZATION_REQUIRED");
        const key = Buffer.from(frame.key, "base64"); if (key.length !== 32) throw new Error("TRUST_NATIVE_KEY_INVALID");
        const directory = await realpath(frame.directory);
        state = frame.private ? null : new EncryptedLocalState(directory, key);
        const publicDirectory = join(directory, "public-artifacts");
        if (!frame.private) await mkdir(publicDirectory, { recursive: true, mode: 0o700 });
        service = await NativeMeshService.create({ state, key, disks: localDiskInventory, unavailableFile: isLocalPlaceholder, hueSource, ...(frame.private ? {} : { publications: new ReleasedArtifactStore(publicDirectory, true) }), ...(willAdapter ? { willAdapter } : {}), ...(openWillAdapter ? { openWillAdapter } : {}) }); key.fill(0);
        process.stdout.write(JSON.stringify({ id, ok: true, value: await service.handle({ method: "settings" }) }) + "\n");
      } else process.stdout.write(JSON.stringify({ id, ok: true, value: await service.handle(frame.request as MeshBrowserRequest) }) + "\n");
    } catch (error) { process.stdout.write(JSON.stringify({ id, ok: false, error: error instanceof Error ? error.message : "TRUST_NATIVE_FAILURE" }) + "\n"); }
  } } finally { await service?.close(); state?.close(); }
}
