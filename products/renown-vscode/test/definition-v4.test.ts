import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { provablyFormOnly } from "../src/definition-card-save.js";
import { buildFrozenDefinitionSource } from "../src/definition-operations.js";
import { buildMintedCardSource } from "../src/registry-write.js";
import { loadRegistryEnvironment } from "../../../packages/renown-index/src/registry.js";
import { readCard } from "../../../packages/renown-identity/src/cards.js";

describe("append-only definition revisions", () => {
  test("only normalization-equivalent edits are provably form-only", () => {
    expect(provablyFormOnly("Café   customer", "Cafe\u0301 customer")).toBe(true);
    expect(provablyFormOnly("A buying organization", "The buying organization")).toBe(false);
    expect(provablyFormOnly("unchanged", "unchanged")).toBe(false);
  });

  test("the first definition replaces undefined with def-v1", () => {
    const placeholder = "# topic\n\nCurrent definition:\n\nundefined\n";
    const minted = buildMintedCardSource(placeholder, "A defined topic.");
    expect(minted.version).toBe(1);
    expect(minted.supersededVersion).toBeNull();
    expect(minted.source).toBe("# topic\n\nCurrent definition:\n\n{<A defined topic. ^def-v1(active)>}\n");
  });

  test("a narrow revision keeps prior prose and records validated drift metadata", () => {
    const first = "# topic\n\nCurrent definition:\n\n{<The full topic. ^def-v1(active)>}\n";
    const minted = buildMintedCardSource(first, "The film topic.", "narrow", {
      kind: "scope-narrowed",
      likelihood: "0.8",
      judge: "alex-smith",
      basis: "editorial-review",
    });
    expect(minted.version).toBe(2);
    expect(minted.supersededVersion).toBe(1);
    expect(minted.source).toContain("{<The film topic. ^def-v2(active)>}");
    expect(minted.source).toContain("{<The full topic. ^def-v1(superseded_by(def-v2),edit(narrow),drift(scope-narrowed[0.8](judge(alex-smith),basis(editorial-review))))>}");
  });

  test("split and merge sources read back as frozen identity cards", () => {
    const root = mkdtempSync(join(tmpdir(), "renown-definition-operations-v4-"));
    const vocabulary = JSON.parse(readFileSync(new URL("../../../conformance/fixtures/renown-identity/drift-vocabulary.json", import.meta.url), "utf8")) as Record<string, unknown>;
    writeFileSync(join(root, "renown-registry.json"), JSON.stringify({
      ...vocabulary,
      entities: {
        e_origin: { card: "entities/e_origin.rn" },
        "e_successor-a": { card: "entities/e_successor-a.rn" },
        "e_successor-b": { card: "entities/e_successor-b.rn" },
        e_target: { card: "entities/e_target.rn" },
      },
    }));
    const loaded = loadRegistryEnvironment(root, process.env);
    if (!loaded.ok) throw new Error("test registry did not load");
    const active = "# e_origin\n\nCurrent definition:\n\n{<Original identity. ^def-v1(active)>}\n";
    const judgment = { likelihood: "0.9", author: "alex-smith", basis: "editorial-review" };
    const split = buildFrozenDefinitionSource(active, "split", ["e_successor-a", "e_successor-b"], judgment);
    if (split === null) throw new Error("split source was not built");
    const splitCard = readCard(split, "entities/e_origin.rn", "e_origin" as never, loaded.environment);
    expect(splitCard.ok).toBe(true);
    if (splitCard.ok) {
      expect(splitCard.card.frozen).toBe(true);
      expect(splitCard.card.splitInto?.targets.map(String)).toEqual(["e_successor-a", "e_successor-b"]);
    }
    const merge = buildFrozenDefinitionSource(active, "merge", ["e_target"], judgment);
    if (merge === null) throw new Error("merge source was not built");
    const mergeCard = readCard(merge, "entities/e_origin.rn", "e_origin" as never, loaded.environment);
    expect(mergeCard.ok).toBe(true);
    if (mergeCard.ok) {
      expect(mergeCard.card.frozen).toBe(true);
      expect(String(mergeCard.card.mergedInto?.target)).toBe("e_target");
    }
  });
});
