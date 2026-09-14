import { describe, expect, test } from "bun:test";
import { parseMeshAddress, formatMeshAddress, resourceAddress, portableAddress } from "../src/address.ts";
import { projectDocument, OWNER_DISCLOSURE, contentDigest } from "../src/projection.ts";
import { authorLens, parseLens, lensIncludes } from "../src/lens.ts";

const house = `h-${"a".repeat(64)}`;
const identity = { houseId: house, kind: "documents" as const, id: "garden" };
const revision = "b".repeat(64);

describe("native resource identity", () => {
  test("local and house addresses preserve editions and reader selection", () => {
    const address = `trust://${house}/documents/garden?rev=${revision}&lens=reader&hue=evidence#passage-10-20`;
    expect(formatMeshAddress(parseMeshAddress(address))).toBe(address);
    expect(parseMeshAddress("trust://local/library").authorityKind).toBe("local");
    expect(parseMeshAddress("trust://garden.harbor/library").authorityKind).toBe("alias");
    expect(portableAddress(parseMeshAddress("trust://local/documents/garden"), identity)).toBe(resourceAddress(identity));
  });
  test("rejects traversal before URL normalization and never accepts credentials or ambiguous fields", () => {
    const invalid = ["trust://local/documents/../library", "trust://local/documents/%2e%2e", "trust://local/documents/%252e%252e", "trust://local/documents/a%2fb", "trust://u@local/library", "trust://local:80/library", "trust://local/library?token=secret", "trust://local/library?hue=read&hue=evidence", "trust://local/documents/garden#passage-1", "trust://local/documents/a/b", "trust://LOCAL/library", "trust://local/documents/a%00", "trust://local/documents/%5csecret", "trust://local/documents/a?rev=bad", "trust://h-not-a-key/library"];
    for (const address of invalid) expect(() => parseMeshAddress(address)).toThrow();
  });
  test("never treats the web URL origin string as house identity", () => {
    expect(new URL(resourceAddress(identity)).origin).toBe("null");
    expect(parseMeshAddress(resourceAddress(identity)).authority).toBe(house);
  });
});

describe("disclosure before all derived representations", () => {
  const source = "#!renown/1.1\n# Garden\n{<Visible café 🌿. {<secret-child-743 ^private ^secret-rag>} Closing claim. ^public>}\n{<Second statement. ^evidence>}\n";
  const publicPolicy = { documentRead: true, deniedTags: ["private"], deniedSequences: [], includedRoots: null };
  test("removes private descendants from source, ancestor text, scope tags and inspector metadata", () => {
    const projection = projectDocument(source, identity, [publicPolicy]);
    const serialized = JSON.stringify(projection);
    expect(serialized).not.toContain("secret-child-743");
    expect(serialized).not.toContain("secret-rag");
    expect(serialized).not.toContain("private");
    expect(projection.source).toContain("café 🌿");
    expect(projection.source).toContain("Closing claim");
    expect(projection.edition).toBe(contentDigest(projection.source));
    expect(projection.passages).toHaveLength(2);
    expect(serialized).not.toContain(contentDigest(source));
  });
  test("intersects every policy and refuses stale sequence references", () => {
    expect(() => projectDocument(source, identity, [])).toThrow("TRUST_DISCLOSURE_REQUIRED");
    expect(() => projectDocument(source, identity, [publicPolicy, { ...publicPolicy, documentRead: false }])).toThrow("TRUST_DENIED");
    expect(() => projectDocument(source, identity, [{ ...publicPolicy, deniedSequences: ["missing"] }])).toThrow("TRUST_DISCLOSURE_STALE");
    const projection = projectDocument(source, identity, [publicPolicy, { ...publicPolicy, deniedTags: ["evidence"] }]);
    expect(projection.source).not.toContain("Second statement");
  });
  test("selected roots never include unselected outside prose or denied ancestors", () => {
    const own = projectDocument(source, identity, [OWNER_DISCLOSURE]);
    const evidence = own.passages.find(passage => passage.written.some(tag => tag.name === "evidence"))!;
    const selected = projectDocument(source, identity, [{ ...publicPolicy, includedRoots: [evidence.sequenceId] }]);
    expect(selected.source).toContain("Second statement");
    expect(selected.source).not.toContain("Garden");
    expect(selected.source).not.toContain("café");
    const privateChild = own.passages.find(passage => passage.written.some(tag => tag.name === "private"))!;
    const denied = projectDocument(source, identity, [{ ...publicPolicy, includedRoots: [privateChild.sequenceId] }]);
    expect(denied.passages).toHaveLength(0);
  });
  test("does not give malformed Renown query semantics", () => {
    expect(() => projectDocument("{< broken", identity, [OWNER_DISCLOSURE])).toThrow();
  });
});

describe("Renown lenses", () => {
  test("round trips a reader-owned perspective and filters only disclosed tags", () => {
    const source = authorLens({ id: "reader", name: "My reading", include: ["evidence"], exclude: ["private"], order: "will", evaluatorHouse: house, hue: "evidence" });
    const lens = parseLens(source);
    expect(lens.evaluatorHouse).toBe(house);
    expect(lens.revision).toBe(contentDigest(source));
    const doc = projectDocument("{<An observation. ^evidence>}", identity, [OWNER_DISCLOSURE]);
    expect(lensIncludes(doc, lens)).toBe(true);
    expect(() => parseLens(source.replace(JSON.stringify(house), "none"))).toThrow("TRUST_WILL_HOUSE_REQUIRED");
  });
});
