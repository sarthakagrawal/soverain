import { describe, expect, test } from "bun:test";
import {
  BASE_FAMILY_ALGORITHM,
  RENOWN_1_1_DIRECTIVE,
  RENOWN_SUPPORTED_GRAMMAR_VERSIONS,
  baseAsciiV1,
  inspectRenownGrammarVersion,
  markdownProfile,
  parseDocument,
  occurrenceLexeme,
  stripDocument,
} from "../src/index.ts";

const options = { documentId: "bridge.rn" as never, profile: markdownProfile };

describe("Renown 1.1 versioning and case-aware atoms [ADR-0021]", () => {
  test("headerless files remain 1.0 and preserve existing parse/strip behavior", () => {
    const source = "{<legacy ^lowercase>}\n";
    expect(inspectRenownGrammarVersion(source)).toEqual({ grammarVersion: "renown/1.0", declared: false, directiveEnd: 0 });
    expect(parseDocument(source, options).ok).toBe(true);
    expect(stripDocument(source, options)).toMatchObject({ ok: true, output: "legacy\n" });
    expect(RENOWN_SUPPORTED_GRAMMAR_VERSIONS).toEqual(["renown/1.0", "renown/1.1"]);
  });

  test("recognizes only the exact byte-zero 1.1 directive line", () => {
    expect(inspectRenownGrammarVersion(`${RENOWN_1_1_DIRECTIVE}\ntext`)).toMatchObject({ grammarVersion: "renown/1.1", declared: true });
    expect(inspectRenownGrammarVersion(`${RENOWN_1_1_DIRECTIVE}\r\ntext`)).toMatchObject({ grammarVersion: "renown/1.1", declared: true });
    for (const source of [` ${RENOWN_1_1_DIRECTIVE}\n`, `\uFEFF${RENOWN_1_1_DIRECTIVE}\n`, `x\n${RENOWN_1_1_DIRECTIVE}\n`, `${RENOWN_1_1_DIRECTIVE} trailing\n`]) {
      expect(inspectRenownGrammarVersion(source).grammarVersion).toBe("renown/1.0");
    }
  });

  test("accepts case-distinct 1.1 atoms and erases only directive characters", () => {
    const source = `${RENOWN_1_1_DIRECTIVE}\n{<future ^Sarthak ^sarthak ^SARTHAK ^SarThak>}\n`;
    const parsed = parseDocument(source, options);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.grammarVersion).toBe("renown/1.1");
    expect([...parsed.graph.ragIds].map((id) => occurrenceLexeme(parsed.graph, id).name)).toEqual([
      "Sarthak",
      "sarthak",
      "SARTHAK",
      "SarThak",
    ]);
    const stripped = stripDocument(source, options);
    expect(stripped).toMatchObject({ ok: true, output: "\nfuture\n" });
  });

  test("untagged uppercase prose remains inert in a 1.1 document", () => {
    const source = `${RENOWN_1_1_DIRECTIVE}\nSarthak SARTHAK SarThak are ordinary prose here.\n`;
    const parsed = parseDocument(source, options);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.graph.ragIds.size).toBe(0);
    expect(stripDocument(source, options)).toMatchObject({
      ok: true,
      output: "\nSarthak SARTHAK SarThak are ordinary prose here.\n",
    });
  });

  test("base_ascii_v1 is ASCII-only, deterministic, idempotent, and exact identity stays separate", () => {
    expect(BASE_FAMILY_ALGORITHM).toBe("base_ascii_v1");
    for (const exact of ["Sarthak", "sarthak", "SARTHAK", "SarThak"] as const) {
      const projected = baseAsciiV1(exact as never);
      expect(projected).toBe("sarthak");
      expect(baseAsciiV1(projected as never)).toBe(projected);
    }
    expect(baseAsciiV1("ASCII-é_I" as never)).toBe("ascii-é_i");
    expect(baseAsciiV1("I" as never)).toBe("i");
    expect(baseAsciiV1("I" as never)).not.toBe("I".toLocaleLowerCase("tr"));
  });

  test("projection properties hold over a generated corpus and its occurrence bag", () => {
    const atoms: string[] = [];
    for (const first of ["a", "Z", "I", "m"]) {
      for (const middle of ["", "-Word", "_2", "-UPPER_19"]) atoms.push(`${first}${middle}`);
    }
    const projected = atoms.map((atom) => baseAsciiV1(atom as never));
    for (let index = 0; index < atoms.length; index += 1) {
      const atom = atoms[index]!;
      const family = projected[index]!;
      expect(baseAsciiV1(atom as never)).toBe(family);
      expect(baseAsciiV1(family as never)).toBe(family);
      expect(/^[a-z]+(?:[-_](?:[a-z]+|[0-9]+))*$/.test(family)).toBe(true);
    }
    const bag = [...atoms, ...atoms.slice(0, 7), atoms[0]!];
    const individualCounts = new Map<string, number>();
    for (const atom of bag) {
      const family = baseAsciiV1(atom as never);
      individualCounts.set(family, (individualCounts.get(family) ?? 0) + 1);
    }
    expect([...individualCounts.values()].reduce((sum, count) => sum + count, 0)).toBe(bag.length);
    expect(bag.map((atom) => baseAsciiV1(atom as never))).toHaveLength(bag.length);
  });

  test("uppercase follows the existing separator and meta-tree rules without repair", () => {
    const valid = `${RENOWN_1_1_DIRECTIVE}\n{<x ^Root_2(Child-A[1],META{2,1}) ^Other>}\n`;
    expect(parseDocument(valid, options).ok).toBe(true);
    for (const malformed of [
      `${RENOWN_1_1_DIRECTIVE}\n{<x ^-Upper>}\n`,
      `${RENOWN_1_1_DIRECTIVE}\n{<x ^Upper--Case>}\n`,
      `${RENOWN_1_1_DIRECTIVE}\n{<x ^Upper_(Child)>}\n`,
    ]) expect(parseDocument(malformed, options).ok).toBe(false);
  });

  test("deep uppercase meta-trees retain bounded deterministic parsing and fail loudly when unbalanced", () => {
    let tree = "Leaf";
    for (let depth = 0; depth < 256; depth += 1) tree = `Node_${String(depth)}(${tree})`;
    const source = `${RENOWN_1_1_DIRECTIVE}\n{<deep ^${tree}>}\n`;
    const parsed = parseDocument(source, options);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.graph.ragIds.size).toBe(257);
    expect(parseDocument(source.replace(/\)>}\n$/, ">}\n"), options).ok).toBe(false);
  });
});
