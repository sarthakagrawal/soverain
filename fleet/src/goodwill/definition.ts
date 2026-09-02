import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { canonicalJson, goodwillDigest, isUtcTimestamp } from "@soverain/goodwill-core";

export type PrincipleDefinitionDepth = "brief" | "operational" | "full";

export interface ServedPrincipleDefinition {
  readonly schema: "goodwill-served-principle@1";
  readonly receiptId: string;
  readonly principal: string;
  readonly principleId: "principle:b-and-w-thinking";
  readonly displayLabel: "b&w-thinking";
  readonly handle: "b-and-w-thinking";
  readonly revision: "def-v4";
  readonly requestedDepth: PrincipleDefinitionDepth;
  readonly servedDepth: PrincipleDefinitionDepth;
  readonly limitedByAccess: boolean;
  readonly definition: string;
  readonly clauses: readonly string[];
  readonly sourcePath: "principles/b-and-w-thinking.rn";
  readonly sourceDigest: string;
  readonly contentDigest: string;
  readonly accessPolicyDigest: string;
  readonly sensitivity: "internal";
  readonly servedAt: string;
  readonly emitter: string;
  readonly sequence: number;
  readonly receiptDigest: string;
}

const DEPTHS: readonly PrincipleDefinitionDepth[] = ["brief", "operational", "full"];
const TAGS: Readonly<Record<PrincipleDefinitionDepth, string>> = Object.freeze({ brief: "def-v1", operational: "def-v3", full: "b-and-w-thinking" });
const CLAUSES: Readonly<Record<PrincipleDefinitionDepth, readonly string[]>> = Object.freeze({
  brief: Object.freeze(["dark-technical", "light-literary"]),
  operational: Object.freeze(["scope", "dark-technical", "light-literary", "fact-parity", "persisted-config", "accessibility"]),
  full: Object.freeze(["scope", "dark-technical", "light-literary", "fact-parity", "persisted-config", "accessibility", "influence-honesty", "derived-non-authority"]),
});

function definitionForTag(source: string, tag: string): string {
  const marker = `^${tag}`;
  const markerAt = source.indexOf(marker);
  if (markerAt === -1) throw new Error(`principle source is missing ${marker}`);
  const start = source.lastIndexOf("{<", markerAt);
  const end = source.indexOf(">}", markerAt);
  if (start === -1 || end === -1) throw new Error(`principle source has malformed sequence for ${marker}`);
  return source.slice(start + 2, markerAt).trim().replace(/\s+/gu, " ");
}

export function serveBAndWThinking(options: {
  readonly root: string;
  readonly principal: string;
  readonly requestedDepth: PrincipleDefinitionDepth;
  readonly grants: Readonly<Record<string, PrincipleDefinitionDepth>>;
  readonly servedAt: string;
  readonly emitter: string;
  readonly sequence: number;
}): ServedPrincipleDefinition {
  if (options.principal.trim().length === 0 || options.emitter.trim().length === 0 || !Number.isInteger(options.sequence) || options.sequence <= 0 || !isUtcTimestamp(options.servedAt)) throw new Error("served principle envelope is invalid");
  if (!DEPTHS.includes(options.requestedDepth)) throw new Error("requested principle depth is invalid");
  const configured = options.grants[options.principal] ?? "brief";
  if (!DEPTHS.includes(configured)) throw new Error("configured principle depth is invalid");
  const servedDepth = DEPTHS[Math.min(DEPTHS.indexOf(options.requestedDepth), DEPTHS.indexOf(configured))]!;
  const sourcePath = "principles/b-and-w-thinking.rn" as const;
  const source = readFileSync(join(options.root, sourcePath), "utf8");
  const definition = definitionForTag(source, TAGS[servedDepth]);
  const sourceDigest = createHash("sha256").update(source).digest("hex");
  const body = {
    schema: "goodwill-served-principle@1" as const,
    receiptId: `served-principle:${goodwillDigest({ principal: options.principal, requestedDepth: options.requestedDepth, servedDepth, sourceDigest, servedAt: options.servedAt, emitter: options.emitter, sequence: options.sequence })}`,
    principal: options.principal,
    principleId: "principle:b-and-w-thinking" as const,
    displayLabel: "b&w-thinking" as const,
    handle: "b-and-w-thinking" as const,
    revision: "def-v4" as const,
    requestedDepth: options.requestedDepth,
    servedDepth,
    limitedByAccess: servedDepth !== options.requestedDepth,
    definition,
    clauses: CLAUSES[servedDepth],
    sourcePath,
    sourceDigest,
    contentDigest: goodwillDigest(definition),
    accessPolicyDigest: goodwillDigest(JSON.parse(canonicalJson(options.grants))),
    sensitivity: "internal" as const,
    servedAt: options.servedAt,
    emitter: options.emitter,
    sequence: options.sequence,
  };
  return Object.freeze({ ...body, receiptDigest: goodwillDigest(body) });
}
