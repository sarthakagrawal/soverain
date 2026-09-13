/** {<Application-independent Trust protocol entrypoint. Importing this module performs no filesystem, network, browser, or service initialization. Cryptographic operations are explicit calls; the Renown semantic adapter is separately imported. ^contract ^protocol-boundary>} */
export { ProtocolFault, CONTROL_LIMIT, canonical, parseCanonical, hash, b64, unb64, keyId, signEnvelope, verifyEnvelope } from "./protocol-codec.js";
export type { Envelope, ProofKind } from "./protocol-codec.js";
export { createKeys, createRoot, delegateDevice, certificate, authorizeSigner, deviceSign, deviceVerify, recoveryExport, recoveryImport, signRootStatus, verifyRootStatus } from "./protocol-identity.js";
export type { KeyPair, RootIdentity, DeviceCertificate, DeviceOperation, DeviceSigner, DeviceProof, VerificationContext, RootStatus } from "./protocol-identity.js";
export { createRelease, parseManifest, releaseId, verifyRelease, createGrant, parseGrant, grantId, verifyGrant, revokeGrant, verifyRevocation } from "./protocol-release.js";
export type { ReleaseFile, ProtectedOccurrence, RenownClaims, ReleaseManifest, SignedRelease, ReleaseVerification, ClaimsVerifier, GrantOperation, AccessGrant, SignedGrant, GrantContext, Revocation } from "./protocol-release.js";
export { createTransportIdentity, createPeer, verifyPeer } from "./protocol-peer.js";
export type { TransportIdentity, ProtocolPeer } from "./protocol-peer.js";
export { sealTransfer, openTransfer, FILE_CHUNK_SIZE } from "./protocol-stream.js";
export type { ByteStream, TransferMetadata, TransferSink } from "./protocol-stream.js";
export { createReadRequest, verifyReadRequest, createQueryResponse, verifyQueryResponse, requestId } from "./protocol-query.js";
export type { ReadRequest, QueryOffer, QueryRequest, QueryResponse } from "./protocol-query.js";
export { verifyHistory } from "./protocol-history.js";
