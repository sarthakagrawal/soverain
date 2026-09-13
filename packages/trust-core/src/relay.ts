import { randomUUID } from "node:crypto";
import { signMessage, verifyMessage, publicHouse, type SignedEnvelope, type SigningIdentity } from "./identity.js";
import { type SealedMessage } from "./sealed-message.js";
import { type MeshExchange, type MeshNode, type PeerCard } from "./mesh-node.js";
import { publicOrigin } from "./names.js";
import { boundedJson } from "./http.js";
import { canonicalJson, houseId, identifier, instant, object, text, TrustError } from "./validation.js";

interface RelayDelivery { readonly id: string; readonly sender: string; readonly recipient: string; readonly expiresAt: string; readonly message: SealedMessage; readonly response: SealedMessage | null; }
export interface RelayState { readonly deliveries: readonly RelayDelivery[]; readonly replay: readonly { readonly issuer: string; readonly nonce: string; readonly expiresAt: string }[]; }
export interface RelayStore { load(): Promise<RelayState | null>; save(state: RelayState): Promise<void>; }
type Command = { readonly operation: "submit"; readonly id: string; readonly recipient: string; readonly message: SealedMessage } | { readonly operation: "collect" } | { readonly operation: "respond"; readonly id: string; readonly message: SealedMessage } | { readonly operation: "receive" | "acknowledge" | "discard"; readonly id: string };

function ciphertext(value: unknown, recipient: string): SealedMessage {
  const input = object(value, ["schema", "recipient", "enc", "body"]);
  if (input.schema !== "trust-hpke@1" || input.recipient !== recipient) throw new TrustError("TRUST_RELAY_MESSAGE_INVALID");
  for (const [field, size] of [["enc", 32], ["body", null]] as const) { const encoded = text(input[field], 12_000_000), bytes = Buffer.from(encoded, "base64"); if (bytes.toString("base64") !== encoded || (size !== null && bytes.length !== size) || (field === "body" && bytes.length < 16)) throw new TrustError("TRUST_RELAY_MESSAGE_INVALID"); }
  return structuredClone(input) as unknown as SealedMessage;
}

/** {<An invitation-configured relay stores bounded, expiring HPKE ciphertext and routing metadata only. Every mailbox action is signed, audience-bound and replay-checked. It cannot decrypt, query a catalog or authorize knowledge disclosure. ^invariant ^outbound-rendezvous>} */
export class MeshRelay {
  #state: RelayState = { deliveries: [], replay: [] };
  #tail: Promise<unknown> = Promise.resolve();
  #clients: ReadonlyMap<string, string>;
  constructor(readonly identity: SigningIdentity, clients: readonly { readonly house: string; readonly signingKey: string }[], private readonly store: RelayStore, private readonly now = () => new Date().toISOString()) {
    this.#clients = new Map(clients.map(client => { if (publicHouse(client.signingKey) !== houseId(client.house)) throw new TrustError("TRUST_RELAY_CLIENT_INVALID"); return [client.house, client.signingKey]; }));
  }
  async restore(): Promise<void> {
    const state = await this.store.load(); if (!state) return;
    object(state, ["deliveries", "replay"]);
    if (!Array.isArray(state.deliveries) || state.deliveries.length > 512 || !Array.isArray(state.replay) || state.replay.length > 50_000 || Buffer.byteLength(canonicalJson(state.deliveries)) > 64_000_000) throw new TrustError("TRUST_RELAY_STATE_INVALID");
    const ids = new Set<string>(), nonces = new Set<string>();
    for (const delivery of state.deliveries) {
      object(delivery, ["id", "sender", "recipient", "expiresAt", "message", "response"]);
      const id = identifier(delivery.id); if (ids.has(id)) throw new TrustError("TRUST_RELAY_STATE_INVALID"); ids.add(id);
      houseId(delivery.sender); instant(delivery.expiresAt); ciphertext(delivery.message, houseId(delivery.recipient));
      if (delivery.response !== null) ciphertext(delivery.response, delivery.sender);
    }
    for (const entry of state.replay) {
      object(entry, ["issuer", "nonce", "expiresAt"]); houseId(entry.issuer); identifier(entry.nonce); instant(entry.expiresAt);
      const key = `${entry.issuer}:${entry.nonce}`; if (nonces.has(key)) throw new TrustError("TRUST_RELAY_STATE_INVALID"); nonces.add(key);
    }
    this.#state = structuredClone(state);
  }
  async receive(envelope: SignedEnvelope): Promise<SignedEnvelope> {
    const result = this.#tail.then(async () => {
      const hint = JSON.parse(Buffer.from(text(envelope.payload, 12_000_000), "base64").toString()), key = this.#clients.get(houseId(hint.issuer));
      if (!key) throw new TrustError("TRUST_RELAY_UNAVAILABLE");
      const now = this.now(), replay = this.#state.replay.filter(entry => Date.parse(entry.expiresAt) > Date.parse(now)), deliveries = this.#state.deliveries.filter(delivery => Date.parse(delivery.expiresAt) > Date.parse(now));
      const message = verifyMessage(envelope, key, this.identity.house, now, { consume: (issuer, nonce, expiresAt) => { if (replay.some(entry => entry.issuer === issuer && entry.nonce === nonce)) return false; if (replay.length >= 50_000) throw new TrustError("TRUST_RELAY_BUSY"); replay.push({ issuer, nonce, expiresAt }); return true; } });
      if (message.kind !== "relay" || Date.parse(message.expiresAt) - Date.parse(now) > 60_000) throw new TrustError("TRUST_RELAY_REQUEST_INVALID");
      const consumed = { deliveries: [...deliveries], replay };
      await this.store.save(consumed); this.#state = consumed;
      const command = message.body as Command; let value: unknown;
      switch (command.operation) {
        case "submit": {
          object(command, ["operation", "id", "recipient", "message"]); const id = identifier(command.id), recipient = houseId(command.recipient);
          if (!this.#clients.has(recipient) || deliveries.some(delivery => delivery.id === id) || deliveries.length >= 512 || deliveries.filter(delivery => delivery.sender === message.issuer || delivery.recipient === recipient).length >= 64) throw new TrustError("TRUST_RELAY_UNAVAILABLE");
          const delivery = { id, sender: message.issuer, recipient, expiresAt: message.expiresAt, message: ciphertext(command.message, recipient), response: null };
          if (Buffer.byteLength(canonicalJson(deliveries)) + Buffer.byteLength(canonicalJson(delivery)) > 64_000_000) throw new TrustError("TRUST_RELAY_BUSY");
          deliveries.push(delivery); value = { accepted: id }; break;
        }
        case "collect": object(command, ["operation"]); value = deliveries.filter(delivery => delivery.recipient === message.issuer && !delivery.response).slice(0, 1); break;
        case "respond": {
          object(command, ["operation", "id", "message"]); const index = deliveries.findIndex(delivery => delivery.id === identifier(command.id) && delivery.recipient === message.issuer), delivery = deliveries[index];
          if (!delivery) throw new TrustError("TRUST_RELAY_UNAVAILABLE");
          const response = ciphertext(command.message, delivery.sender);
          if (delivery.response && canonicalJson(delivery.response) !== canonicalJson(response)) throw new TrustError("TRUST_RELAY_RESPONSE_CHANGED");
          deliveries[index] = { ...delivery, response }; value = { stored: true }; break;
        }
        case "discard": {
          object(command, ["operation", "id"]); const index = deliveries.findIndex(delivery => delivery.id === identifier(command.id) && delivery.recipient === message.issuer);
          if (index < 0) throw new TrustError("TRUST_RELAY_UNAVAILABLE"); deliveries.splice(index, 1); value = { discarded: true }; break;
        }
        case "receive": case "acknowledge": {
          object(command, ["operation", "id"]); const index = deliveries.findIndex(delivery => delivery.id === identifier(command.id) && delivery.sender === message.issuer), delivery = deliveries[index];
          if (!delivery) throw new TrustError("TRUST_RELAY_UNAVAILABLE");
          value = { status: delivery.response ? "complete" : "pending", response: delivery.response };
          if (command.operation === "acknowledge") { if (!delivery.response) throw new TrustError("TRUST_RELAY_PENDING"); deliveries.splice(index, 1); } break;
        }
        default: throw new TrustError("TRUST_RELAY_REQUEST_INVALID");
      }
      if (Buffer.byteLength(canonicalJson(deliveries)) > 64_000_000) throw new TrustError("TRUST_RELAY_BUSY");
      const next = { deliveries, replay }; await this.store.save(next); this.#state = next;
      return signMessage(this.identity, { audience: message.issuer, issuedAt: now, expiresAt: message.expiresAt, kind: "relay-response", body: { request: message.nonce, value } });
    }); this.#tail = result.catch(() => {}); return result;
  }
  handler(origin: string): (request: Request) => Promise<Response> {
    const expected = publicOrigin(origin);
    return async request => {
      const url = new URL(request.url), headers = { "Content-Type": "application/json", "Cache-Control": "no-store" };
      if (url.origin !== expected || url.pathname !== "/mesh/v1/relay" || url.search || request.method !== "POST" || request.headers.has("origin")) return new Response(null, { status: 404, headers });
      try { return new Response(canonicalJson(await this.receive(await boundedJson(request, 24_000_000) as SignedEnvelope)), { headers }); }
      catch { return new Response('{"error":"TRUST_RELAY_UNAVAILABLE"}', { status: 403, headers }); }
    };
  }
}

export interface RelayEndpoint { readonly origin: string; readonly signingKey: string; }
export interface RelayOutbox { load(): Promise<readonly { readonly id: string; readonly message: SealedMessage; readonly expiresAt: string }[]>; save(entries: readonly { readonly id: string; readonly message: SealedMessage; readonly expiresAt: string }[]): Promise<void>; }
export function relayClient(identity: SigningIdentity, endpoint: RelayEndpoint, fetcher: typeof fetch = fetch, now = () => new Date().toISOString()) {
  const origin = publicOrigin(endpoint.origin), audience = publicHouse(endpoint.signingKey);
  const command = async (body: Command, signal?: AbortSignal): Promise<unknown> => {
    const issuedAt = now(), envelope = signMessage(identity, { audience, issuedAt, expiresAt: new Date(Date.parse(issuedAt) + 60_000).toISOString(), kind: "relay", body });
    const response = await fetcher(new URL("/mesh/v1/relay", origin), { method: "POST", body: canonicalJson(envelope), headers: { "Content-Type": "application/json" }, credentials: "omit", redirect: "error", referrerPolicy: "no-referrer", signal: signal ?? AbortSignal.timeout(30_000) });
    if (!response.ok) throw new TrustError("TRUST_RELAY_UNAVAILABLE");
    const reply = verifyMessage(await boundedJson(new Request("https://relay-response.invalid", { method: "POST", headers: response.headers, body: response.body, duplex: "half" } as RequestInit), 24_000_000), endpoint.signingKey, identity.house, now());
    const result = object(reply.body, ["request", "value"]), nonce = JSON.parse(Buffer.from(envelope.payload, "base64").toString()).nonce;
    if (reply.kind !== "relay-response" || result.request !== nonce) throw new TrustError("TRUST_RELAY_RESPONSE_INVALID");
    return result.value;
  };
  const delay = (signal: AbortSignal) => new Promise<void>((resolve, reject) => {
    signal.throwIfAborted(); const aborted = () => { clearTimeout(timer); reject(signal.reason); }, timer = setTimeout(() => { signal.removeEventListener("abort", aborted); resolve(); }, 500); signal.addEventListener("abort", aborted, { once: true });
  });
  return {
    transport: { async exchange(peer: PeerCard, message: SealedMessage, signal?: AbortSignal): Promise<SealedMessage> {
      const lifetime = AbortSignal.any([signal ?? new AbortController().signal, AbortSignal.timeout(55_000)]), id = randomUUID();
      await command({ operation: "submit", id, recipient: peer.house, message }, lifetime);
      for (;;) {
        const result = object(await command({ operation: "receive", id }, lifetime), ["status", "response"]);
        if (result.status === "complete") { const response = ciphertext(result.response, identity.house); await command({ operation: "acknowledge", id }, lifetime); return response; }
        if (result.status !== "pending") throw new TrustError("TRUST_RELAY_RESPONSE_INVALID"); await delay(lifetime);
      }
    } } satisfies MeshExchange,
    async serve(node: MeshNode, outbox: RelayOutbox, signal: AbortSignal, status: (error: string | null) => void): Promise<void> {
      let pending = [...await outbox.load()];
      while (!signal.aborted) {
        try {
          pending = pending.filter(item => Date.parse(item.expiresAt) > Date.parse(now())); await outbox.save(pending);
          if (!pending.length) {
            const input = await command({ operation: "collect" }, signal); if (!Array.isArray(input) || input.length > 1) throw new TrustError("TRUST_RELAY_RESPONSE_INVALID");
            for (const value of input) { const delivery = object(value, ["id", "sender", "recipient", "expiresAt", "message", "response"]); if (delivery.recipient !== identity.house) throw new TrustError("TRUST_RELAY_RECIPIENT_INVALID"); try { pending.push({ id: identifier(delivery.id), message: await node.receive(ciphertext(delivery.message, identity.house)), expiresAt: String(delivery.expiresAt) }); } catch { await command({ operation: "discard", id: identifier(delivery.id) }, signal); } }
            if (pending.length) await outbox.save(pending);
          }
          for (const item of [...pending]) { await command({ operation: "respond", id: item.id, message: item.message }, signal); pending = pending.filter(entry => entry.id !== item.id); await outbox.save(pending); }
          status(null);
        } catch (error) { status(error instanceof Error ? error.message : "TRUST_RELAY_UNAVAILABLE"); }
        if (!signal.aborted) await delay(signal).catch(() => {});
      }
    },
  };
}
