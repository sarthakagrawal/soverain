import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Ajv } from "ajv";

const ROOT = resolve(import.meta.dir, "../..");

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(resolve(ROOT, path), "utf8"));
}

describe("maturity registry schema", () => {
  test("the root registry validates against its closed JSON schema", () => {
    const schema = readJson("fleet/schemas/maturity.schema.json") as object;
    const registry = readJson("maturity.json");
    const validate = new Ajv({ allErrors: true, strict: true }).compile(schema);

    expect(validate(registry), JSON.stringify(validate.errors, null, 2)).toBe(true);
  });

  test("every registry value is copied from its cited survey row", () => {
    const survey = readJson("reviews/clean-main/maturity-survey.json") as {
      rows: Array<{
        path: string;
        level: string;
        suite: { pass: number; fail: number; skip: number; seconds: number; command: string };
        gates: string[];
        consumers: string[];
        readme: boolean;
        measuredAt: { commit: string; time: string };
        moveUp: string;
      }>;
    };
    const registry = readJson("maturity.json") as {
      projects: Array<{
        path: string;
        level: string;
        evidence: {
          suite: { pass: number; fail: number; skip: number; seconds: number; command: string };
          gates: string[];
          consumers: string[];
          readme: boolean;
        };
        "survey-row": string;
        "measured-at": { commit: string; time: string };
        "one-fact-that-moves-it-up": string;
        "status-line"?: { exempt: true; reason: string };
        "freshness-excludes"?: { pathspecs: string[]; reason: string };
      }>;
    };

    const actual = new Map(registry.projects.map((project) => [project.path, project]));
    expect(actual.size).toBe(registry.projects.length);
    expect([...actual.keys()].sort()).toEqual(survey.rows.map((row) => row.path).sort());

    for (const row of survey.rows) {
      const project = actual.get(row.path);
      expect(project).toBeDefined();
      const { "status-line": statusLine, "freshness-excludes": freshnessExcludes, ...surveyProjection } = project!;
      expect(surveyProjection).toEqual({
        path: row.path,
        level: row.level,
        evidence: {
          suite: {
            pass: row.suite.pass,
            fail: row.suite.fail,
            skip: row.suite.skip,
            seconds: row.suite.seconds,
            command: row.suite.command,
          },
          gates: row.gates,
          consumers: row.consumers,
          readme: row.readme,
        },
        "survey-row": row.path,
        "measured-at": row.measuredAt,
        "one-fact-that-moves-it-up": row.moveUp,
      });
      if (row.path === "prompts") {
        expect(statusLine).toEqual({
          exempt: true,
          reason: "The prompts/ directory is append-only capture under Sarthak's 2026-08-28 directive; its README is the dataset contract and is his to edit.",
        });
      } else {
        expect(statusLine).toBeUndefined();
      }
      const expectedFreshness = {
        prompts: {
          pathspecs: ["prompts/*.md"],
          reason: "New verbatim prompt captures do not change the measured prompt-dataset tools.",
        },
        portraits: {
          pathspecs: ["portraits/observations/**", "portraits/sarthak-*.rn"],
          reason: "New sittings and session observations do not change the measured portrait tools.",
        },
        "renown-agent-logs": {
          pathspecs: ["renown-agent-logs/*.rn"],
          reason: "New session experience entries do not change the measured agent-log tools.",
        },
        ideas: {
          pathspecs: ["ideas/*.rn"],
          reason: "New investigated idea entries do not change the measured idea-record tools.",
        },
      };
      if (row.path in expectedFreshness) {
        expect(freshnessExcludes).toEqual(expectedFreshness[row.path as keyof typeof expectedFreshness]);
      } else {
        expect(freshnessExcludes).toBeUndefined();
      }
    }
  });

  test("a status-line exemption is literal, justified, closed, and does not replace evidence", () => {
    const schema = readJson("fleet/schemas/maturity.schema.json") as object;
    const validate = new Ajv({ allErrors: true, strict: true }).compile(schema);
    const project: Record<string, unknown> = {
      path: "governed-dataset",
      level: "experiment",
      evidence: {
        suite: { pass: 1, fail: 0, skip: 0, seconds: 0.01, command: "bun test governed-dataset" },
        gates: [],
        consumers: [],
        readme: true,
      },
      "survey-row": "governed-dataset",
      "measured-at": { commit: "0123456789abcdef0123456789abcdef01234567", time: "2026-09-13T22:04:08.064Z" },
      "one-fact-that-moves-it-up": "A product commitment.",
      "status-line": { exempt: true, reason: "Its README is governed separately." },
    };
    const registry = (candidate: Record<string, unknown>) => ({
      $schema: "fleet/schemas/maturity.schema.json",
      schema: "soverain/maturity-registry@1",
      projects: [candidate],
    });

    expect(validate(registry(project)), JSON.stringify(validate.errors, null, 2)).toBe(true);
    expect(validate(registry({
      ...project,
      "status-line": { exempt: true, reason: "Its README is governed separately.", extra: true },
    }))).toBe(false);
    const withoutLevel = { ...project };
    delete withoutLevel.level;
    expect(validate(registry(withoutLevel))).toBe(false);
    const withoutEvidence = { ...project };
    delete withoutEvidence.evidence;
    expect(validate(registry(withoutEvidence))).toBe(false);
  });

  test("freshness exclusions are pathspecs with a reason in a closed object", () => {
    const schema = readJson("fleet/schemas/maturity.schema.json") as object;
    const validate = new Ajv({ allErrors: true, strict: true }).compile(schema);
    const project: Record<string, unknown> = {
      path: "append-only-dataset",
      level: "experiment",
      evidence: {
        suite: { pass: 1, fail: 0, skip: 0, seconds: 0.01, command: "bun test append-only-dataset" },
        gates: [],
        consumers: [],
        readme: true,
      },
      "survey-row": "append-only-dataset",
      "measured-at": { commit: "0123456789abcdef0123456789abcdef01234567", time: "2026-09-13T22:04:08.064Z" },
      "one-fact-that-moves-it-up": "A product commitment.",
      "freshness-excludes": {
        pathspecs: ["append-only-dataset/entries/*.rn"],
        reason: "New entries do not change the measured tools.",
      },
    };
    const registry = (candidate: Record<string, unknown>) => ({
      $schema: "fleet/schemas/maturity.schema.json",
      schema: "soverain/maturity-registry@1",
      projects: [candidate],
    });

    expect(validate(registry(project)), JSON.stringify(validate.errors, null, 2)).toBe(true);
    expect(validate(registry({
      ...project,
      "freshness-excludes": {
        pathspecs: ["append-only-dataset/entries/*.rn"],
        reason: "New entries do not change the measured tools.",
        extra: true,
      },
    }))).toBe(false);
    expect(validate(registry({
      ...project,
      "freshness-excludes": { pathspecs: [], reason: "No path is excluded." },
    }))).toBe(false);
    expect(validate(registry({
      ...project,
      "freshness-excludes": { pathspecs: ["append-only-dataset/entries/*.rn"] },
    }))).toBe(false);
  });
});
