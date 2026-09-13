export interface TrustRequest { readonly schema: "trust-local-request@1"; readonly id: string; readonly method: string; readonly params: Record<string, unknown>; }
export type TrustExchange = (request: TrustRequest) => Promise<unknown>;
/** {<This browser-safe client has no file, signer, or network authority of its own. The host supplies a private exchange bound to an already approved application session. Untrusted webpages cannot create that session through a protocol request. ^contract ^integration ^application-session>} */
export class TrustClient {
  constructor(private readonly exchange: TrustExchange) {}
  async call<T = unknown>(method: string, params: Record<string, unknown> = {}): Promise<T> {
    const request: TrustRequest = { schema: "trust-local-request@1", id: globalThis.crypto.randomUUID(), method, params };
    const response = await this.exchange(request);
    if (!response || typeof response !== "object") throw new Error("TRUST_CLIENT_RESPONSE");
    const row = response as Record<string, unknown>;
    if (row.schema !== "trust-local-reply@1" || row.id !== request.id || typeof row.ok !== "boolean") throw new Error("TRUST_CLIENT_RESPONSE");
    if (!row.ok) { const error = row.error as { code?: unknown } | undefined; throw new Error(typeof error?.code === "string" && /^TRUST_[A-Z0-9_]+$/.test(error.code) ? error.code : "TRUST_CLIENT_FAILURE"); }
    return row.value as T;
  }
}
