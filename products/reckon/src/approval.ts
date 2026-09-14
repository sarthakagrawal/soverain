import { createPrivateKey, createPublicKey, generateKeyPairSync, randomUUID, sign, verify, type KeyObject } from "node:crypto";

import { canonicalJson } from "@soverain/private-store";

import { assertDecisionCard, type DecisionCard, type EffectCeiling } from "./agent-records.js";

export interface ApprovalReceipt {
  readonly schema: "soverain/reckon-approval-receipt@1";
  readonly receiptId: string;
  readonly cardId: string;
  readonly cardDigest: string;
  readonly proposalDigest: string;
  readonly connectorScopes: readonly string[];
  readonly effectCeiling: EffectCeiling;
  readonly idempotencyKey: string;
  readonly issuedAt: string;
  readonly expiresAt: string;
  readonly keyId: string;
  readonly signature: string;
}

type UnsignedReceipt = Omit<ApprovalReceipt, "signature">;

function authorityOf(card: DecisionCard): Pick<ApprovalReceipt, "connectorScopes" | "effectCeiling" | "idempotencyKey"> {
  if (card.proposal.schema === "soverain/reckon-action-proposal@1") {
    return {
      connectorScopes: card.proposal.connectorScopes,
      effectCeiling: card.proposal.effectCeiling,
      idempotencyKey: card.proposal.idempotencyKey,
    };
  }
  return {
    connectorScopes: [`process:${card.proposal.processId}`],
    effectCeiling: { maxRequests: 0, maxAmountMinor: null, currency: null, allowedOrigins: [] },
    idempotencyKey: card.proposal.digest,
  };
}

function receiptBytes(receipt: UnsignedReceipt): Buffer {
  return Buffer.from(canonicalJson(receipt), "utf8");
}

export interface ExportedApprovalKeys {
  readonly keyId: string;
  readonly publicKeyDerBase64: string;
  readonly privateKeyDerBase64: string;
}

export class ApprovalAuthority {
  readonly keyId: string;
  readonly #publicKey: KeyObject;
  readonly #privateKey: KeyObject | null;

  constructor(keyId: string, publicKey: KeyObject, privateKey: KeyObject | null = null) {
    if (!/^[A-Za-z0-9._-]{1,128}$/.test(keyId)) throw new Error("Approval key id is invalid");
    this.keyId = keyId;
    this.#publicKey = publicKey;
    this.#privateKey = privateKey;
  }

  static generate(keyId = "reckon-local-approval-v1"): ApprovalAuthority {
    const pair = generateKeyPairSync("ed25519");
    return new ApprovalAuthority(keyId, pair.publicKey, pair.privateKey);
  }

  static import(keys: ExportedApprovalKeys, verifyOnly = false): ApprovalAuthority {
    const publicKey = createPublicKey({ key: Buffer.from(keys.publicKeyDerBase64, "base64"), format: "der", type: "spki" });
    const privateKey = verifyOnly ? null : createPrivateKey({ key: Buffer.from(keys.privateKeyDerBase64, "base64"), format: "der", type: "pkcs8" });
    return new ApprovalAuthority(keys.keyId, publicKey, privateKey);
  }

  export(): ExportedApprovalKeys {
    if (this.#privateKey === null) throw new Error("A verify-only approval authority cannot export a private key");
    return {
      keyId: this.keyId,
      publicKeyDerBase64: this.#publicKey.export({ format: "der", type: "spki" }).toString("base64"),
      privateKeyDerBase64: this.#privateKey.export({ format: "der", type: "pkcs8" }).toString("base64"),
    };
  }

  issue(card: DecisionCard, issuedAt = new Date().toISOString()): ApprovalReceipt {
    assertDecisionCard(card);
    if (this.#privateKey === null) throw new Error("A verify-only approval authority cannot issue receipts");
    if (Date.parse(issuedAt) >= Date.parse(card.expiresAt)) throw new Error("The decision card has expired");
    const authority = authorityOf(card);
    const unsigned: UnsignedReceipt = {
      schema: "soverain/reckon-approval-receipt@1",
      receiptId: randomUUID(),
      cardId: card.cardId,
      cardDigest: card.digest,
      proposalDigest: card.proposal.digest,
      ...authority,
      issuedAt,
      expiresAt: card.expiresAt,
      keyId: this.keyId,
    };
    return { ...unsigned, signature: sign(null, receiptBytes(unsigned), this.#privateKey).toString("base64") };
  }

  verify(receipt: ApprovalReceipt, card: DecisionCard, at = new Date().toISOString()): void {
    assertDecisionCard(card);
    if (receipt.schema !== "soverain/reckon-approval-receipt@1") throw new Error("Unsupported approval receipt");
    if (receipt.keyId !== this.keyId) throw new Error("Approval receipt key id is not trusted");
    if (Date.parse(at) >= Date.parse(receipt.expiresAt)) throw new Error("Approval receipt has expired");
    if (receipt.expiresAt !== card.expiresAt || receipt.cardId !== card.cardId || receipt.cardDigest !== card.digest || receipt.proposalDigest !== card.proposal.digest) {
      throw new Error("Approval receipt does not bind this exact decision card");
    }
    const authority = authorityOf(card);
    if (canonicalJson(receipt.connectorScopes) !== canonicalJson(authority.connectorScopes) ||
      canonicalJson(receipt.effectCeiling) !== canonicalJson(authority.effectCeiling) ||
      receipt.idempotencyKey !== authority.idempotencyKey) {
      throw new Error("Approval receipt authority differs from the action proposal");
    }
    const { signature, ...unsigned } = receipt;
    if (!verify(null, receiptBytes(unsigned), this.#publicKey, Buffer.from(signature, "base64"))) throw new Error("Approval receipt signature is invalid");
  }
}
