/** Content-addressed run manifests and IR compilation for Sprint steps. */
import { resolve } from "node:path";
import {
  SCHEMA_VERSION,
  decodeDefinition,
  digestDefinition,
  encodeCanonical,
  refOf,
  type Definition,
  type DefinitionId,
  type IsoUtcTimestamp,
  type Provenance,
  type Sha256Hex,
} from "@soverain/soverain-ir";
import { normalize } from "@soverain/soverain-kernel";
import {
  canonicalJson,
  chainDigest,
  deepFreeze,
  isDeepFrozen,
  sha256,
  spIssue,
  SprintError,
  type Clock,
  type SpIssue,
  type SprintChain,
} from "./types.js";

export const RUN_MANIFEST_SCHEMA: "sprint/run-manifest@1" = "sprint/run-manifest@1";

export interface JudgeBinding {
  readonly provider: "recorded" | "command";
  readonly promptVersion: string;
  readonly promptDigest: Sha256Hex;
}

export interface SpawnerBinding {
  readonly kind: "system" | "recorded" | "scoped";
  readonly enforcement: "none" | "advisory" | "native";
}

export interface ManifestStep {
  readonly ordinal: number;
  readonly noun: SprintChain["noun"];
  readonly spineArtifact: string;
  readonly spineDigest: Sha256Hex;
  readonly printDigest: Sha256Hex;
  readonly tissueDigest: Sha256Hex;
}

export interface RunManifestDraft {
  readonly schema: "sprint/run-manifest@1";
  readonly chainNoun: SprintChain["noun"];
  readonly chainDigest: Sha256Hex;
  readonly steps: readonly ManifestStep[];
  readonly workspace: string;
  readonly inputDigest: Sha256Hex;
  readonly judge: JudgeBinding;
  readonly spawner: SpawnerBinding;
}

export interface RunManifest extends RunManifestDraft {
  readonly digest: Sha256Hex;
  readonly runId: string;
  readonly frozenAt: IsoUtcTimestamp;
}

export interface CompileOptions {
  readonly namespace: string;
  readonly revision: string;
  readonly provenance: Provenance;
  readonly compilerVersion: string;
}

export interface DraftOptions {
  readonly workspace: string;
  readonly judge: JudgeBinding;
  readonly spawner: SpawnerBinding;
  readonly label?: string;
  readonly params?: Readonly<Record<string, string>>;
  readonly irOptions: CompileOptions;
}

export type ManifestOutcome =
  | { readonly ok: true; readonly manifest: RunManifest }
  | { readonly ok: false; readonly errors: readonly SpIssue[] };

function zeroPad4(value: number): string {
  return value.toString().padStart(4, "0");
}

function validTimestamp(value: string): value is IsoUtcTimestamp {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(value);
}

export function stepDefinitionId(chain: SprintChain, ordinal: number): DefinitionId {
  if (!Number.isInteger(ordinal) || ordinal < 0 || ordinal >= chain.steps.length) {
    throw new SprintError("SP008", `step ordinal ${ordinal} is outside chain ${chain.noun}`);
  }
  return `sprint/${chain.noun}/${zeroPad4(ordinal)}` as DefinitionId;
}

function definitionFor(
  chain: SprintChain,
  ordinal: number,
  options: CompileOptions,
  successor: Definition<"sprint"> | null,
): Definition<"sprint"> {
  const step = chain.steps[ordinal];
  if (step === undefined) throw new SprintError("SP008", `missing step ${ordinal}`);
  const definition: Definition<"sprint"> = {
    id: stepDefinitionId(chain, ordinal),
    namespace: options.namespace as Definition<"sprint">["namespace"],
    kind: "sprint",
    intension: { expr: "form", form: normalize(step.print) },
    guidance: [
      {
        clauseId: "tissue#0000",
        source: step.noun,
        priority: "0" as Definition<"sprint">["guidance"][number]["priority"],
        text: step.tissue,
      },
    ],
    revision: options.revision as Definition<"sprint">["revision"],
    provenance: options.provenance,
    schemaVersion: SCHEMA_VERSION,
    sourceDigest: chainDigest(chain),
    compilerVersion: options.compilerVersion,
    importGraph: successor === null ? [] : [refOf(successor)],
    requiredEffects: ["spawn"],
  };
  try {
    const encoded = encodeCanonical(definition);
    const decoded = decodeDefinition(encoded);
    if (!decoded.ok || encodeCanonical(decoded.definition) !== encoded) {
      throw new SprintError("SP008", `IR round-trip failed for step ${ordinal}`);
    }
  } catch (error) {
    if (error instanceof SprintError) throw error;
    throw new SprintError("SP008", `IR compile failed for step ${ordinal}`, { cause: error });
  }
  return deepFreeze(definition);
}

export function compileStepDefinition(
  chain: SprintChain,
  ordinal: number,
  options: CompileOptions,
): Definition<"sprint"> {
  const definitions = compileChainDefinitions(chain, options);
  const byId = new Map(definitions.map((definition) => [definition.id, definition]));
  const found = byId.get(stepDefinitionId(chain, ordinal));
  if (found === undefined) throw new SprintError("SP008", `compiled step ${ordinal} missing`);
  return found;
}

export function compileChainDefinitions(chain: SprintChain, options: CompileOptions): readonly Definition<"sprint">[] {
  const reverse: Definition<"sprint">[] = [];
  let successor: Definition<"sprint"> | null = null;
  for (let ordinal = chain.steps.length - 1; ordinal >= 0; ordinal -= 1) {
    const definition = definitionFor(chain, ordinal, options, successor);
    reverse.push(definition);
    successor = definition;
  }
  return Object.freeze(reverse);
}

export function draftManifest(chain: SprintChain, options: DraftOptions): RunManifestDraft {
  const definitions = compileChainDefinitions(chain, options.irOptions);
  const byId = new Map(definitions.map((definition) => [definition.id, definition]));
  const steps = chain.steps.map((step, ordinal): ManifestStep => {
    const definition = byId.get(stepDefinitionId(chain, ordinal));
    if (definition === undefined) throw new SprintError("SP008", `compiled step ${ordinal} missing`);
    return Object.freeze({
      ordinal,
      noun: step.noun,
      spineArtifact: step.spine.artifact,
      spineDigest: step.spine.digest,
      printDigest: digestDefinition(definition),
      tissueDigest: sha256(step.tissue),
    });
  });
  const params = options.params ?? {};
  for (const [key, value] of Object.entries(params)) {
    if (typeof value !== "string") throw new SprintError("SP009", `manifest param ${key} must be a string`);
  }
  return deepFreeze({
    schema: RUN_MANIFEST_SCHEMA,
    chainNoun: chain.noun,
    chainDigest: chainDigest(chain),
    steps: Object.freeze(steps),
    workspace: resolve(options.workspace),
    inputDigest: sha256(canonicalJson({ label: options.label ?? "", params })),
    judge: Object.freeze({ ...options.judge }),
    spawner: Object.freeze({ ...options.spawner }),
  });
}

function draftProjection(value: RunManifest | RunManifestDraft): RunManifestDraft {
  return {
    schema: value.schema,
    chainNoun: value.chainNoun,
    chainDigest: value.chainDigest,
    steps: value.steps.map((step) => ({ ...step })),
    workspace: value.workspace,
    inputDigest: value.inputDigest,
    judge: { ...value.judge },
    spawner: { ...value.spawner },
  };
}

export function manifestDigest(draft: RunManifestDraft): Sha256Hex {
  return sha256(canonicalJson(draftProjection(draft)));
}

export function freezeManifest(draft: RunManifestDraft, clock: Clock): RunManifest {
  const frozenAt = clock.now();
  if (!validTimestamp(frozenAt)) throw new SprintError("SP003", `clock returned invalid timestamp ${JSON.stringify(frozenAt)}`);
  const digest = manifestDigest(draft);
  return deepFreeze({ ...draftProjection(draft), digest, runId: `run:${digest}`, frozenAt });
}

export function canonicalManifest(manifest: RunManifest): string {
  return canonicalJson(manifest);
}

export function verifyManifest(value: unknown): ManifestOutcome {
  if (!isDeepFrozen(value)) {
    return { ok: false, errors: [spIssue("SP003", [], "run manifest and every reachable value must be frozen")] };
  }
  if (value === null || typeof value !== "object") {
    return { ok: false, errors: [spIssue("SP003", [], "run manifest must be an object")] };
  }
  const candidate = value as Partial<RunManifest>;
  if (
    candidate.schema !== RUN_MANIFEST_SCHEMA ||
    typeof candidate.digest !== "string" ||
    typeof candidate.runId !== "string" ||
    typeof candidate.frozenAt !== "string" ||
    !Array.isArray(candidate.steps)
  ) {
    return { ok: false, errors: [spIssue("SP004", [], "invalid run manifest shape")] };
  }
  let recomputed: Sha256Hex;
  try {
    recomputed = manifestDigest(candidate as RunManifest);
  } catch (error) {
    return { ok: false, errors: [spIssue("SP004", [], error instanceof Error ? error.message : String(error))] };
  }
  if (recomputed !== candidate.digest || candidate.runId !== `run:${candidate.digest}`) {
    return { ok: false, errors: [spIssue("SP004", ["digest"], "run manifest digest does not match its frozen fields")] };
  }
  return { ok: true, manifest: candidate as RunManifest };
}
