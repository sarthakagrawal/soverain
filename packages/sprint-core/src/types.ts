/** Sprint definitions: a deterministic spine, judgmental tissue, and ordered next links. */
import { createHash } from "node:crypto";
import { type } from "arktype";
import {
  compoundNounPattern,
  encodeFormExprCanonical,
  eq,
  parseFormExpr,
  print,
  type CompoundNoun,
  type Explanation,
  type FormAtom,
  type FormExpr,
  type Print,
  type Rule,
  type WorkAtom,
} from "@soverain/soverain-kernel";
import type {
  Definition,
  DefinitionId,
  DefinitionRef,
  EffectTag,
  GuidanceClause,
  IntString,
  IsoUtcTimestamp,
  Provenance,
  Sha256Hex,
} from "@soverain/soverain-ir";

export type { Print, FormAtom, FormExpr, Rule, CompoundNoun, WorkAtom, Explanation } from "@soverain/soverain-kernel";
export type {
  DefinitionRef,
  Sha256Hex,
  IsoUtcTimestamp,
  IntString,
  DefinitionId,
  Provenance,
  Definition,
  EffectTag,
  GuidanceClause,
} from "@soverain/soverain-ir";

export const SPRINT_SCHEMA: "sprint/definition@1" = "sprint/definition@1";
export const MAX_CHAIN_LENGTH = 64;

export interface Spine {
  readonly kind: "script";
  readonly artifact: string;
  readonly digest: Sha256Hex;
  readonly args: readonly string[];
}

export interface SprintStep {
  readonly noun: CompoundNoun;
  readonly print: Print;
  readonly spine: Spine;
  readonly tissue: string;
}

export interface SprintChain {
  readonly schema: "sprint/definition@1";
  readonly noun: CompoundNoun;
  readonly steps: readonly SprintStep[];
}

export interface SprintStepInput {
  readonly noun: string;
  readonly spine: { readonly artifact: string; readonly digest: string; readonly args?: readonly string[] };
  readonly tissue: string;
  readonly print?: Rule;
  readonly guidance?: string;
}

export type SpCode =
  | "SP001"
  | "SP002"
  | "SP003"
  | "SP004"
  | "SP005"
  | "SP006"
  | "SP007"
  | "SP008"
  | "SP009"
  | "SP101"
  | "SP102"
  | "SP103";

export interface SpIssue {
  readonly code: SpCode;
  readonly path: readonly (string | number)[];
  readonly message: string;
}

export class SprintError extends Error {
  readonly code: SpCode;

  constructor(code: SpCode, message: string, options?: { readonly cause?: unknown }) {
    super(message, options === undefined ? undefined : { cause: options.cause });
    this.name = "SprintError";
    this.code = code;
  }
}

export interface Clock {
  now(): IsoUtcTimestamp;
}

export type SprintChainOutcome =
  | { readonly ok: true; readonly chain: SprintChain }
  | { readonly ok: false; readonly errors: readonly SpIssue[] };

const digestSchema = type("string").narrow((value) => /^[0-9a-f]{64}$/.test(value));

export function spIssue(code: SpCode, path: readonly (string | number)[], message: string): SpIssue {
  return Object.freeze({ code, path: Object.freeze([...path]), message });
}

function validArtifactPath(artifact: string): boolean {
  if (artifact.length === 0 || artifact.startsWith("/") || artifact.includes("\\")) return false;
  const segments = artifact.split("/");
  return segments.every((segment) => segment !== "" && segment !== "." && segment !== "..");
}

function firstLine(value: string): string {
  return value.split(/\r?\n/, 1)[0] ?? value;
}

export function sprintStep(input: SprintStepInput): SprintStep {
  if (input === null || typeof input !== "object") throw new SprintError("SP001", "sprint step must be an object");
  if (!compoundNounPattern.test(input.noun)) throw new SprintError("SP001", `invalid step noun ${JSON.stringify(input.noun)}`);
  if (typeof input.tissue !== "string" || input.tissue.length === 0) {
    throw new SprintError("SP001", `step ${input.noun} has empty tissue`);
  }
  if (typeof input.spine?.artifact !== "string" || !validArtifactPath(input.spine.artifact)) {
    throw new SprintError("SP001", `invalid spine artifact ${JSON.stringify(input.spine?.artifact)}`);
  }
  if (digestSchema(input.spine.digest) instanceof type.errors) {
    throw new SprintError("SP001", `invalid spine digest for ${input.noun}`);
  }
  const args = input.spine.args ?? [];
  if (!Array.isArray(args) || args.some((arg) => typeof arg !== "string")) {
    throw new SprintError("SP001", `invalid spine args for ${input.noun}`);
  }
  const gateRule = input.print ?? eq("operation", "sprint.step");
  const parsedGate = parseFormExpr({
    op: "atom",
    value: {
      noun: `${input.noun}-transition`,
      rule: gateRule,
      guidance: input.guidance ?? firstLine(input.tissue),
    },
  });
  if (!parsedGate.ok) throw new SprintError("SP001", `invalid print for ${input.noun}: ${parsedGate.errors[0]?.message ?? "unknown"}`);
  if (parsedGate.form.op !== "atom") throw new SprintError("SP001", `invalid print form for ${input.noun}`);

  return Object.freeze({
    noun: input.noun as CompoundNoun,
    print: print(parsedGate.form.value) as Print,
    spine: Object.freeze({
      kind: "script" as const,
      artifact: input.spine.artifact,
      digest: input.spine.digest as Sha256Hex,
      args: Object.freeze([...args]),
    }),
    tissue: input.tissue,
  });
}

export function sprintChain(noun: string, steps: readonly SprintStep[]): SprintChain {
  if (!compoundNounPattern.test(noun) || !Array.isArray(steps) || steps.length === 0) {
    throw new SprintError("SP001", "a sprint chain needs a valid noun and at least one step");
  }
  if (steps.length > MAX_CHAIN_LENGTH) throw new SprintError("SP002", `chain exceeds ${MAX_CHAIN_LENGTH} steps`);
  const nouns = new Set<string>();
  for (const step of steps) {
    if (nouns.has(step.noun)) throw new SprintError("SP002", `duplicate step noun ${step.noun}`);
    nouns.add(step.noun);
  }
  return Object.freeze({ schema: SPRINT_SCHEMA, noun: noun as CompoundNoun, steps: Object.freeze([...steps]) });
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value) as unknown;
  return prototype === Object.prototype || prototype === null;
}

function closedJson(value: unknown): boolean {
  if (typeof value === "function" || typeof value === "symbol" || typeof value === "bigint" || value === undefined) return false;
  if (value === null || typeof value !== "object") return true;
  if (Array.isArray(value)) return value.every(closedJson);
  return isPlainObject(value) && Object.values(value).every(closedJson);
}

function exactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const actual = Object.keys(value).sort();
  return actual.length === keys.length && actual.every((key, index) => key === [...keys].sort()[index]);
}

export function parseSprintChain(value: unknown): SprintChainOutcome {
  const errors: SpIssue[] = [];
  if (!closedJson(value) || !isPlainObject(value)) {
    return { ok: false, errors: [spIssue("SP001", [], "sprint definition must be closed JSON")] };
  }
  if (!exactKeys(value, ["schema", "noun", "steps"]) || value["schema"] !== SPRINT_SCHEMA) {
    errors.push(spIssue("SP001", [], "invalid sprint definition envelope"));
  }
  if (typeof value["noun"] !== "string" || !compoundNounPattern.test(value["noun"])) {
    errors.push(spIssue("SP001", ["noun"], "invalid chain noun"));
  }
  const rawSteps = value["steps"];
  if (!Array.isArray(rawSteps)) errors.push(spIssue("SP001", ["steps"], "steps must be an array"));
  if (errors.length > 0 || !Array.isArray(rawSteps)) return { ok: false, errors };

  const steps: SprintStep[] = [];
  rawSteps.forEach((raw, ordinal) => {
    if (!isPlainObject(raw) || !exactKeys(raw, ["noun", "print", "spine", "tissue"])) {
      errors.push(spIssue("SP001", ["steps", ordinal], "invalid step envelope"));
      return;
    }
    const rawSpine = raw["spine"];
    if (!isPlainObject(rawSpine) || !exactKeys(rawSpine, ["args", "artifact", "digest", "kind"]) || rawSpine["kind"] !== "script") {
      errors.push(spIssue("SP001", ["steps", ordinal, "spine"], "invalid spine envelope"));
      return;
    }
    const parsedPrint = parseFormExpr(raw["print"]);
    if (!parsedPrint.ok || typeof raw["noun"] !== "string" || typeof raw["tissue"] !== "string") {
      errors.push(spIssue("SP001", ["steps", ordinal], "invalid step fields"));
      return;
    }
    try {
      const stepInput: SprintStepInput = {
        noun: raw["noun"],
        tissue: raw["tissue"],
        spine: {
          artifact: rawSpine["artifact"] as string,
          digest: rawSpine["digest"] as string,
          args: rawSpine["args"] as readonly string[],
        },
        ...(parsedPrint.form.op === "atom"
          ? { print: parsedPrint.form.value.rule, guidance: parsedPrint.form.value.guidance }
          : {}),
      };
      const step = sprintStep(stepInput);
      if (parsedPrint.form.op !== "atom") {
        steps.push(Object.freeze({ ...step, print: parsedPrint.form as Print }));
      } else {
        steps.push(Object.freeze({ ...step, print: parsedPrint.form as Print }));
      }
    } catch (error) {
      errors.push(spIssue(error instanceof SprintError ? error.code : "SP001", ["steps", ordinal], error instanceof Error ? error.message : String(error)));
    }
  });
  if (errors.length > 0) return { ok: false, errors };
  try {
    const chain = sprintChain(value["noun"] as string, steps);
    const inputCanonical = canonicalJson(value);
    if (canonicalChain(chain) !== inputCanonical) {
      return { ok: false, errors: [spIssue("SP001", [], "sprint definition is not canonical or does not round-trip")] };
    }
    return { ok: true, chain };
  } catch (error) {
    return {
      ok: false,
      errors: [spIssue(error instanceof SprintError ? error.code : "SP001", [], error instanceof Error ? error.message : String(error))],
    };
  }
}

export function canonicalJson(value: unknown): string {
  const encode = (candidate: unknown): string => {
    if (candidate === null || typeof candidate === "string" || typeof candidate === "boolean" || typeof candidate === "number") {
      return JSON.stringify(candidate);
    }
    if (Array.isArray(candidate)) return `[${candidate.map(encode).join(",")}]`;
    if (!isPlainObject(candidate)) throw new SprintError("SP001", "canonical JSON accepts plain JSON values only");
    return `{${Object.keys(candidate)
      .sort((left, right) => (left < right ? -1 : left > right ? 1 : 0))
      .map((key) => `${JSON.stringify(key)}:${encode(candidate[key])}`)
      .join(",")}}`;
  };
  return encode(value);
}

export function canonicalChain(chain: SprintChain): string {
  return canonicalJson({
    noun: chain.noun,
    schema: chain.schema,
    steps: chain.steps.map((step) => ({
      noun: step.noun,
      print: JSON.parse(encodeFormExprCanonical(step.print)) as unknown,
      spine: { args: [...step.spine.args], artifact: step.spine.artifact, digest: step.spine.digest, kind: step.spine.kind },
      tissue: step.tissue,
    })),
  });
}

export function chainDigest(chain: SprintChain): Sha256Hex {
  return createHash("sha256").update(canonicalChain(chain), "utf8").digest("hex") as Sha256Hex;
}

export function nextOf(chain: SprintChain, ordinal: number): SprintStep | null {
  if (!Number.isInteger(ordinal) || ordinal < 0) return null;
  return chain.steps[ordinal + 1] ?? null;
}

export function sha256(value: string | Uint8Array): Sha256Hex {
  return createHash("sha256").update(value).digest("hex") as Sha256Hex;
}

export function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
    for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

export function isDeepFrozen(value: unknown): boolean {
  if (value === null || typeof value !== "object") return true;
  if (!Object.isFrozen(value)) return false;
  return Object.values(value as Record<string, unknown>).every(isDeepFrozen);
}
