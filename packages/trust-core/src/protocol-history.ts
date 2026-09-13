import { demand } from "./protocol-codec.js";
import type { VerificationContext } from "./protocol-identity.js";
import { releaseId, verifyRelease, type ClaimsVerifier, type SignedRelease } from "./protocol-release.js";

/** {<A predecessor chain proves the supplied sequence of signed versions. It establishes neither a globally latest head nor absence of withheld forks. Independent witnesses may retain and compare signed heads without gaining authorship authority. ^contract ^release-history ^decentralization>} */
export function verifyHistory(releases: readonly SignedRelease[], context: VerificationContext, claimsVerifier?: ClaimsVerifier): { head: string; issuer: string; subject: string; links: number; latest: "not-established" } {
  demand(releases.length > 0 && releases.length <= 1024, "TRUST_HISTORY_LENGTH");
  const checked = releases.map(release => verifyRelease(release, context, claimsVerifier).artifact), first = checked[0]!;
  for (let index = 1; index < checked.length; index++) {
    const current = checked[index]!, previous = checked[index - 1]!;
    demand(current.manifest.predecessor === releaseId(previous) && current.manifest.issuer === first.manifest.issuer && current.manifest.subject === first.manifest.subject && current.manifest.createdAt >= previous.manifest.createdAt, "TRUST_HISTORY_LINK");
  }
  return { head: releaseId(checked.at(-1)!), issuer: first.manifest.issuer, subject: first.manifest.subject, links: checked.length - 1, latest: "not-established" };
}
