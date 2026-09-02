import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { canonicalJson } from "@soverain/goodwill-core";
import type { DecisionSignature, FleetDecisionReceiptBody } from "./decisions.ts";

export interface DecisionSigner {
  sign(receipt: FleetDecisionReceiptBody): DecisionSignature;
}

export class SshDecisionSigner implements DecisionSigner {
  readonly #keyPath: string;
  readonly #namespace: string;

  constructor(keyPath: string, namespace = "soverain-fleet-decision") {
    this.#keyPath = keyPath;
    this.#namespace = namespace;
  }

  sign(receipt: FleetDecisionReceiptBody): DecisionSignature {
    const directory = mkdtempSync(join(tmpdir(), "soverain-goodwill-sign-"));
    const payload = join(directory, "receipt.json");
    try {
      writeFileSync(payload, `${canonicalJson(receipt)}\n`, { encoding: "utf8", mode: 0o600 });
      const result = spawnSync("ssh-keygen", ["-Y", "sign", "-f", this.#keyPath, "-n", this.#namespace, payload], { encoding: "utf8", timeout: 30_000 });
      if (result.status !== 0) throw new Error(`decision signature failed: ${(result.stderr || result.stdout).trim()}`);
      const signature = readFileSync(`${payload}.sig`, "utf8");
      return Object.freeze({ algorithm: "ssh-ed25519", namespace: this.#namespace, signature });
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  }
}
