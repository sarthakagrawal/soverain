import { TrustClient } from "./standalone-client.js";
import type { ReleaseVerification } from "./protocol-release.js";

/** {<Wholenest is an optional presentation adapter over the same private client used by other tools. Its trusted host binds application wholenest and approves exact file handles or paths before requests. Browser origin checks and native process separation remain host obligations. ^contract ^wholenest-adapter ^protocol-boundary>} */
export function wholenestTrust(client: TrustClient) {
  return Object.freeze({
    capabilities: () => client.call("capabilities"),
    freeze: (approvedFiles: readonly string[]) => client.call("release", { files: approvedFiles }),
    verify: (release: string) => client.call<ReleaseVerification>("verify", { release }),
    share: (release: string, recipient: string, output: string, expiresAt: string) => client.call("share", { release, recipient, output, expiresAt }),
    receive: (input: string) => client.call<ReleaseVerification>("receive", { input }),
  });
}
export function provenanceLabel(value: ReleaseVerification): string {
  if (value.keyStatus === "revoked") return "Signature matches; signing key was revoked";
  if (value.keyStatus === "expired") return "Signature matches; signing certificate expired";
  if (value.keyStatus === "not-yet-valid") return "Signature matches; signing certificate not yet valid";
  if (value.content !== "verified") return "Signature matches; file contents not checked";
  if (value.identity !== "pinned") return "Copy matches; identity not yet confirmed";
  if (value.semantics !== "verified") return "Copy matches; claim meanings not verified";
  return value.statusAsOf ? `Verified copy; key status known as of ${value.statusAsOf}` : "Verified copy; current key status unknown";
}
