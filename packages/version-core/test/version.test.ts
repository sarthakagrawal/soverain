import { describe, expect, test } from "bun:test";
import fc from "fast-check";
import {
  apply,
  between,
  blake3Hex,
  canonicalVersion,
  checkDeskInvariants,
  checkVersionInvariants,
  checkWritingInvariants,
  contentIdOf,
  decodeVersionCanonical,
  desk,
  encodeVersionCanonical,
  heads,
  versionIdOf,
  versionEqual,
  was,
  writing,
  type DeskId,
  type ContentId,
  type Version,
  type VersionId,
} from "../src/testing.ts";

class MemoryReader {
  readonly values = new Map<VersionId, Version>();

  put(value: Version): VersionId {
    const id = versionIdOf(value);
    this.values.set(id, canonicalVersion(value));
    return id;
  }

  getVersion(id: VersionId): Version | null {
    return this.values.get(id) ?? null;
  }
}

describe("BLAKE3", () => {
  test("matches the reference vectors", () => {
    expect(blake3Hex(new Uint8Array())).toBe("af1349b9f5f9a1a6a0404dea36dcc9499bcb25c9adc112b7cc9a93cae41f3262");
    expect(blake3Hex(new TextEncoder().encode("abc"))).toBe("6437b3ac38465133ffb63b75273a8db548c558465d79db03fd359c6cd5bd9d85");
  });

  test("matches the upstream vectors across chunk boundaries", () => {
    const vectors = [
      [1_023, "10108970eeda3eb932baac1428c7a2163b0e924c9a9e25b35bba72b28f70bd11"],
      [1_024, "42214739f095a406f3fc83deb889744ac00df831c10daa55189b5d121c855af7"],
      [1_025, "d00278ae47eb27b34faecf67b4fe263f82d5412916c1ffd97c8cb7fb814b8444"],
      [2_048, "e776b6028c7cd22a4d0ba182a8bf62205d2ef576467e838ed6f2529b85fba24a"],
      [4_097, "9b4052b38f1c5fc8b1f9ff7ac7b27cd242487b3d890d15c96a1c25b8aa0fb995"],
    ] as const;
    for (const [length, expected] of vectors) {
      const input = Uint8Array.from({ length }, (_, index) => index % 251);
      expect(blake3Hex(input)).toBe(expected);
    }
  });
});

describe("versions", () => {
  test("canonical encoding has a frozen domain-separated binary layout", () => {
    const value = "11".repeat(32) as ContentId;
    const first = "22".repeat(32) as VersionId;
    const second = "33".repeat(32) as VersionId;
    const tuple = [null, value, [second, first]] as const;
    const expected = [
      Buffer.from("soverain/version@1\0", "utf8").toString("hex"),
      "00",
      "00".repeat(32),
      "11".repeat(32),
      "00000002",
      "22".repeat(32),
      "33".repeat(32),
    ].join("");
    const encoded = encodeVersionCanonical(tuple);
    expect(Buffer.from(encoded).toString("hex")).toBe(expected);
    expect(decodeVersionCanonical(encoded)).toEqual([null, value, [first, second]]);
    expect(versionIdOf(tuple)).toBe("435e2ca4c3764b0b8d389ab92f08f1e89332907af1bb409c6f06353486ddfde0");
  });

  test("canonical decoding rejects every ambiguous binary form", () => {
    const prefixLength = new TextEncoder().encode("soverain/version@1\0").length;
    const value = "11".repeat(32) as ContentId;
    const first = "22".repeat(32) as VersionId;
    const second = "33".repeat(32) as VersionId;
    const encoded = encodeVersionCanonical([null, value, [first, second]]);
    const changed = (index: number, byte: number): Uint8Array => {
      const result = encoded.slice();
      result[index] = byte;
      return result;
    };
    expect(() => decodeVersionCanonical(changed(0, encoded[0] === 0 ? 1 : 0))).toThrow("domain prefix");
    expect(() => decodeVersionCanonical(changed(prefixLength, 2))).toThrow("antecedent flag");
    expect(() => decodeVersionCanonical(changed(prefixLength + 1, 1))).toThrow("null antecedent payload");
    expect(() => decodeVersionCanonical(encoded.slice(0, -1))).toThrow("encoding length");
    expect(() => decodeVersionCanonical(Uint8Array.from([...encoded, 0]))).toThrow("encoding length");

    const firstMemberOffset = prefixLength + 1 + 32 + 32 + 4;
    const duplicate = encoded.slice();
    duplicate.set(duplicate.subarray(firstMemberOffset, firstMemberOffset + 32), firstMemberOffset + 32);
    expect(() => decodeVersionCanonical(duplicate)).toThrow("duplicate");
    const unordered = encoded.slice();
    unordered.set(encoded.subarray(firstMemberOffset + 32, firstMemberOffset + 64), firstMemberOffset);
    unordered.set(encoded.subarray(firstMemberOffset, firstMemberOffset + 32), firstMemberOffset + 32);
    expect(() => decodeVersionCanonical(unordered)).toThrow("member order");
  });

  test("canonical encoding is stable and round-trips", () => {
    fc.assert(fc.property(fc.uint8Array(), (bytes) => {
      const made = writing(null, bytes);
      expect(contentIdOf(bytes)).toBe(made.contentId);
      expect(decodeVersionCanonical(encodeVersionCanonical(made.version))).toEqual(made.version);
      expect(versionIdOf(made.version)).toBe(made.id);
    }));
  });

  test("canonical tuple equality and VersionId equality are equivalent for generated writings", () => {
    fc.assert(fc.property(fc.uint8Array(), fc.uint8Array(), (leftBytes, rightBytes) => {
      const left = writing(null, leftBytes);
      const right = writing(null, rightBytes);
      const sameTuple = Buffer.from(encodeVersionCanonical(left.version))
        .equals(Buffer.from(encodeVersionCanonical(right.version)));
      expect(left.id === right.id).toBe(sameTuple);
      expect(versionEqual(left.version, right.version)).toBe(sameTuple);
    }));
  });

  test("desks are versions of versions and member order is canonical", () => {
    const reader = new MemoryReader();
    const first = writing(null, new TextEncoder().encode("first"));
    const second = writing(first.id, new TextEncoder().encode("second"));
    reader.put(first.version);
    reader.put(second.version);
    const rule = contentIdOf(new TextEncoder().encode("rule"));
    const one = desk(null, rule, [second.id, first.id, second.id]);
    reader.put(one.version);
    expect(one.version[2]).toEqual([first.id, second.id].sort());
    expect(checkVersionInvariants(reader, [one.id]).ok).toBe(true);
  });

  test("the order, delta, and application reconstruct every target in was", () => {
    const reader = new MemoryReader();
    const a = writing(null, new TextEncoder().encode("a"));
    const b = writing(a.id, new TextEncoder().encode("b"));
    const c = writing(b.id, new TextEncoder().encode("c"));
    reader.put(a.version);
    reader.put(b.version);
    reader.put(c.version);
    expect(was(reader, c.id)).toEqual([c.id, b.id, a.id]);
    expect(heads(reader, [a.id, b.id, c.id])).toEqual([c.id]);
    for (const target of [b.id, c.id]) {
      expect(versionIdOf(apply(a.version, between(reader, a.id, target)))).toBe(target);
    }
  });

  test("heads returns the maximal antichain of a branched line", () => {
    const reader = new MemoryReader();
    const root = writing(null, new TextEncoder().encode("root"));
    const left = writing(root.id, new TextEncoder().encode("left"));
    const right = writing(root.id, new TextEncoder().encode("right"));
    reader.put(root.version);
    reader.put(left.version);
    reader.put(right.version);
    expect(heads(reader, [root.id, left.id, right.id, root.id, left.id]))
      .toEqual([left.id, right.id].sort());
  });

  test("the six version invariants hold under generated chains", () => {
    fc.assert(fc.property(fc.array(fc.uint8Array(), { minLength: 1, maxLength: 24 }), (values) => {
      const reader = new MemoryReader();
      const writings = [] as { readonly id: VersionId; readonly version: Version }[];
      for (const bytes of values) {
        const made = writing(writings.at(-1)?.id ?? null, bytes);
        reader.put(made.version);
        writings.push(made);
      }
      const rule = contentIdOf(new TextEncoder().encode("generated desk rule"));
      const first = desk(null, rule, writings.slice(0, Math.ceil(writings.length / 2)).map((entry) => entry.id));
      reader.put(first.version);
      const second = desk(first.id, rule, writings.map((entry) => entry.id));
      reader.put(second.version);

      expect(checkVersionInvariants(reader, [second.id]).ok).toBe(true);
      expect(checkDeskInvariants(reader, [second.id]).ok).toBe(true);
      expect(checkWritingInvariants(reader, writings.map((entry) => entry.id)).ok).toBe(true);
      expect(versionEqual(second.version, canonicalVersion(second.version))).toBe(true);
      expect(versionIdOf(apply(first.version, between(reader, first.id, second.id)))).toBe(second.id);
      for (let from = 0; from < writings.length; from += 1) {
        for (let to = from; to < writings.length; to += 1) {
          expect(versionIdOf(apply(writings[from]!.version, between(reader, writings[from]!.id, writings[to]!.id))))
            .toBe(writings[to]!.id);
        }
      }
    }));
  });

  test("typed invariant checks reject malformed desk and writing restrictions", () => {
    const reader = new MemoryReader();
    const member = writing(null, new TextEncoder().encode("member"));
    reader.put(member.version);
    const firstRule = contentIdOf(new TextEncoder().encode("first rule"));
    const secondRule = contentIdOf(new TextEncoder().encode("second rule"));
    const firstDesk = desk(null, firstRule, [member.id]);
    reader.put(firstDesk.version);
    const wrongLine = desk(firstDesk.id, secondRule, [member.id]);
    reader.put(wrongLine.version);
    expect(checkDeskInvariants(reader, [wrongLine.id as DeskId]).ok).toBe(false);
    expect(checkWritingInvariants(reader, [firstDesk.id]).ok).toBe(false);
  });
});
