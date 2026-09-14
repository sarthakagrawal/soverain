import sodium from "libsodium-wrappers";
import { createHash, randomUUID } from "node:crypto";
import { b64, canonical, CONTROL_LIMIT, demand, digest, hash, house, identifier, list, natural, parseCanonical, record, unb64 } from "./protocol-codec.js";
import { keyId } from "./protocol-codec.js";
import { type VerificationContext } from "./protocol-identity.js";
import { wrapKey, unwrapKey, type ProtocolPeer, type TransportIdentity } from "./protocol-peer.js";
import { grantId, releaseId, verifyGrant, verifyRelease, type ClaimsVerifier, type GrantContext, type ReleaseFile, type ReleaseVerification, type SignedGrant, type SignedRelease } from "./protocol-release.js";

import { verifyQueryResponse, type QueryResponse } from "./protocol-query.js";

export type ByteStream = AsyncIterable<Uint8Array>;
export const FILE_CHUNK_SIZE = 1_048_576;
const MAGIC = Buffer.from("TRUSTB1\n");
export interface TransferMetadata { readonly schema: "trust-transfer@1"; readonly release: SignedRelease; readonly grant: SignedGrant; readonly parents: readonly SignedGrant[]; readonly query?: QueryResponse; }
export interface TransferSink { begin(metadata: TransferMetadata): Promise<void>; write(file: ReleaseFile, bytes: Uint8Array): Promise<void>; commit(verification: ReleaseVerification): Promise<void>; abort(): Promise<void>; }
export const sodiumReady = async () => { await sodium.ready; return sodium; };
type StreamState = ReturnType<typeof sodium.crypto_secretstream_xchacha20poly1305_init_pull>;
/** {<Pinned libsodium-wrappers 0.8.4 returns a numeric WASM allocation although its generated declaration calls it StateAddress, and exposes no wrapper free function. Clear the native reported state size before freeing that allocation. This compatibility adapter is version-pinned and tested. ^hazard ^dependency-contract>} */
function destroyState(state: StreamState): void {
  const pointer: unknown = state;
  const native = (sodium as unknown as { libsodium: { HEAPU8: Uint8Array; _free(address: number): void; _crypto_secretstream_xchacha20poly1305_statebytes(): number } }).libsodium;
  demand(typeof pointer === "number" && Number.isSafeInteger(pointer) && pointer > 0, "TRUST_SODIUM_STATE");
  const size = native._crypto_secretstream_xchacha20poly1305_statebytes(); native.HEAPU8.fill(0, pointer, pointer + size); native._free(pointer);
}
function frame(value: Uint8Array): Buffer { const size = Buffer.alloc(4); size.writeUInt32BE(value.byteLength); return Buffer.concat([size, value]); }
export async function localEncryptWriter(key: Uint8Array, write: (bytes: Uint8Array) => Promise<void>): Promise<{ push(bytes: Uint8Array): Promise<void>; finish(): Promise<void>; abort(): void }> {
  const s = await sodiumReady(), stream = s.crypto_secretstream_xchacha20poly1305_init_push(key); let sequence = 0, closed = false;
  try { await write(stream.header); } catch (error) { destroyState(stream.state); throw error; }
  return {
    async push(bytes) { demand(!closed && bytes.length <= FILE_CHUNK_SIZE, "TRUST_LOCAL_WRITER"); await write(frame(s.crypto_secretstream_xchacha20poly1305_push(stream.state, bytes, Buffer.from(String(sequence++)), s.crypto_secretstream_xchacha20poly1305_TAG_MESSAGE))); },
    async finish() { demand(!closed, "TRUST_LOCAL_WRITER"); closed = true; try { await write(frame(s.crypto_secretstream_xchacha20poly1305_push(stream.state, new Uint8Array(), Buffer.from(String(sequence)), s.crypto_secretstream_xchacha20poly1305_TAG_FINAL))); } finally { destroyState(stream.state); } },
    abort() { if (!closed) { closed = true; destroyState(stream.state); } },
  };
}

export class StreamReader {
  readonly #iterator: AsyncIterator<Uint8Array>; #current: Buffer = Buffer.alloc(0); #offset = 0; #done = false;
  constructor(source: ByteStream) { this.#iterator = source[Symbol.asyncIterator](); }
  async read(size: number, eof = false): Promise<Buffer | null> {
    demand(Number.isSafeInteger(size) && size >= 0 && size <= FILE_CHUNK_SIZE + CONTROL_LIMIT + 1024, "TRUST_FRAME_SIZE");
    const output = Buffer.alloc(size); let offset = 0;
    while (offset < size) {
      if (this.#offset === this.#current.length) {
        if (this.#done) { if (eof && offset === 0) return null; throw new Error("TRUST_STREAM_TRUNCATED"); }
        const next = await this.#iterator.next(); this.#done = Boolean(next.done);
        if (next.done) continue;
        demand(next.value instanceof Uint8Array, "TRUST_STREAM_BYTES"); this.#current = Buffer.from(next.value.buffer, next.value.byteOffset, next.value.byteLength); this.#offset = 0;
        if (!this.#current.length) continue;
      }
      const count = Math.min(size - offset, this.#current.length - this.#offset);
      this.#current.copy(output, offset, this.#offset, this.#offset + count); offset += count; this.#offset += count;
    }
    return output;
  }
  async frame(maximum: number): Promise<Buffer> { const header = await this.read(4); const size = header!.readUInt32BE(); demand(size > 0 && size <= maximum, "TRUST_FRAME_SIZE"); return (await this.read(size))!; }
  async finish(): Promise<void> { demand(await this.read(1, true) === null, "TRUST_STREAM_TRAILING"); }
  async close(): Promise<void> { await this.#iterator.return?.(); }
}
export async function* chunks(source: ByteStream): AsyncGenerator<Buffer> {
  let pending = Buffer.alloc(FILE_CHUNK_SIZE), length = 0;
  for await (const value of source) {
    demand(value instanceof Uint8Array, "TRUST_STREAM_BYTES"); let offset = 0;
    while (offset < value.length) {
      const count = Math.min(FILE_CHUNK_SIZE - length, value.length - offset); pending.set(value.subarray(offset, offset + count), length); length += count; offset += count;
      if (length === FILE_CHUNK_SIZE) { yield pending; pending = Buffer.alloc(FILE_CHUNK_SIZE); length = 0; }
    }
  }
  if (length) yield pending.subarray(0, length);
}
/** {<The wire stores a bounded encrypted manifest followed by fixed-size authenticated file chunks and one mandatory final record. File order, byte counts, digests, transfer identity, and record positions are checked. No received file becomes committed until the entire stream verifies. ^contract ^streaming-file ^atomic-receive>} */
export async function* sealTransfer(metadata: TransferMetadata, recipient: ProtocolPeer, source: (file: ReleaseFile) => ByteStream): AsyncGenerator<Buffer> {
  const s = await sodiumReady();
  demand(metadata.grant.terms.recipient === recipient.house && (metadata.grant.terms.mode === "snapshot" ? metadata.query === undefined : metadata.query !== undefined) && metadata.grant.terms.release === releaseId(metadata.release), "TRUST_TRANSFER_GRANT");
  const key = s.crypto_secretstream_xchacha20poly1305_keygen(), transfer = randomUUID(), stream = s.crypto_secretstream_xchacha20poly1305_init_push(key);
  let sequence = 0;
  const aad = () => Buffer.from(canonical({ transfer, sequence: sequence++ }));
  try {
    const wrapped = await wrapKey(recipient.house, recipient.encryptionKey, Buffer.from(canonical({ key: b64(key), transfer, release: releaseId(metadata.release), grant: grantId(metadata.grant) })));
    yield MAGIC; yield frame(Buffer.from(canonical({ schema: "trust-bundle@1", recipient: recipient.house, wrapped, header: b64(stream.header) })));
    yield frame(s.crypto_secretstream_xchacha20poly1305_push(stream.state, Buffer.from(canonical(metadata)), aad(), s.crypto_secretstream_xchacha20poly1305_TAG_MESSAGE));
    for (const file of metadata.release.manifest.files) {
      const digest = createHash("sha256"); let size = 0;
      for await (const bytes of chunks(source(file))) { size += bytes.length; demand(size <= file.size, "TRUST_FILE_SIZE"); digest.update(bytes); yield frame(s.crypto_secretstream_xchacha20poly1305_push(stream.state, bytes, aad(), s.crypto_secretstream_xchacha20poly1305_TAG_MESSAGE)); }
      demand(size === file.size && digest.digest("hex") === file.digest, "TRUST_FILE_DIGEST");
    }
    yield frame(s.crypto_secretstream_xchacha20poly1305_push(stream.state, new Uint8Array(), aad(), s.crypto_secretstream_xchacha20poly1305_TAG_FINAL));
  } finally { key.fill(0); destroyState(stream.state); }
}
export async function openTransfer(source: ByteStream, recipient: string, identity: TransportIdentity, context: VerificationContext & { readonly revoked?: ReadonlySet<string>; readonly expectedQuery?: string }, sink: TransferSink, claimsVerifier?: ClaimsVerifier): Promise<{ metadata: TransferMetadata; verification: ReleaseVerification }> {
  const reader = new StreamReader(source), s = await sodiumReady(); let state: StreamState | undefined; let key: Buffer | undefined;
  try {
    demand((await reader.read(MAGIC.length))!.equals(MAGIC), "TRUST_BUNDLE_MAGIC");
    const header = record(parseCanonical(await reader.frame(CONTROL_LIMIT)), ["schema", "recipient", "wrapped", "header"]);
    demand(header.schema === "trust-bundle@1" && header.recipient === house(recipient), "TRUST_BUNDLE_RECIPIENT");
    const secret = record(parseCanonical(await unwrapKey(recipient, identity, header.wrapped)), ["key", "transfer", "release", "grant"]);
    key = unb64(secret.key, 32); demand(key.length === 32, "TRUST_BUNDLE_KEY"); const transfer = identifier(secret.transfer);
    const streamHeader = unb64(header.header, s.crypto_secretstream_xchacha20poly1305_HEADERBYTES); demand(streamHeader.length === s.crypto_secretstream_xchacha20poly1305_HEADERBYTES, "TRUST_STREAM_HEADER");
    state = s.crypto_secretstream_xchacha20poly1305_init_pull(streamHeader, key); let sequence = 0;
    async function pull(maximum: number, final = false): Promise<Uint8Array> {
      const opened = s.crypto_secretstream_xchacha20poly1305_pull(state!, await reader.frame(maximum + s.crypto_secretstream_xchacha20poly1305_ABYTES), Buffer.from(canonical({ transfer, sequence: sequence++ })));
      demand(opened !== false && opened.tag === (final ? s.crypto_secretstream_xchacha20poly1305_TAG_FINAL : s.crypto_secretstream_xchacha20poly1305_TAG_MESSAGE), "TRUST_STREAM_AUTHENTICATION"); return opened.message;
    }
    const row = record(parseCanonical(await pull(CONTROL_LIMIT)), ["schema", "release", "grant", "parents"], ["query"]); demand(row.schema === "trust-transfer@1", "TRUST_SCHEMA");
    const checked = verifyRelease(row.release, context, claimsVerifier), parents = list(row.parents, 16) as unknown as SignedGrant[];
    const parentMap = new Map(parents.map(parent => [grantId(parent), parent])); demand(parentMap.size === parents.length, "TRUST_DUPLICATE");
    const grant = verifyGrant(row.grant, { ...context, release: checked.artifact, recipient, parents: parentMap });
    demand(digest(secret.release) === checked.verification.release && digest(secret.grant) === grantId(grant), "TRUST_TRANSFER_BINDING");
    const offer = { release: checked.artifact, grant, parents };
    demand(grant.terms.mode === "snapshot" ? row.query === undefined && context.expectedQuery === undefined : row.query !== undefined && context.expectedQuery !== undefined, "TRUST_TRANSFER_MODE");
    const query = row.query === undefined ? undefined : verifyQueryResponse(row.query, offer, context, context.expectedQuery!);
    const metadata: TransferMetadata = { schema: "trust-transfer@1", ...offer, ...(query ? { query } : {}) };
    await sink.begin(metadata);
    for (const file of metadata.release.manifest.files) {
      const hashState = createHash("sha256"); let remaining = file.size;
      while (remaining) { const bytes = await pull(FILE_CHUNK_SIZE); demand(bytes.length === Math.min(FILE_CHUNK_SIZE, remaining), "TRUST_FILE_SIZE"); hashState.update(bytes); await sink.write(file, bytes); remaining -= bytes.length; }
      demand(hashState.digest("hex") === file.digest, "TRUST_FILE_DIGEST");
    }
    demand((await pull(0, true)).length === 0, "TRUST_STREAM_FINAL"); await reader.finish();
    const verification: ReleaseVerification = { ...checked.verification, content: "verified" }; await sink.commit(verification); return { metadata, verification };
  } catch (error) { await sink.abort(); throw error; }
  finally { if (state !== undefined) destroyState(state); key?.fill(0); await reader.close(); }
}
export async function* encryptLocal(source: ByteStream, key: Uint8Array): AsyncGenerator<Buffer> {
  const s = await sodiumReady(), stream = s.crypto_secretstream_xchacha20poly1305_init_push(key); let sequence = 0;
  try { yield Buffer.from(stream.header); for await (const chunk of chunks(source)) yield frame(s.crypto_secretstream_xchacha20poly1305_push(stream.state, chunk, Buffer.from(String(sequence++)), s.crypto_secretstream_xchacha20poly1305_TAG_MESSAGE)); yield frame(s.crypto_secretstream_xchacha20poly1305_push(stream.state, new Uint8Array(), Buffer.from(String(sequence)), s.crypto_secretstream_xchacha20poly1305_TAG_FINAL)); }
  finally { destroyState(stream.state); }
}
export async function* decryptLocal(source: ByteStream, key: Uint8Array): AsyncGenerator<Buffer> {
  const s = await sodiumReady(), reader = new StreamReader(source); let state: StreamState | undefined;
  try {
    state = s.crypto_secretstream_xchacha20poly1305_init_pull((await reader.read(s.crypto_secretstream_xchacha20poly1305_HEADERBYTES))!, key); let sequence = 0;
    while (true) {
      const result = s.crypto_secretstream_xchacha20poly1305_pull(state, await reader.frame(FILE_CHUNK_SIZE + s.crypto_secretstream_xchacha20poly1305_ABYTES), Buffer.from(String(sequence++)));
      demand(result !== false, "TRUST_LOCAL_AUTHENTICATION");
      if (result.tag === s.crypto_secretstream_xchacha20poly1305_TAG_FINAL) { demand(result.message.length === 0, "TRUST_STREAM_FINAL"); await reader.finish(); return; }
      demand(result.tag === s.crypto_secretstream_xchacha20poly1305_TAG_MESSAGE, "TRUST_STREAM_TAG"); yield Buffer.from(result.message);
    }
  } finally { if (state !== undefined) destroyState(state); await reader.close(); }
}
