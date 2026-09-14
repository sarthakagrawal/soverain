import { AeadId, CipherSuite, KdfId, KemId } from "hpke-js";
import { b64, canonical, demand, house, keyId, natural, record, text, unb64 } from "./protocol-codec.js";
import { certificate, deviceSign, deviceVerify, type DeviceProof, type DeviceSigner, type VerificationContext } from "./protocol-identity.js";

const suite = new CipherSuite({ kem: KemId.DhkemX25519HkdfSha256, kdf: KdfId.HkdfSha256, aead: AeadId.Aes256Gcm });
const bytes = (value: Uint8Array): ArrayBuffer => new Uint8Array(value).buffer;
export interface TransportIdentity { readonly publicKey: string; readonly privateKey: string; }
export interface ProtocolPeer { readonly schema: "trust-contact@1"; readonly house: string; readonly encryptionKey: string; readonly generation: number; readonly proof: DeviceProof; }
export interface KeyEnvelope { readonly enc: string; readonly body: string; }
export async function createTransportIdentity(): Promise<TransportIdentity> {
  const pair = await suite.kem.generateKeyPair(); return { publicKey: b64(new Uint8Array(await suite.kem.serializePublicKey(pair.publicKey))), privateKey: b64(new Uint8Array(await suite.kem.serializePrivateKey(pair.privateKey))) };
}
export function createPeer(signer: DeviceSigner, encryptionKey: string, generation: number, now: string): ProtocolPeer {
  demand(unb64(encryptionKey, 32).length === 32, "TRUST_ENCRYPTION_KEY");
  const body = { schema: "trust-contact@1" as const, house: keyId(signer.root), encryptionKey, generation: natural(generation) };
  return { ...body, proof: deviceSign(signer, "peer", body, now) };
}
/** {<The authenticated contact binds transport keys to the user's root and delegated device. Rebinding at an existing generation, or moving to an older device generation, is rejected. A supplied contact still requires explicit local fingerprint approval. ^contract ^peer-binding ^application-session>} */
export function verifyPeer(input: unknown, context: VerificationContext, previous?: ProtocolPeer): ProtocolPeer {
  const row = record(input, ["schema", "house", "encryptionKey", "generation", "proof"]); demand(row.schema === "trust-contact@1", "TRUST_SCHEMA");
  const body = { schema: "trust-contact@1" as const, house: house(row.house), encryptionKey: text(row.encryptionKey, 64), generation: natural(row.generation) };
  demand(!context.expectedIssuer || context.expectedIssuer === body.house, "TRUST_CONTACT_IDENTITY");
  demand(unb64(body.encryptionKey, 32).length === 32, "TRUST_ENCRYPTION_KEY");
  const verified = deviceVerify("peer", row.proof, { ...context, expectedIssuer: body.house });
  demand(canonical(verified.body) === canonical(body) && !["revoked", "expired", "not-yet-valid"].includes(verified.keyStatus), "TRUST_CONTACT_PROOF");
  const result: ProtocolPeer = { ...body, proof: row.proof as DeviceProof };
  if (previous) {
    demand(previous.house === body.house, "TRUST_CONTACT_IDENTITY");
    const old = certificate(previous.proof), next = verified.certificate;
    demand(next.generation > old.generation || (next.generation === old.generation && next.serial === old.serial && (body.generation > previous.generation || canonical(previous) === canonical(result))), "TRUST_CONTACT_ROLLBACK");
  }
  return result;
}
export async function wrapKey(recipient: string, publicKey: string, payload: Uint8Array): Promise<KeyEnvelope> {
  const context = Buffer.from(canonical({ protocol: "trust-bundle@1", recipient: house(recipient) }));
  const sender = await suite.createSenderContext({ recipientPublicKey: await suite.kem.deserializePublicKey(bytes(unb64(publicKey, 32))), info: bytes(context) });
  return { enc: b64(new Uint8Array(sender.enc)), body: b64(new Uint8Array(await sender.seal(bytes(payload), bytes(context)))) };
}
export async function unwrapKey(recipient: string, identity: TransportIdentity, input: unknown): Promise<Uint8Array> {
  const row = record(input, ["enc", "body"]), context = Buffer.from(canonical({ protocol: "trust-bundle@1", recipient: house(recipient) }));
  const receiver = await suite.createRecipientContext({ recipientKey: await suite.kem.deserializePrivateKey(bytes(unb64(identity.privateKey, 32))), enc: bytes(unb64(row.enc, 32)), info: bytes(context) });
  return new Uint8Array(await receiver.open(bytes(unb64(row.body, 8192)), bytes(context)));
}
