import { randomUUID } from "node:crypto";
import type { Readable, Writable } from "node:stream";
import { renown, payload } from "./renown.js";
import { frame, unframe, decodeReply, encodeCall, type Call, type ControllerTransport, type Reply } from "./protocol.js";

const limit = 8 * 1024 * 1024;
export class RenownRpc {
  private readonly pending = new Map<string, { resolve: (value: string) => void; reject: (error: Error) => void; timeout: ReturnType<typeof setTimeout> }>();
  private buffer = Buffer.alloc(0);
  private closed: Error | undefined;
  private inbound = 0;
  constructor(private readonly input: Readable, private readonly output: Writable, private readonly handler?: (document: string) => Promise<string>) {
    input.on("data", this.receive);
    input.once("end", () => this.close(new Error("controller transport closed")));
    input.once("error", error => this.close(error)); output.once("error", error => this.close(error));
  }
  /** {<Framing is bounded before parsing, including unterminated hostile input. Responses and nested requests remain independently routable during a native loop. ^invariant ^transport>} */
  private readonly receive = (chunk: Buffer | string): void => {
    if (this.closed) return;
    this.buffer = Buffer.concat([this.buffer, typeof chunk === "string" ? Buffer.from(chunk) : chunk]);
    let end: number;
    while ((end = this.buffer.indexOf(10)) >= 0) {
      if (end > limit) { this.close(new Error("RPC frame too large")); return; }
      const line = this.buffer.subarray(0, end).toString("utf8"); this.buffer = this.buffer.subarray(end + 1);
      void this.dispatch(line).catch(error => this.close(error instanceof Error ? error : new Error(String(error))));
    }
    if (this.buffer.length > limit) this.close(new Error("RPC frame too large"));
  };
  private async dispatch(line: string): Promise<void> {
    const packet = payload<{ id: string; kind: "request" | "response"; document: string }>(unframe(line), ["rpc"]);
    if (!packet || !/^[a-f0-9-]{36}$/.test(packet.id) || !["request", "response"].includes(packet.kind) || typeof packet.document !== "string") throw new Error("invalid RPC packet");
    if (packet.kind === "response") {
      const slot = this.pending.get(packet.id);
      if (!slot) throw new Error("unexpected RPC response");
      this.pending.delete(packet.id); clearTimeout(slot.timeout); slot.resolve(packet.document);
    } else {
      if (!this.handler || this.inbound >= 64) throw new Error("RPC request refused");
      this.inbound++;
      try { await this.send(packet.id, "response", await this.handler(packet.document)); }
      finally { this.inbound--; }
    }
  }
  private send(id: string, kind: "request" | "response", document: string): Promise<void> {
    if (this.closed) return Promise.reject(this.closed);
    const packet = frame(renown("This frame transports one complete Renown request or response.", ["rpc"], { id, kind, document }));
    if (Buffer.byteLength(packet) > limit) return Promise.reject(new Error("RPC frame too large"));
    return new Promise((resolve, reject) => this.output.write(packet, error => error ? reject(error) : resolve()));
  }
  request(document: string): Promise<string> {
    if (this.closed || this.pending.size >= 64) return Promise.reject(this.closed ?? new Error("too many pending requests"));
    const id = randomUUID();
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => { this.pending.delete(id); reject(new Error("controller request timed out; delivery may remain pending")); }, 900000);
      this.pending.set(id, { resolve, reject, timeout });
      void this.send(id, "request", document).catch(error => { clearTimeout(timeout); this.pending.delete(id); reject(error); });
    });
  }
  transport(): ControllerTransport { return { call: async (call: Call): Promise<Reply> => decodeReply(await this.request(encodeCall(call))) }; }
  close(error = new Error("RPC closed")): void {
    if (this.closed) return;
    this.closed = error;
    for (const slot of this.pending.values()) { clearTimeout(slot.timeout); slot.reject(error); }
    this.pending.clear(); this.buffer = Buffer.alloc(0); this.input.off("data", this.receive);
  }
}
