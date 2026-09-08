import { DEFAULT_POLICY, evaluateFold, foldRational, printMemoir, printTide } from "@soverain/renown-algebra";
import { parseRenown, renown, sha256 } from "./renown.js";

export function evaluateMemoir(source: string, at: number) {
  const graph = parseRenown(source);
  const options = { policy: DEFAULT_POLICY };
  const result = evaluateFold(graph, foldRational(1, 2), { asOf: String(Math.floor(at / 1000)) }, options);
  return { sourceDigest: sha256(source), rate: "1/2", asOf: String(Math.floor(at / 1000)),
    policy: DEFAULT_POLICY, memoir: printMemoir(result.memoir), tide: printTide(result.tide) };
}

/** {<Only trusted check results or authenticated human feedback produce outcome value. Model reflections remain thoughts and Will remains advisory. ^invariant ^will>} */
export function reflection(run: string, at: number, outcome: { confirmed: boolean; passed: boolean; evidence: string }): string {
  const moment = Math.floor(at / 1000);
  const handle = `run-${run.replace(/[^a-zA-Z0-9-]/g, "-")}`;
  const principle = `{<Preserve scoped authority and reconstructible file history. ^moir ^handle(${handle}-principle)>}`;
  const thought = `{<${principle} ^mem(thought) ^at[${moment}] ^author(soverain-pi) ^house(pi-experiment) ^handle(${handle}-thought)>}`;
  const event = outcome.confirmed
    ? `{<Trusted verification ${outcome.passed ? "passed" : "failed"}; evidence digest ${sha256(outcome.evidence)}. ^mem(outcome) ^at[${moment + 1}] ^author(soverain-controller) ^house(pi-experiment) ^handle(${handle}-verification) ^value-kind(explicit-acceptance) ^unit(count) ^amount(n[${outcome.passed ? 1 : 0}],d[1]) ^influence(${handle}-principle[1])>}`
    : `{<No trusted outcome has been confirmed for this run. ^mem(thought) ^at[${moment + 1}] ^author(soverain-controller) ^house(pi-experiment) ^handle(${handle}-unconfirmed)>}`;
  return `#!renown/1.1\n\n${thought}\n\n${event}\n`;
}
