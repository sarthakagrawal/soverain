/**
 * Red-phase suite for packages/renown-identity/src/cards.ts — subtask 1:
 * entity cards as ordinary renown documents with an identity reading.
 * Contract: specs/contracts/r2-interfaces.md §2.1 (canonical card layout in
 * the frozen grammar — `same-as[p](x,…)` per the §8 deviation record; version
 * sequences def-v1..def-vN contiguous; active marker vs frozen; edit-kind
 * records with drift subtrees; identity classes as maximal clarify runs
 * labeled by earliest member; handle-level judgments incl. the binds subject
 * id extracted from prose via /\S+#b\d+-\d+/; frozen ⇔ split-into/merged-into
 * present), §2.8 (vocabulary), §5 (RI codes). Fixture:
 * conformance/fixtures/renown-identity/entity-corpus [ADR-0008].
 *
 * Subtask 1 of 2: 6 tests must pass (11 for the task).
 */
import { describe, test, expect } from "bun:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseRegistryFile, mergeRegistryLayers, EMPTY_ENVIRONMENT } from "@soverain/renown-index";
import * as M from "../src/cards.ts";

const CORPUS = new URL("../../../conformance/fixtures/renown-identity/entity-corpus/", import.meta.url);
const read = (rel: string): string => readFileSync(fileURLToPath(new URL(rel, CORPUS)), "utf8");

function environment() {
  const layer = parseRegistryFile(read("renown-registry.json"));
  if (!layer.ok) throw new Error("fixture registry failed to parse");
  const merged = mergeRegistryLayers([layer.layer]);
  if (!merged.ok) throw new Error("fixture environment failed to merge");
  return merged.environment;
}

const env = environment();

function okCard(rel: string, handle: string): M.EntityCard {
  const outcome = M.readCard(read(rel), rel, handle as never, env);
  if (!outcome.ok) throw new Error(`expected ok card ${rel}: ${JSON.stringify(outcome.findings)}`);
  return outcome.card;
}

describe("the acme card: clarify chain, narrow drift, judgments (§2.1)", () => {
  test("versions def-v1..def-v3 read with texts, active marker, supersession, and edit kinds", () => {
    const card = okCard("entities/e_acme-corp.rn", "e_acme-corp");
    expect(card.versions.length).toBe(3);
    const [v1, v2, v3] = [...card.versions].sort((a, b) => a.n - b.n);
    expect(v1!.atom).toBe("def-v1");
    expect(v1!.text).toBe("Acme Corp, the US industrial holding company based in Toledo.");
    expect(v1!.active).toBe(false);
    expect(v1!.supersededBy).toBe(2);
    expect(v1!.editKind).toBe("clarify");
    expect(v1!.drift).toEqual([]);
    expect(v2!.supersededBy).toBe(3);
    expect(v2!.editKind).toBe("narrow");
    expect(v3!.active).toBe(true);
    expect(v3!.supersededBy).toBeNull();
    expect(v3!.editKind).toBeNull();
    expect(card.frozen).toBe(false);
    // The narrow edit's drift annotation carries kind, likelihood, judge, basis.
    expect(v2!.drift.length).toBe(1);
    expect(v2!.drift[0]).toEqual({
      kind: "scope-narrowed",
      likelihood: "0.8",
      judge: "model-x_2026-08",
      basis: "eu-subsidiary-divested",
    } as never);
  });

  test("identity classes are maximal clarify runs labeled by their earliest member", () => {
    const card = okCard("entities/e_acme-corp.rn", "e_acme-corp");
    expect(card.classes).toEqual([
      { label: "def-v1", members: ["def-v1", "def-v2"] },
      { label: "def-v3", members: ["def-v3"] },
    ] as never);
  });

  test("same-as and binds judgments are read with graded likelihoods and the prose-extracted subject id", () => {
    const card = okCard("entities/e_acme-corp.rn", "e_acme-corp");
    expect(card.sameAs.length).toBe(2);
    const eu = card.sameAs.find((j) => String(j.target) === "e_acme-corp-eu")!;
    expect(eu.likelihood).toBe("0.35");
    expect(eu.judge).toBe("model-x_2026-08");
    const us = card.sameAs.find((j) => String(j.target) === "e_acme-corp-us")!;
    expect(us.likelihood).toBe("0.85");
    expect(card.binds.length).toBe(1);
    expect(card.binds[0]!.version).toBe("def-v1");
    expect(card.binds[0]!.likelihood).toBe("0.9");
    expect(card.binds[0]!.ragId).toBe("docs/field-log.md#b122-133");
    expect(card.splitInto).toBeNull();
    expect(card.mergedInto).toBeNull();
  });
});

describe("the frozen river card and scaffolding (§2.1 rules 2, 5)", () => {
  test("a split-into judgment freezes the handle: zero active, terminal split edit with drift", () => {
    const card = okCard("entities/e_river-lab.rn", "e_river-lab");
    expect(card.frozen).toBe(true);
    expect(card.versions.length).toBe(2);
    expect(card.versions.every((v) => !v.active)).toBe(true);
    const v2 = card.versions.find((v) => v.n === 2)!;
    expect(v2.editKind).toBe("split");
    expect(v2.drift[0]!.kind).toBe("referent-split");
    expect(v2.drift[0]!.likelihood).toBe("0.9");
    expect(card.splitInto).not.toBeNull();
    expect(card.splitInto!.targets.map(String)).toEqual(["e_river-a", "e_river-b"]);
    expect(card.splitInto!.effective).toBe("def-v2");
    expect(card.classes).toEqual([
      { label: "def-v1", members: ["def-v1"] },
      { label: "def-v2", members: ["def-v2"] },
    ] as never);
  });

  test("scaffoldCardSource emits a template that reads back as a one-version active card", () => {
    const source = M.scaffoldCardSource("e_fresh-handle" as never, "org");
    const outcome = M.readCard(source, "entities/e_fresh-handle.rn", "e_fresh-handle" as never, env);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.card.versions.length).toBe(1);
    expect(outcome.card.versions[0]!.atom).toBe("def-v1");
    expect(outcome.card.versions[0]!.active).toBe(true);
    expect(outcome.card.frozen).toBe(false);
    const kindless = M.scaffoldCardSource("prop_fresh-claim" as never, null);
    expect(M.readCard(kindless, "entities/prop_fresh-claim.rn", "prop_fresh-claim" as never, env).ok).toBe(true);
  });
});

describe("failure honesty (§2.1, §2.8)", () => {
  test("structure violations and RN006-dirty cards fail closed with findings; undeclared vocabulary stays legal", () => {
    // Two actives on an unfrozen handle: structural findings, not silence.
    const twoActive = M.readCard(
      "# e_twice\n\n{<First. ^def-v1(active)>}\n\n{<Second. ^def-v2(active)>}\n",
      "entities/e_twice.rn",
      "e_twice" as never,
      env,
    );
    expect(twoActive.ok).toBe(false);
    expect(twoActive.findings.length).toBeGreaterThan(0);
    // A bare same-as violates the required drift vocabulary (RN006) under the fixture environment.
    const bare = M.readCard(
      "# e_bare\n\n{<Unfounded relation. ^same-as(e_acme-corp)>}\n\n{<Def. ^def-v1(active)>}\n",
      "entities/e_bare.rn",
      "e_bare" as never,
      env,
    );
    expect(bare.ok).toBe(false);
    // The same card under an empty environment parses: undeclared tags never violate (m2 §2.2.3).
    const underEmpty = M.readCard(
      "# e_bare\n\n{<Unfounded relation. ^same-as(e_acme-corp)>}\n\n{<Def. ^def-v1(active)>}\n",
      "entities/e_bare.rn",
      "e_bare" as never,
      EMPTY_ENVIRONMENT,
    );
    expect(underEmpty.ok).toBe(true);
  });
});
