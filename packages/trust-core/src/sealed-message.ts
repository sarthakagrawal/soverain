import { AeadId, CipherSuite, KdfId, KemId } from "hpke-js";
import { canonicalJson, houseId, object, text, TrustError } from "./validation.js";

const suite = new CipherSuite({ kem: KemId.DhkemX25519HkdfSha256, kdf: KdfId.HkdfSha256, aead: AeadId.Aes256Gcm });
const encode = (value: ArrayBuffer) => Buffer.from(value).toString("base64");
function decode(value: unknown): ArrayBuffer {
  const input = text(value, 16_000_000), data = Buffer.from(input, "base64");
  if (data.toString("base64") !== input) throw new TrustError("TRUST_HPKE_ENCODING_INVALID");
  return new Uint8Array(data).buffer;
}
export interface EncryptionIdentity { readonly publicKey: string; readonly privateKey: string; }
export interface SealedMessage { readonly schema: "trust-hpke@1"; readonly recipient: string; readonly enc: string; readonly body: string; }
export async function createEncryptionIdentity(): Promise<EncryptionIdentity> {
  const pair = await suite.kem.generateKeyPair();
  return Object.freeze({ publicKey: encode(await suite.kem.serializePublicKey(pair.publicKey)), privateKey: encode(await suite.kem.serializePrivateKey(pair.privateKey)) });
}
const context = (recipient: string) => new TextEncoder().encode(canonicalJson({ protocol: "trust-hpke@1", recipient: houseId(recipient) }));
export async function sealMessage(recipient: string, pinnedEncryptionKey: string, payload: Uint8Array): Promise<SealedMessage> {
  if (payload.byteLength > 8_000_000) throw new TrustError("TRUST_MESSAGE_TOO_LARGE");
  const sender = await suite.createSenderContext({ recipientPublicKey: await suite.kem.deserializePublicKey(decode(pinnedEncryptionKey)), info: context(recipient) });
  return Object.freeze({ schema: "trust-hpke@1", recipient, enc: encode(sender.enc), body: encode(await sender.seal(new Uint8Array(payload).buffer, context(recipient))) });
}
/** {<Relay storage receives only HPKE ciphertext. Decryption does not authenticate the sender; callers must verify the contained DSSE envelope before interpreting it. Encryption keys are distinct from signing keys. ^contract ^private-relay>} */
export async function openMessage(recipient: string, identity: EncryptionIdentity, sealed: unknown): Promise<Uint8Array> {
  const row = object(sealed, ["schema", "recipient", "enc", "body"]);
  if (row.schema !== "trust-hpke@1" || row.recipient !== houseId(recipient)) throw new TrustError("TRUST_HPKE_RECIPIENT_INVALID");
  const receiver = await suite.createRecipientContext({ recipientKey: await suite.kem.deserializePrivateKey(decode(identity.privateKey)), enc: decode(row.enc), info: context(recipient) });
  return new Uint8Array(await receiver.open(decode(row.body), context(recipient)));
}
