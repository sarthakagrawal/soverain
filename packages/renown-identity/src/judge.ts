/**
 * `@soverain/renown-identity` — the judgment layer (C4 checkpoint item).
 *
 * Contract: specs/contracts/r2-interfaces.md §2.4 (the provider seam, the
 * canonical request key, the interlocked claude-cli provider, the five-gate
 * `validateJudgeOutput` acceptance table and its §2.4.4 allowed-vocabulary
 * table), §2.8 (the drift vocabulary these gates enforce), §5 (RI006/RI007).
 * Normative: renown/renown-extensions-proposal.md §1.4 — the judgment layer
 * sits outside the core and is never trusted; every byte it emits is
 * validated before acceptance, and rejected output is reported, never
 * applied.
 *
 * The judge reads one card (plus caller-supplied occurrence contexts) and may
 * emit only annotations from the declared vocabulary; this module never
 * applies anything itself (§2.4.5's `--write` behavior is the CLI task's, not
 * this one's). `RenownIdentityError`/`RiCode` are the package's one error
 * class, already landed in `./binding.ts` (§2.3) — this module reuses it
 * rather than declaring a second one.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  markdownProfile,
  metaTree,
  parseDocument,
  validateGraph,
  writtenTags,
  type DocumentId,
  type Modifier,
  type RagName,
  type RagTree,
  type WrittenPair,
} from "@soverain/renown-core";
import { checkDeclarations, type RegistryEnvironment } from "@soverain/renown-index";
import { RenownIdentityError } from "./binding.js";

// ─── §2.4 the provider seam ───────────────────────────────────────────────────

export type JudgeRequestKind = "edit-drift" | "raw-use-binds" | "same-as";

export interface JudgeRequestContext {
  readonly document: string;
  readonly excerpt: string;
  readonly occurrenceId: string | null;
}

export interface JudgeRequest {
  readonly kind: JudgeRequestKind;
  readonly handle: RagName;
  readonly cardSource: string;
  /** edit-drift: superseded/new definition texts. */
  readonly beforeText: string | null;
  readonly afterText: string | null;
  /** same-as. */
  readonly counterpartHandle: RagName | null;
  readonly counterpartCardSource: string | null;
  readonly contexts: readonly JudgeRequestContext[];
}

export interface JudgeProvider {
  /** Stamped as the `judge(<id>)` provenance requirement on output. */
  readonly id: string;
  respond(request: JudgeRequest, prompt: string): Promise<string>;
}

/**
 * Canonical JSON per §2.4.1/§7.4: object keys sorted recursively (ascending,
 * default string comparison — locale-independent, matches `JSON.stringify`'s
 * own key iteration order for the sorted case), arrays keep written order,
 * single line, `JSON.stringify` escaping throughout. This is the one place
 * both `canonicalRequestKey` and the recorded-fixture byte-for-byte check
 * derive their comparison from, so the two can never silently diverge.
 */
function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : 1));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
}

/** sha256 lowercase hex of the request's canonical JSON (§2.4). */
export function canonicalRequestKey(request: JudgeRequest): string {
  return createHash("sha256").update(canonicalJson(request), "utf8").digest("hex");
}

interface RecordedFixture {
  readonly request: JudgeRequest;
  readonly response: string;
}

/**
 * §2.4.1: the CI default. Keyed on the request (not the prompt) so fixtures
 * stay stable across prompt-template revisions. A missing or mismatched
 * fixture is RI006 — this function never issues a network or model call.
 */
export function recordedFixtureProvider(dir: string): JudgeProvider {
  return {
    id: "recorded",
    async respond(request: JudgeRequest): Promise<string> {
      const key = canonicalRequestKey(request);
      const path = join(dir, `${key.slice(0, 16)}.json`);

      let raw: string;
      try {
        raw = readFileSync(path, "utf8");
      } catch (cause) {
        throw new RenownIdentityError(
          "RI006",
          `no recorded judge fixture for request key ${key.slice(0, 16)} (looked for ${path})`,
          { cause },
        );
      }

      let fixture: RecordedFixture;
      try {
        fixture = JSON.parse(raw) as RecordedFixture;
      } catch (cause) {
        throw new RenownIdentityError("RI006", `recorded judge fixture ${path} is not valid JSON`, { cause });
      }

      if (canonicalJson(fixture.request) !== canonicalJson(request)) {
        throw new RenownIdentityError(
          "RI006",
          `recorded judge fixture ${path}'s stored request does not match the request byte-for-byte`,
        );
      }

      return fixture.response;
    },
  };
}

/**
 * §2.4.2: interlocked. Shells `claude -p` with the rendered prompt only when
 * `env.RENOWN_JUDGE === "claude"`; otherwise throws RI006 before spawning
 * anything. CI never sets that variable, so this path is dead in every test
 * run except one that explicitly opts in.
 */
export function claudeCliProvider(env: Readonly<Record<string, string | undefined>>): JudgeProvider {
  return {
    id: "claude-cli",
    async respond(_request: JudgeRequest, prompt: string): Promise<string> {
      if (env.RENOWN_JUDGE !== "claude") {
        throw new RenownIdentityError(
          "RI006",
          "the claude-cli judge provider is disabled unless env.RENOWN_JUDGE === \"claude\"",
        );
      }

      const spawnEnv: Record<string, string> = {};
      for (const key of Object.keys(env)) {
        const value = env[key];
        if (value !== undefined) spawnEnv[key] = value;
      }

      const result = spawnSync("claude", ["-p", prompt], { encoding: "utf8", env: spawnEnv });
      if (result.error) {
        throw new RenownIdentityError("RI006", `claude -p could not be run: ${result.error.message}`, { cause: result.error });
      }
      if (result.status !== 0) {
        const stderr = (result.stderr ?? "").trim();
        throw new RenownIdentityError(
          "RI006",
          `claude -p failed (exit ${String(result.status)}): ${stderr === "" ? "(no stderr)" : stderr}`,
        );
      }
      return result.stdout ?? "";
    },
  };
}

// ─── §2.4.4 the acceptance gate ──────────────────────────────────────────────

export type JudgeValidationOutcome = { readonly ok: true } | { readonly ok: false; readonly reasons: readonly string[] };

/** §2.1's pinned pattern for a `binds` judgment's subject occurrence id. */
const RAG_ID_IN_PROSE = /\S+#b\d+-\d+/;

const DEF_V_NAME = "def-v";
const BARE_POSITIVE_INTEGER = /^[1-9][0-9]*$/;
const VERSION_ATOM_RE = /^def-v[1-9][0-9]*$/;

/** Mirrors `cards.ts`'s/`binding.ts`'s private `def-vN` reading: `N` rides the modifier, never the name (module-private duplication, not importable). */
function defVersionNumber(name: string, modifier: Modifier | null): number | null {
  if (name !== DEF_V_NAME || modifier === null || modifier.kind !== "scalar") return null;
  return BARE_POSITIVE_INTEGER.test(modifier.value) ? Number(modifier.value) : null;
}

function defVersionAtom(n: number): string {
  return `def-v${String(n)}`;
}

/**
 * The set of `def-vN` atoms actually present on the card — read with the same
 * lightweight parse+graph-validity pass `binding.ts`'s `historicalActiveVersion`
 * uses (no `RegistryEnvironment` needed for this reading). A card that fails to
 * parse contributes no version atoms, which is the fail-closed choice: an
 * output can never satisfy the "existing on the card" membership rule against
 * a card the validator itself cannot read.
 */
function cardVersionAtoms(cardSource: string): ReadonlySet<string> {
  const parsed = parseDocument(cardSource, { documentId: "judge-card-source" as DocumentId, profile: markdownProfile });
  if (!parsed.ok) return new Set();
  if (validateGraph(parsed.graph).length > 0) return new Set();

  const graph = parsed.graph;
  const versions = new Set<string>();
  const topLevel = [...graph.sequences.values()].filter(
    (record) => record.virtualKind === null && record.sequence[0] === parsed.documentRootId,
  );
  for (const record of topLevel) {
    for (const pair of writtenTags(graph, record.id)) {
      const n = defVersionNumber(pair.name, pair.modifier);
      if (n !== null) versions.add(defVersionAtom(n));
    }
  }
  return versions;
}

/** §2.1 rule 5: `same-as`/`split-into`/`merged-into`/`binds` structural atoms, restated for the §2.4.4 table. */
const STRUCTURAL_ATOMS: ReadonlySet<string> = new Set([
  "active",
  "superseded_by",
  "edit",
  "drift",
  "effective",
  "split-into",
  "merged-into",
  "same-as",
  "binds",
]);

const EDIT_KINDS: ReadonlySet<string> = new Set(["clarify", "narrow", "widen", "split", "merge"]);

/** The six §2.8 declared drift-kind tags, all graded on `drift-likelihood`. */
const DRIFT_KINDS: ReadonlySet<string> = new Set([
  "scope-narrowed",
  "scope-widened",
  "referent-split",
  "referent-merged",
  "renamed",
  "attribute-changed",
]);

/**
 * §2.8's `required: true` scalar-dimension tags — the only ones (d) demands a
 * `judge(…)` provenance child of. Deliberately narrower than "any node with a
 * non-null modifier": a `def-vN` atom's `N` also rides the modifier (per the
 * `defVersionNumber` lexing note below) but is not itself a graded judgment.
 */
const GRADED_TAGS: ReadonlySet<string> = new Set([...DRIFT_KINDS, "binds", "same-as"]);

/** §2.4.4's allowed table, outside `judge(…)`/`basis(…)` payloads. `isVersionAtom` is true iff `name` was reconstructed from a `def-v`/bare-integer-modifier pair. */
function nameAllowed(
  name: string,
  parentName: string | null,
  isVersionAtom: boolean,
  cardVersions: ReadonlySet<string>,
  environment: RegistryEnvironment,
): boolean {
  if (isVersionAtom) return cardVersions.has(name);
  if (STRUCTURAL_ATOMS.has(name)) return true;
  if (parentName === "edit" && EDIT_KINDS.has(name)) return true;
  if (DRIFT_KINDS.has(name)) return true;
  return environment.entities.has(name as RagName) || environment.propositions.has(name as RagName);
}

/**
 * Walks one top-level judgment's meta-tree, checking (c) every tag name is in
 * the allowed table and (d) every graded judgment carries a `judge(…)` child.
 * `judge(…)`/`basis(…)` subtrees are free provenance payload (§2.4.4's
 * payload-positions row): once the walk reaches one, it stops descending into
 * it — its contents are never checked against either rule.
 *
 * A `def-vN` node lexes as the pure name `def-v` carrying `N` as a bare
 * (unbracketed) scalar modifier (the `cards.ts` precedent) — it is
 * reconstructed to `def-vN` before the allowed-table check and excluded from
 * the graded-judgment check by name (`GRADED_TAGS` is a fixed table of
 * judgment-species tags, not "has a modifier").
 */
function walkVocabulary(
  tree: RagTree,
  parentName: string | null,
  cardVersions: ReadonlySet<string>,
  environment: RegistryEnvironment,
  reasons: string[],
): void {
  if (tree.name === "judge" || tree.name === "basis") return;

  const versionN = defVersionNumber(tree.name, tree.modifier);
  const effectiveName = versionN === null ? tree.name : defVersionAtom(versionN);

  if (!nameAllowed(effectiveName, parentName, versionN !== null, cardVersions, environment)) {
    reasons.push(`\`${effectiveName}\` is outside the §2.4.4 allowed vocabulary`);
  }
  if (GRADED_TAGS.has(tree.name) && !tree.children.some((child) => child.name === "judge")) {
    reasons.push(`the graded judgment \`${tree.name}\` does not carry a \`judge(…)\` provenance child`);
  }

  for (const child of tree.children) walkVocabulary(child, effectiveName, cardVersions, environment, reasons);
}

/** (e): kind-specific shape, per top-level judgment sequence. */
function checkKindShape(
  request: JudgeRequest,
  pair: WrittenPair,
  tree: RagTree,
  prose: string,
  reasons: string[],
): void {
  switch (request.kind) {
    case "edit-drift": {
      if (pair.name !== "drift") {
        reasons.push(`edit-drift output must emit only \`drift(…)\` subtrees (found \`${pair.name}\`)`);
      }
      return;
    }
    case "raw-use-binds": {
      if (pair.name !== "binds") {
        reasons.push(`raw-use-binds output must emit only \`binds[p](def-vN, judge(…))\` sequences (found \`${pair.name}\`)`);
        return;
      }
      const match = RAG_ID_IN_PROSE.exec(prose);
      const named = match === null ? null : match[0];
      const supplied = new Set(
        request.contexts.map((context) => context.occurrenceId).filter((id): id is string => id !== null),
      );
      if (named === null || !supplied.has(named)) {
        reasons.push(
          `raw-use-binds prose must name one of the supplied occurrence ids (found ${named === null ? "none" : `\`${named}\``})`,
        );
      }
      return;
    }
    case "same-as": {
      if (pair.name !== "same-as") {
        reasons.push(`same-as output must emit only \`same-as[p](<counterpart>, …)\` sequences (found \`${pair.name}\`)`);
        return;
      }
      if (request.counterpartHandle !== null) {
        const target = tree.children[0]?.name ?? null;
        if (target !== request.counterpartHandle) {
          reasons.push(
            `same-as target must be the requested counterpart \`${request.counterpartHandle}\` (found ${target === null ? "none" : `\`${target}\``})`,
          );
        }
      }
      return;
    }
  }
}

/**
 * §2.4.4: accepts iff (a) `raw` parses as a renown document under the
 * markdown profile with a valid graph; (b) RN006-clean against `environment`;
 * (c) every tag name outside `judge(…)`/`basis(…)` subtrees is in the allowed
 * table; (d) every graded judgment carries a `judge(…)` provenance child; (e)
 * kind-specific shape. Anything else is `{ ok: false, reasons }` — reported,
 * never thrown (RI007 is the caller's exit-1 envelope concern, §2.5).
 */
export function validateJudgeOutput(
  raw: string,
  request: JudgeRequest,
  environment: RegistryEnvironment,
): JudgeValidationOutcome {
  const parsed = parseDocument(raw, { documentId: "judge-output" as DocumentId, profile: markdownProfile });
  if (!parsed.ok) {
    return { ok: false, reasons: parsed.diagnostics.map((diagnostic) => diagnostic.message) };
  }

  const graphViolations = validateGraph(parsed.graph);
  if (graphViolations.length > 0) {
    return { ok: false, reasons: graphViolations.map((violation) => `${violation.invariant}: ${violation.message}`) };
  }

  const declarationDiagnostics = checkDeclarations(parsed.graph, environment);
  if (declarationDiagnostics.length > 0) {
    return { ok: false, reasons: declarationDiagnostics.map((diagnostic) => diagnostic.message) };
  }

  const graph = parsed.graph;
  const topLevel = [...graph.sequences.values()]
    .filter((record) => record.virtualKind === null && record.sequence[0] === parsed.documentRootId)
    .sort((a, b) => (a.span?.startByte ?? 0) - (b.span?.startByte ?? 0));

  const cardVersions = cardVersionAtoms(request.cardSource);
  const reasons: string[] = [];

  for (const record of topLevel) {
    const prose = record.sequence[1];
    for (const pair of writtenTags(graph, record.id)) {
      const tree = metaTree(graph, pair.occurrence);
      checkKindShape(request, pair, tree, prose, reasons);
      walkVocabulary(tree, null, cardVersions, environment, reasons);
    }
  }

  if (reasons.length > 0) return { ok: false, reasons };
  return { ok: true };
}
