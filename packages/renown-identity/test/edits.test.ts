/**
 * Red-phase suite for packages/renown-identity/src/edits.ts — the edit-kind
 * lint (semver for meaning).
 * Contract: specs/contracts/r2-interfaces.rn §2.2 (lintIdentity pure given
 * LintOptions; the CLOSED finding table with pinned kinds and severities;
 * the freeze rule with the pins-only exemption when git is unavailable;
 * degradation when the §2.8 vocabulary is missing), §2.8. Fixture:
 * entity-corpus [ADR-0008]. HandleOccurrence rows are supplied by the caller
 * (the CLI derives them from the index): { handle, ragId, document, span, pin }.
 *
 * Single subtask: 9 tests must pass.
 */
import { describe, test, expect } from "bun:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseRegistryFile, mergeRegistryLayers } from "@soverain/renown-index";
import * as M from "../src/edits.ts";
import { readCard } from "../src/cards.ts";

const CORPUS = new URL("../../../conformance/fixtures/renown-identity/entity-corpus/", import.meta.url);
const read = (rel: string): string => readFileSync(fileURLToPath(new URL(rel, CORPUS)), "utf8");

function makeEnv(registryText: string) {
  const layer = parseRegistryFile(registryText);
  if (!layer.ok) throw new Error("registry failed to parse");
  const merged = mergeRegistryLayers([layer.layer]);
  if (!merged.ok) throw new Error("environment failed to merge");
  return merged.environment;
}
const fixtureEnv = makeEnv(read("renown-registry.json"));

/** Minimal @2 registry declaring one entity plus the §2.8 vocabulary of the fixture. */
function soloRegistry(handle: string): string {
  const base = JSON.parse(read("renown-registry.json")) as Record<string, unknown>;
  base["entities"] = { [handle]: { card: `entities/${handle}.rn` } };
  base["propositions"] = {};
  return JSON.stringify(base);
}

const span = (path: string, startByte: number, endByte: number) => ({
  path,
  startByte,
  endByte,
  startLine: 1,
  endLine: 1,
});

const occurrence = (handle: string, document: string, startByte: number, endByte: number, pin: string | null = null) => ({
  handle: handle as never,
  ragId: `${document}#b${startByte}-${endByte}`,
  document,
  span: span(document, startByte, endByte),
  pin,
});

function lint(options: {
  cardSources: readonly (readonly [string, string])[]; // [handle, source]
  registry?: string;
  occurrences?: readonly ReturnType<typeof occurrence>[];
  lock?: M.LintOptions["lock"];
}): M.LintReport {
  const registry = options.registry ?? soloRegistry(options.cardSources[0]?.[0] ?? "e_solo");
  const env = makeEnv(registry);
  const cards = options.cardSources.map(([handle, source]) =>
    readCard(source, `entities/${handle}.rn`, handle as never, env),
  );
  return M.lintIdentity({
    corpusRoot: "/virtual",
    environment: env,
    cards,
    lock: options.lock ?? null,
    git: null,
    occurrences: (options.occurrences ?? []) as never,
  });
}

const kinds = (report: M.LintReport): readonly string[] => report.findings.map((f) => (f as { kind: string }).kind);

describe("the closed finding table (§2.2.6)", () => {
  test("the pristine fixture corpus lints clean apart from the deliberate vectors", () => {
    const report = lint({
      cardSources: [
        ["e_acme-corp", read("entities/e_acme-corp.rn")],
        ["e_acme-corp-us", read("entities/e_acme-corp-us.rn")],
        ["e_acme-corp-eu", read("entities/e_acme-corp-eu.rn")],
        ["e_river-lab", read("entities/e_river-lab.rn")],
        ["e_river-a", read("entities/e_river-a.rn")],
        ["e_river-b", read("entities/e_river-b.rn")],
        ["prop_acme-ships-2026", read("entities/prop_acme-ships-2026.rn")],
      ],
      registry: read("renown-registry.json"),
      occurrences: [occurrence("e_acme-corp", "docs/notes.md", 144, 155, "def-v1")],
    });
    // The only expected finding universe: prop_lab-replicates has no card.
    expect(kinds(report)).toEqual(["handle-without-card"]);
    expect(report.errorCount).toBe(1);
    expect(report.warningCount).toBe(0);
  });

  test("unclassified-edit: zero or multiple edit records on a superseded version", () => {
    const zero = lint({
      cardSources: [["e_zero", "# e_zero\n\n{<New. ^def-v2(active)>}\n\n{<Old. ^def-v1(superseded_by(def-v2))>}\n"]],
    });
    expect(kinds(zero)).toContain("unclassified-edit");
    const twice = lint({
      cardSources: [
        ["e_twice", "# e_twice\n\n{<New. ^def-v2(active)>}\n\n{<Old. ^def-v1(superseded_by(def-v2),edit(clarify),edit(narrow))>}\n"],
      ],
    });
    expect(twice.findings.filter((f) => (f as { kind: string }).kind === "unclassified-edit").length).toBe(1);
    expect(twice.findings.every((f) => (f as { severity: string }).severity === "error" || (f as { kind: string }).kind !== "unclassified-edit")).toBe(true);
  });

  test("missing-drift: a non-clarify edit without a valid drift subtree", () => {
    const report = lint({
      cardSources: [
        ["e_gauge", "# e_gauge\n\n{<Narrowed. ^def-v2(active)>}\n\n{<Wide. ^def-v1(superseded_by(def-v2),edit(narrow))>}\n"],
      ],
    });
    expect(kinds(report)).toContain("missing-drift");
    // A drift subtree missing its judge(...) child is still missing-drift.
    const judgeless = lint({
      cardSources: [
        [
          "e_gauge",
          "# e_gauge\n\n{<Narrowed. ^def-v2(active)>}\n\n{<Wide. ^def-v1(superseded_by(def-v2),edit(narrow),drift(scope-narrowed[0.8]))>}\n",
        ],
      ],
    });
    expect(kinds(judgeless)).toContain("missing-drift");
  });

  test("bad-supersession: gaps, skipped targets, active-count violations, active on frozen", () => {
    const gap = lint({
      cardSources: [["e_gap", "# e_gap\n\n{<Three. ^def-v3(active)>}\n\n{<One. ^def-v1(superseded_by(def-v3),edit(clarify))>}\n"]],
    });
    expect(kinds(gap)).toContain("bad-supersession");
    const doubleActive = lint({
      cardSources: [["e_double", "# e_double\n\n{<A. ^def-v1(active)>}\n\n{<B. ^def-v2(active)>}\n"]],
    });
    expect(kinds(doubleActive)).toContain("bad-supersession");
    const frozenActive = lint({
      cardSources: [
        [
          "e_frozen",
          "# e_frozen\n\n{<Live. ^def-v1(active,edit(split),drift(referent-split[0.9](judge(model-x_2026-08))))>}\n\nJudgments:\n\n{<Successors. ^split-into(e_river-a,e_river-b,effective(def-v1))>}\n",
        ],
      ],
    });
    expect(kinds(frozenActive)).toContain("bad-supersession");
  });

  test("split-without-freeze: a split/merge edit record with no split-into/merged-into judgment", () => {
    const report = lint({
      cardSources: [
        [
          "e_cleave",
          "# e_cleave\n\n{<Final. ^def-v1(edit(split),drift(referent-split[0.9](judge(model-x_2026-08))))>}\n",
        ],
      ],
    });
    expect(kinds(report)).toContain("split-without-freeze");
  });

  test("invalid-pin: an occurrence pin naming a version the card does not have", () => {
    const report = lint({
      cardSources: [["e_pinned", "# e_pinned\n\n{<Only. ^def-v1(active)>}\n"]],
      occurrences: [occurrence("e_pinned", "docs/use.md", 10, 18, "def-v9")],
    });
    expect(kinds(report)).toContain("invalid-pin");
  });
});

describe("the freeze rule without git (§2.2 rule, honest degradation)", () => {
  test("frozen-handle-use quarantines unpinned uses; an explicit pin is the no-git exemption", () => {
    const cardSources = [["e_river-lab", read("entities/e_river-lab.rn")]] as const;
    const unpinned = lint({
      cardSources,
      occurrences: [occurrence("e_river-lab", "docs/field-log.md", 55, 66)],
    });
    expect(kinds(unpinned)).toContain("frozen-handle-use");
    const pinned = lint({
      cardSources,
      occurrences: [occurrence("e_river-lab", "docs/field-log.md", 165, 176, "def-v1")],
    });
    expect(kinds(pinned)).not.toContain("frozen-handle-use");
  });
});

describe("cross-file and environment findings (§2.2.6 warnings)", () => {
  test("handle-without-card errors; card-without-declaration warns", () => {
    const missing = lint({ cardSources: [], registry: soloRegistry("e_ghost") });
    expect(kinds(missing)).toContain("handle-without-card");
    expect(missing.errorCount).toBeGreaterThan(0);
    const undeclared = lint({
      cardSources: [
        ["e_solo", "# e_solo\n\n{<Def. ^def-v1(active)>}\n"],
        ["e_stray", "# e_stray\n\n{<Def. ^def-v1(active)>}\n"],
      ],
      registry: soloRegistry("e_solo"),
    });
    const stray = undeclared.findings.find((f) => (f as { kind: string }).kind === "card-without-declaration");
    expect(stray).toBeDefined();
    expect((stray as { severity: string }).severity).toBe("warning");
  });

  test("stale-lock and vocabulary-missing are warnings; drift lint degrades and says so", () => {
    const cardSources = [["e_solo", "# e_solo\n\n{<Def. ^def-v1(active)>}\n"]] as const;
    const env = makeEnv(soloRegistry("e_solo"));
    const cards = cardSources.map(([handle, source]) => readCard(source, `entities/${handle}.rn`, handle as never, env));
    const staleLock = M.lintIdentity({
      corpusRoot: "/virtual",
      environment: env,
      cards,
      lock: {
        schema: "renown-lock/1",
        registryDigest: env.digest,
        handles: {
          e_solo: { card: "entities/e_solo.rn", cardSha256: "0".repeat(64), activeVersion: "def-v1", versions: 1, classes: [{ label: "def-v1", members: ["def-v1"] }], frozen: false },
        },
      } as never,
      git: null,
      occurrences: [],
    });
    const stale = staleLock.findings.find((f) => (f as { kind: string }).kind === "stale-lock");
    expect(stale).toBeDefined();
    expect((stale as { severity: string }).severity).toBe("warning");

    // No §2.8 vocabulary declared: vocabulary-missing warns, and the narrow
    // card still reports missing-drift in its degraded form.
    const bareRegistry = JSON.stringify({
      schemaVersion: "renown/registry@2",
      dimensions: {},
      tags: {},
      entities: { e_gauge: { card: "entities/e_gauge.rn" } },
    });
    const report = lint({
      cardSources: [
        ["e_gauge", "# e_gauge\n\n{<Narrowed. ^def-v2(active)>}\n\n{<Wide. ^def-v1(superseded_by(def-v2),edit(narrow))>}\n"],
      ],
      registry: bareRegistry,
    });
    expect(kinds(report)).toContain("vocabulary-missing");
    expect(kinds(report)).toContain("missing-drift");
    const vocab = report.findings.find((f) => (f as { kind: string }).kind === "vocabulary-missing");
    expect((vocab as { severity: string }).severity).toBe("warning");
  });
});
