/**
 * Red-phase suite for packages/renown-identity/src/judge.ts — the judgment
 * layer: recorded fixtures, the interlocked claude provider, validation.
 * Contract: specs/contracts/r2-interfaces.md §2.4 (canonicalRequestKey =
 * sha256 of canonical JSON, sorted keys, single line; recordedFixtureProvider
 * resolves <dir>/<first16>.json, verifies the stored request byte-for-byte,
 * RI006 on miss/mismatch, never a network call; claudeCliProvider throws
 * RI006 unless env.RENOWN_JUDGE === "claude"; validateJudgeOutput's five
 * acceptance gates and the allowed-tag table; the C4 prompt artifact
 * prompts/judge-card-diff.md with its pinned required sections).
 * Fixtures: conformance/fixtures/renown-identity/judge/*.json [ADR-0008].
 *
 * Single subtask: 9 tests must pass.
 */
import { describe, test, expect } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseRegistryFile, mergeRegistryLayers } from "@soverain/renown-index";
import * as M from "../src/judge.ts";

const JUDGE_FIXTURES = fileURLToPath(new URL("../../../conformance/fixtures/renown-identity/judge/", import.meta.url));
const VOCAB = fileURLToPath(new URL("../../../conformance/fixtures/renown-identity/drift-vocabulary.json", import.meta.url));
const PROMPT = fileURLToPath(new URL("../prompts/judge-card-diff.md", import.meta.url));

/** The committed edit-drift accept fixture's request — constants shared with the scenarios suite. */
const CARD_GAUGE_MID_EDIT = `# e_gauge

Current definition:

{<Gauge, the pressure instrument line for submarine hulls only. ^def-v2(active)>}

History:

{<Gauge, the pressure instrument line. ^def-v1(superseded_by(def-v2),edit(narrow))>}
`;

const GAUGE_REQUEST: M.JudgeRequest = {
  kind: "edit-drift",
  handle: "e_gauge" as never,
  cardSource: CARD_GAUGE_MID_EDIT,
  beforeText: "Gauge, the pressure instrument line.",
  afterText: "Gauge, the pressure instrument line for submarine hulls only.",
  counterpartHandle: null,
  counterpartCardSource: null,
  contexts: [],
};

const GAUGE_KEY = "d3c04fcc0f2f775be031a2412c83b8c3414b391cec422d668dd61046612534ad";
const GAUGE_RESPONSE = "{<Narrowing assessed. ^drift(scope-narrowed[0.8](judge(recorded),basis(hull-only-restriction)))>}\n";
const DIAL_KEY_PREFIX = "0176d83f70fd76cc";

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : 1));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
}

function environment() {
  const vocabulary = parseRegistryFile(readFileSync(VOCAB, "utf8"));
  const entities = parseRegistryFile(
    JSON.stringify({
      schemaVersion: "renown/registry@2",
      dimensions: {},
      tags: {},
      entities: { e_gauge: { card: "entities/e_gauge.rn" }, e_dial: { card: "entities/e_dial.rn" } },
    }),
  );
  if (!vocabulary.ok || !entities.ok) throw new Error("environment fixtures failed to parse");
  const merged = mergeRegistryLayers([vocabulary.layer, entities.layer]);
  if (!merged.ok) throw new Error("environment failed to merge");
  return merged.environment;
}
const env = environment();

describe("canonical request keying (§2.4.1, §7.4)", () => {
  test("canonicalRequestKey is the sha256 of sorted-key single-line canonical JSON", () => {
    const key = M.canonicalRequestKey(GAUGE_REQUEST);
    expect(key).toBe(GAUGE_KEY);
    const independent = createHash("sha256").update(canonicalJson(GAUGE_REQUEST), "utf8").digest("hex");
    expect(key).toBe(independent);
    // Key ignores field spelling order in the value object.
    const shuffled = JSON.parse(JSON.stringify(GAUGE_REQUEST)) as M.JudgeRequest;
    expect(M.canonicalRequestKey(shuffled)).toBe(key);
  });
});

describe("recordedFixtureProvider (§2.4.1 — the CI default)", () => {
  test("resolves the committed fixture by first-16-hex key and returns the raw response", async () => {
    const provider = M.recordedFixtureProvider(JUDGE_FIXTURES);
    expect(provider.id).toBe("recorded");
    const first = await provider.respond(GAUGE_REQUEST, "prompt A");
    expect(first).toBe(GAUGE_RESPONSE);
    // Keyed on the request, not the prompt: a different prompt returns the same fixture.
    const second = await provider.respond(GAUGE_REQUEST, "an entirely different prompt");
    expect(second).toBe(GAUGE_RESPONSE);
    // The committed accept and reject fixtures sit under their canonical keys.
    expect(existsSync(join(JUDGE_FIXTURES, `${GAUGE_KEY.slice(0, 16)}.json`))).toBe(true);
    expect(existsSync(join(JUDGE_FIXTURES, `${DIAL_KEY_PREFIX}.json`))).toBe(true);
    const stored = JSON.parse(readFileSync(join(JUDGE_FIXTURES, `${GAUGE_KEY.slice(0, 16)}.json`), "utf8")) as {
      request: M.JudgeRequest;
      response: string;
    };
    expect(canonicalJson(stored.request)).toBe(canonicalJson(GAUGE_REQUEST));
    expect(stored.response).toBe(GAUGE_RESPONSE);
  });

  test("a missing fixture and a stored-request mismatch are both RI006 — never a model call", async () => {
    const provider = M.recordedFixtureProvider(JUDGE_FIXTURES);
    const unknown = { ...GAUGE_REQUEST, handle: "e_unknown-handle" as never };
    await expect(provider.respond(unknown, "p")).rejects.toMatchObject({ code: "RI006" });

    const dir = mkdtempSync(join(tmpdir(), "ri-judge-mismatch-"));
    const key = M.canonicalRequestKey(GAUGE_REQUEST);
    const tampered = { ...GAUGE_REQUEST, beforeText: "Some other before text." };
    writeFileSync(join(dir, `${key.slice(0, 16)}.json`), JSON.stringify({ request: tampered, response: "{<X. ^drift(renamed[0.5](judge(recorded)))>}\n" }));
    const mismatching = M.recordedFixtureProvider(dir);
    await expect(mismatching.respond(GAUGE_REQUEST, "p")).rejects.toMatchObject({ code: "RI006" });
  });

});

describe("the interlocked claude provider (§2.4.2)", () => {
  test("claudeCliProvider refuses to run unless RENOWN_JUDGE === claude", async () => {
    const bare = M.claudeCliProvider({});
    expect(bare.id).toBe("claude-cli");
    await expect(bare.respond(GAUGE_REQUEST, "p")).rejects.toMatchObject({ code: "RI006" });
    const wrong = M.claudeCliProvider({ RENOWN_JUDGE: "gpt" });
    await expect(wrong.respond(GAUGE_REQUEST, "p")).rejects.toMatchObject({ code: "RI006" });
  });
});

describe("validateJudgeOutput (§2.4.4 — the acceptance gate)", () => {
  test("the recorded gauge response is accepted for the gauge edit-drift request", () => {
    const outcome = M.validateJudgeOutput(GAUGE_RESPONSE, GAUGE_REQUEST, env);
    expect(outcome.ok).toBe(true);
  });

  test("out-of-vocabulary drift kinds and missing provider ids reject with reasons", () => {
    const outOfVocabulary = M.validateJudgeOutput(
      "{<Widening assessed. ^drift(meaning-shifted[0.7](judge(recorded)))>}\n",
      GAUGE_REQUEST,
      env,
    );
    expect(outOfVocabulary.ok).toBe(false);
    if (!outOfVocabulary.ok) expect(outOfVocabulary.reasons.length).toBeGreaterThan(0);
    const idless = M.validateJudgeOutput(
      "{<Narrowing assessed. ^drift(scope-narrowed[0.8](basis(hull-only-restriction)))>}\n",
      GAUGE_REQUEST,
      env,
    );
    expect(idless.ok).toBe(false);
  });

  test("kind-specific shape holds: wrong judgment species and unsupplied subjects reject", () => {
    const bindsRequest: M.JudgeRequest = {
      ...GAUGE_REQUEST,
      kind: "raw-use-binds",
      beforeText: null,
      afterText: null,
      contexts: [{ document: "docs/use1.md", excerpt: "An early gauge use.", occurrenceId: "docs/use1.md#b20-27" }],
    };
    // A drift tree is not a binds judgment.
    expect(M.validateJudgeOutput(GAUGE_RESPONSE, bindsRequest, env).ok).toBe(false);
    // A binds judgment must name a supplied occurrence id in its prose.
    const unsupplied = M.validateJudgeOutput(
      "{<Raw use at docs/other.md#b1-9. ^binds[0.9](def-v1,judge(recorded))>}\n",
      bindsRequest,
      env,
    );
    expect(unsupplied.ok).toBe(false);
    const supplied = M.validateJudgeOutput(
      "{<Raw use at docs/use1.md#b20-27. ^binds[0.9](def-v1,judge(recorded))>}\n",
      bindsRequest,
      env,
    );
    expect(supplied.ok).toBe(true);
    // A version atom the card does not have is outside the allowed table.
    const ghostVersion = M.validateJudgeOutput(
      "{<Raw use at docs/use1.md#b20-27. ^binds[0.9](def-v9,judge(recorded))>}\n",
      bindsRequest,
      env,
    );
    expect(ghostVersion.ok).toBe(false);
  });

  test("unparseable or RN006-dirty output rejects, never throws", () => {
    const unparseable = M.validateJudgeOutput("{<Broken ^", GAUGE_REQUEST, env);
    expect(unparseable.ok).toBe(false);
    // A bare drift kind violates the required §2.8 vocabulary (RN006).
    const bare = M.validateJudgeOutput("{<Assessed. ^drift(scope-narrowed(judge(recorded)))>}\n", GAUGE_REQUEST, env);
    expect(bare.ok).toBe(false);
  });
});

describe("the C4 prompt artifact (§2.4.3)", () => {
  test("prompts/judge-card-diff.md exists with the vocabulary, format, and refusal sections", () => {
    expect(existsSync(PROMPT)).toBe(true);
    const text = readFileSync(PROMPT, "utf8");
    expect(text.length).toBeGreaterThan(200);
    for (const tag of [
      "scope-narrowed",
      "scope-widened",
      "referent-split",
      "referent-merged",
      "renamed",
      "attribute-changed",
      "binds",
      "same-as",
    ]) {
      expect(text).toContain(tag);
    }
    expect(text).toContain("one judgment per sequence");
    expect(text).toContain("emit nothing");
  });
});
