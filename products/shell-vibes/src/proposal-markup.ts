import { parseProposalSet, type ProposalSet } from "./types.ts";

export const PROPOSAL_MARKER = "<!-- shell-vibes-proposal-set-v1 -->";

export function extractProposalSet(markdown: string): ProposalSet {
  const marker = markdown.indexOf(PROPOSAL_MARKER);
  if (marker < 0) throw new Error(`synthesis is missing ${PROPOSAL_MARKER}`);
  const fenceStart = markdown.indexOf("```json", marker + PROPOSAL_MARKER.length);
  if (fenceStart < 0) throw new Error("synthesis proposal marker is not followed by a JSON fence");
  const contentStart = markdown.indexOf("\n", fenceStart);
  const fenceEnd = markdown.indexOf("\n```", contentStart + 1);
  if (contentStart < 0 || fenceEnd < 0) throw new Error("synthesis proposal JSON fence is incomplete");
  return parseProposalSet(JSON.parse(markdown.slice(contentStart + 1, fenceEnd)));
}

export function assertInfluence(markdown: string): void {
  if (!markdown.includes("## Influence and acknowledgments")) throw new Error("public role output is missing Influence and acknowledgments");
}
