import { describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  realpathSync,
  closeSync,
  readFileSync,
  readdirSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { FamilyQueryEnvelope } from "@soverain/renown-index";
import {
  appendFamilySense,
  appendSenseDefinition,
  materializeFamilyCard,
  parseFamilyCard,
  recordResolvedBinding,
  resolveFamilySenses,
  virtualFamily,
} from "../src/family.ts";

const FAMILY_MODULE = new URL("../src/family.ts", import.meta.url).href;

function envelope(names: readonly string[]): FamilyQueryEnvelope {
  return {
    schema: "renown-family-query/1",
    baseFamily: "sarthak" as never,
    familyAlgorithm: "base_ascii_v1",
    occurrences: names.map((name, order) => ({
      ragId: `doc.rn#b${String(20 + order * 10)}-${String(27 + order * 10)}`,
      exactName: name as never,
      exactLexeme: name,
      modifier: null,
      baseFamily: "sarthak" as never,
      familyAlgorithm: "base_ascii_v1",
      targetId: "doc.rn#b14-80",
      targetKind: "sequence",
      order,
      span: {
        path: "doc.rn",
        startByte: 20 + order * 10,
        endByte: 27 + order * 10,
        startLine: 2,
        endLine: 2,
      },
      grammarVersion: "renown/1.1",
      provenance: {
        corpusRoot: "/corpus",
        documentPath: "doc.rn",
        occurrenceId: `doc.rn#b${String(20 + order * 10)}-${String(27 + order * 10)}`,
      },
    })),
  };
}

describe("Renown 1.1 virtual and physical family cards", () => {
  test("a singleton stays virtual and a second exact form materializes one lowercase card", () => {
    const root = mkdtempSync(join(tmpdir(), "renown-family-"));
    const singleton = materializeFamilyCard(envelope(["Sarthak"]), {
      corpusRoot: root,
      expectedDigest: null,
    });
    expect(singleton).toMatchObject({ ok: true, materialized: false, path: null });
    expect(existsSync(join(root, "lexemes"))).toBe(false);

    const two = materializeFamilyCard(envelope(["Sarthak", "sarthak"]), {
      corpusRoot: root,
      expectedDigest: null,
    });
    expect(two.ok).toBe(true);
    if (!two.ok || !two.materialized || two.path === null) return;
    expect(two.path).toBe(join(realpathSync(root), "lexemes", "sarthak.rn"));
    const stored = parseFamilyCard(readFileSync(two.path, "utf8"));
    expect(stored?.forms.map((form) => [form.id, form.exactName])).toEqual([
      ["form1", "Sarthak"],
      ["form2", "sarthak"],
    ]);
    expect(stored?.bindings.map((binding) => binding.state)).toEqual([
      "unresolved",
      "unresolved",
    ]);
    const converged = materializeFamilyCard(envelope(["Sarthak", "sarthak"]), {
      corpusRoot: root,
      expectedDigest: null,
    });
    expect(converged).toMatchObject({
      ok: true,
      materialized: true,
      path: two.path,
      digest: two.digest,
    });
  });

  test("sense identities coexist and definitions have independent append-only histories", () => {
    let card = virtualFamily(envelope(["Sarthak", "sarthak"]));
    card = appendFamilySense(card, { definition: "A person.", provenance: "human" });
    card = appendFamilySense(card, { definition: "A written form.", provenance: "human" });
    card = appendSenseDefinition(card, "sense1", "The named person.", "human-correction");
    expect(card.senses.map((sense) => sense.id)).toEqual(["sense1", "sense2"]);
    expect(card.senses[0]!.definitions.map((definition) => definition.id)).toEqual([
      "revision1",
      "revision2",
    ]);
    expect(card.senses[1]!.definitions.map((definition) => definition.id)).toEqual([
      "revision1",
    ]);

    const root = mkdtempSync(join(tmpdir(), "renown-family-sense-"));
    const materialized = materializeFamilyCard(envelope(["Sarthak"]), {
      corpusRoot: root,
      expectedDigest: null,
      card,
    });
    expect(materialized).toMatchObject({ ok: true, materialized: true });
  });

  test("family-card decoding is closed and requires the 1.1 directive", () => {
    const card = virtualFamily(envelope(["Sarthak", "sarthak"]));
    const encoded = `#!renown/1.1\n${JSON.stringify(card)}\n`;
    expect(parseFamilyCard(encoded)).not.toBeNull();
    expect(parseFamilyCard(encoded.replace("#!renown/1.1\n", "#!renown/1.1\r\n"))).not.toBeNull();
    expect(parseFamilyCard(encoded.replace("#!renown/1.1\n", ""))).toBeNull();
    expect(parseFamilyCard(encoded.replace('"schema":', '"unknown":true,"schema":'))).toBeNull();

    const withSense = appendFamilySense(card, { definition: "First.", provenance: "human" });
    const duplicateRevision = JSON.parse(JSON.stringify(withSense)) as Record<string, unknown>;
    const senses = duplicateRevision["senses"] as { definitions: unknown[] }[];
    senses[0]!.definitions.push(senses[0]!.definitions[0]);
    expect(parseFamilyCard(`#!renown/1.1\n${JSON.stringify(duplicateRevision)}\n`)).toBeNull();
  });

  test("exclusive lock failure is retryable and leaves the virtual family readable", () => {
    const root = mkdtempSync(join(tmpdir(), "renown-family-lock-"));
    mkdirSync(join(root, "lexemes"));
    const lock = join(root, "lexemes", ".sarthak.lock");
    const fd = openSync(lock, "wx");
    closeSync(fd);
    const outcome = materializeFamilyCard(envelope(["Sarthak", "sarthak"]), {
      corpusRoot: root,
      expectedDigest: null,
    });
    expect(outcome.ok).toBe(false);
    if (outcome.ok) return;
    expect(outcome.retryRecord).not.toBeNull();
    expect(existsSync(lock)).toBe(true);
    expect(outcome.card.forms).toHaveLength(2);
  });

  test("retry publication rejects a .renown symlink instead of escaping the corpus", () => {
    const root = mkdtempSync(join(tmpdir(), "renown-family-retry-root-"));
    const outside = mkdtempSync(join(tmpdir(), "renown-family-retry-outside-"));
    symlinkSync(outside, join(root, ".renown"), "dir");
    mkdirSync(join(root, "lexemes"));
    const lock = join(root, "lexemes", ".sarthak.lock");
    const fd = openSync(lock, "wx");
    closeSync(fd);

    const outcome = materializeFamilyCard(envelope(["Sarthak", "sarthak"]), {
      corpusRoot: root,
      expectedDigest: null,
    });
    expect(outcome.ok).toBe(false);
    if (outcome.ok) return;
    expect(outcome.retryRecord).toBeNull();
    expect(readdirSync(outside)).toEqual([]);
  });

  test("simultaneous creators converge to one lowercase card on the current filesystem", async () => {
    const root = mkdtempSync(join(tmpdir(), "renown-family-concurrent-"));
    const input = envelope(["Sarthak", "sarthak"]);
    const worker = `
      import { materializeFamilyCard } from ${JSON.stringify(FAMILY_MODULE)};
      await Bun.sleep(25);
      const outcome = materializeFamilyCard(${JSON.stringify(input)}, {
        corpusRoot: ${JSON.stringify(root)},
        expectedDigest: null,
      });
      process.stdout.write(JSON.stringify({ ok: outcome.ok, materialized: outcome.materialized }));
    `;
    const children = [0, 1].map(() => Bun.spawn([process.execPath, "-e", worker], {
      cwd: process.cwd(),
      stdout: "pipe",
      stderr: "pipe",
    }));
    const results = await Promise.all(children.map(async (child) => {
      const [exitCode, stdout, stderr] = await Promise.all([
        child.exited,
        new Response(child.stdout).text(),
        new Response(child.stderr).text(),
      ]);
      return { exitCode, stdout, stderr };
    }));
    expect(results.map((result) => result.exitCode)).toEqual([0, 0]);
    expect(results.map((result) => result.stderr)).toEqual(["", ""]);
    const outcomes = results.map((result) => JSON.parse(result.stdout) as { ok: boolean; materialized: boolean });
    expect(outcomes.some((outcome) => outcome.ok && outcome.materialized)).toBe(true);
    expect(outcomes.every((outcome) => outcome.ok || !outcome.materialized)).toBe(true);

    const directory = join(root, "lexemes");
    expect(readdirSync(directory).filter((name) => !name.startsWith("."))).toEqual(["sarthak.rn"]);
    const target = realpathSync(join(directory, "sarthak.rn"));
    expect(parseFamilyCard(readFileSync(target, "utf8"))?.forms).toHaveLength(2);
    const alternateCase = join(directory, "SARTHAK.rn");
    if (existsSync(alternateCase)) expect(realpathSync(alternateCase)).toBe(realpathSync(target));

    const converged = materializeFamilyCard(input, { corpusRoot: root, expectedDigest: null });
    expect(converged).toMatchObject({ ok: true, materialized: true, path: target });
  });
});

describe("non-blocking, honest sense resolution", () => {
  test("default does not call a resolver; best-guess ties by sense ID and stays provisional", async () => {
    let card = appendFamilySense(virtualFamily(envelope(["Sarthak"])), {
      definition: "First.",
      provenance: "human",
    });
    card = appendFamilySense(card, { definition: "Second.", provenance: "human" });
    let calls = 0;
    const resolver = {
      id: "fixture",
      version: "1",
      async resolve() {
        calls += 1;
        return [
          { senseId: "sense2" as const, score: 0.8, evidence: ["b"] },
          { senseId: "sense1" as const, score: 0.8, evidence: ["a"] },
        ];
      },
    };
    expect(await resolveFamilySenses(card, resolver)).toBe(card);
    expect(calls).toBe(0);
    const guessed = await resolveFamilySenses(card, resolver, {
      policy: "best-guess",
      now: () => "2026-08-18T00:00:00Z",
    });
    expect(calls).toBe(1);
    expect(guessed.bindings[0]).toMatchObject({
      state: "provisional",
      senseId: "sense1",
      alternatives: [{ senseId: "sense1" }, { senseId: "sense2" }],
    });
  });

  test("resolver failure degrades to unresolved and a later human correction records history", async () => {
    let card = appendFamilySense(virtualFamily(envelope(["Sarthak"])), {
      definition: "First.",
      provenance: "human",
    });
    card = await resolveFamilySenses(
      card,
      {
        id: "offline",
        version: "1",
        async resolve() {
          throw new Error("offline");
        },
      },
      { policy: "best-guess", now: () => "2026-08-18T00:00:00Z" },
    );
    expect(card.bindings[0]).toMatchObject({ state: "unresolved", senseId: null });
    const corrected = recordResolvedBinding(
      card,
      "binding1",
      "sense1",
      "human-review",
      "2026-08-18T01:00:00Z",
    );
    expect(corrected.bindings[0]).toMatchObject({ state: "resolved", senseId: "sense1" });
    expect(corrected.bindings[0]!.history).toHaveLength(1);
  });

  test("empty candidates and timeout both degrade to unresolved without throwing", async () => {
    const card = appendFamilySense(virtualFamily(envelope(["Sarthak"])), {
      definition: "First.",
      provenance: "human",
    });
    const empty = await resolveFamilySenses(
      card,
      { id: "empty", version: "1", async resolve() { return []; } },
      { policy: "best-guess", timeoutMs: 20 },
    );
    expect(empty.bindings[0]).toMatchObject({ state: "unresolved", senseId: null, alternatives: [] });

    const timedOut = await resolveFamilySenses(
      card,
      { id: "slow", version: "1", async resolve() { return new Promise(() => undefined); } },
      { policy: "best-guess", timeoutMs: 5 },
    );
    expect(timedOut.bindings[0]).toMatchObject({ state: "unresolved", senseId: null, alternatives: [] });
  });

  test("an unknown candidate fails closed and background resolution never overwrites a human resolution", async () => {
    let card = appendFamilySense(virtualFamily(envelope(["Sarthak"])), {
      definition: "First.",
      provenance: "human",
    });
    const unknown = await resolveFamilySenses(
      card,
      {
        id: "mixed",
        version: "1",
        async resolve() {
          return [
            { senseId: "sense1" as const, score: 1, evidence: ["known"] },
            { senseId: "sense999" as never, score: 0.5, evidence: ["unknown"] },
          ];
        },
      },
      { policy: "best-guess", now: () => "2026-08-18T00:00:00Z" },
    );
    expect(unknown.bindings[0]).toMatchObject({ state: "unresolved", senseId: null, alternatives: [] });

    card = recordResolvedBinding(card, "binding1", "sense1", "human-review", "2026-08-18T01:00:00Z");
    let calls = 0;
    const preserved = await resolveFamilySenses(
      card,
      {
        id: "background",
        version: "1",
        async resolve() {
          calls += 1;
          return [];
        },
      },
      { policy: "best-guess", now: () => "2026-08-18T02:00:00Z" },
    );
    expect(calls).toBe(0);
    expect(preserved.bindings[0]).toEqual(card.bindings[0]);
  });
});
