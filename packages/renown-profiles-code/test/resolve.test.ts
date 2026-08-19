/**
 * Red-phase suite for packages/renown-profiles-code/src/resolve.ts — dispatch
 * and the package surface (subtask 2 of the resolve task; writes
 * `src/index.ts` `[ADR-0007]`, the §0.5 single writer).
 * Contract: specs/contracts/r1-interfaces.md §3.3 — `codeProfileByName`,
 * `profileForPathExtended` (H10: compound `.x.rn` selects by penultimate
 * extension; plain code extensions direct; everything else falls through to
 * M1 `profileForPath`), `hostParserFor` (the §3.4.4 structural seam: total
 * dispatch including the M1 fall-through, null when nothing dispatches),
 * `RenownProfilesError`/RpCode, and the flat `src/index.ts` re-export of the
 * whole §3.3 surface. Normative: renown-spec-1.0.md §2.2 H10.
 *
 * Single subtask (resolve st2): 7 tests must pass.
 */
import { describe, test, expect } from "bun:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { markdownProfile, parseDocument } from "@soverain/renown-core";
import * as R from "../src/resolve.ts";
import * as PKG from "../src/index.ts";

const TS_DIR = new URL("../../../conformance/fixtures/renown-profiles/ts/", import.meta.url);
const PY_DIR = new URL("../../../conformance/fixtures/renown-profiles/py/", import.meta.url);
const text = (dir: URL, name: string): string => readFileSync(fileURLToPath(new URL(name, dir)), "utf8");

const rec = (value: unknown): Record<string, unknown> => value as Record<string, unknown>;

describe("codeProfileByName and profileForPathExtended (§3.3, H10)", () => {
  test("codeProfileByName resolves the two code profiles and rejects everything else with null", () => {
    expect(rec(R.codeProfileByName("ts-js"))?.name).toBe("ts-js");
    expect(rec(R.codeProfileByName("python"))?.name).toBe("python");
    expect(R.codeProfileByName("markdown")).toBeNull();
    expect(R.codeProfileByName("cobol")).toBeNull();
    expect(R.codeProfileByName("")).toBeNull();
  });

  test("plain code extensions dispatch directly; compound `.x.rn` selects by penultimate extension", () => {
    for (const path of ["a.ts", "b.tsx", "c.mts", "d.cjs", "e.jsx", "f.js", "g.mjs", "h.cts"]) {
      expect(rec(R.profileForPathExtended(path))?.name).toBe("ts-js");
    }
    for (const path of ["a.py", "b.pyi"]) {
      expect(rec(R.profileForPathExtended(path))?.name).toBe("python");
    }
    expect(rec(R.profileForPathExtended("src/x.ts.rn"))?.name).toBe("ts-js");
    expect(rec(R.profileForPathExtended("pkg/y.py.rn"))?.name).toBe("python");
  });

  test("everything else falls through to M1: `.rn` stays markdown, `.txt` stays text, unknown is null", () => {
    expect(rec(R.profileForPathExtended("notes.rn"))?.name).toBe("markdown");
    expect(rec(R.profileForPathExtended("doc.md"))?.name).toBe("markdown");
    expect(rec(R.profileForPathExtended("plain.txt"))?.name).toBe("text");
    expect(R.profileForPathExtended("mystery.xyz")).toBeNull();
    expect(R.profileForPathExtended("no-extension")).toBeNull();
  });
});

describe("hostParserFor — the §3.4.4 structural seam", () => {
  test("code paths yield a DocumentParser over parseHostDocument, in host coordinates", () => {
    const parser = R.hostParserFor("annotated.ts.rn");
    expect(parser).not.toBeNull();
    expect(parser!.profileName).toBe("ts-js");
    const source = text(TS_DIR, "annotated.ts.rn");
    const outcome = parser!.parse(source, "annotated.ts.rn" as never) as {
      ok: boolean;
      graph?: { sequences: ReadonlyMap<string, { span: { startByte: number; endByte: number } | null; virtualKind: string | null }>; ragIds: ReadonlySet<string> };
    };
    expect(outcome.ok).toBe(true);
    const rags = new Set(outcome.graph!.ragIds);
    const sequenceNodes = [...outcome.graph!.sequences.entries()].filter(
      ([id, node]) => node.virtualKind === null && !rags.has(id),
    );
    expect(sequenceNodes.length).toBe(3);
    for (const [, node] of sequenceNodes) {
      const slice = source.slice(node.span!.startByte, node.span!.endByte);
      expect(slice.startsWith("{<")).toBe(true);
      expect(slice.endsWith(">}")).toBe(true);
    }
  });

  test("M1-native paths wrap profileForPath + parseDocument; nothing dispatches to null", () => {
    const parser = R.hostParserFor("note.md");
    expect(parser).not.toBeNull();
    expect(parser!.profileName).toBe("markdown");
    const source = "a note {<with a wink ^wink5>}\n";
    const viaSeam = parser!.parse(source, "note.md" as never) as { ok: boolean; graph?: { sequences: ReadonlyMap<string, unknown> } };
    const direct = parseDocument(source, { documentId: "note.md" as never, profile: markdownProfile });
    expect(viaSeam.ok).toBe(true);
    expect(direct.ok).toBe(true);
    if (viaSeam.ok && direct.ok) {
      expect([...viaSeam.graph!.sequences.keys()].sort()).toEqual([...direct.graph.sequences.keys()].sort() as never);
    }
    expect(R.hostParserFor("mystery.xyz")).toBeNull();
    expect(R.hostParserFor("no-extension")).toBeNull();
  });

  test("the python seam parses annotated.py.rn: the docstring's deadpan carries confidence[0.7]", () => {
    const parser = R.hostParserFor("annotated.py.rn");
    expect(parser).not.toBeNull();
    expect(parser!.profileName).toBe("python");
    const source = text(PY_DIR, "annotated.py.rn");
    const outcome = parser!.parse(source, "annotated.py.rn" as never) as {
      ok: boolean;
      graph?: unknown;
    };
    expect(outcome.ok).toBe(true);
    const graph = outcome.graph as {
      sequences: ReadonlyMap<string, { sequence: readonly [string | null, string, readonly string[]] }>;
      ragIds: ReadonlySet<string>;
    };
    const deadpanId = [...graph.ragIds].find((id) => graph.sequences.get(id)!.sequence[1].startsWith("deadpan"))!;
    expect(deadpanId).toBeDefined();
    const metaIds = graph.sequences.get(deadpanId)!.sequence[2];
    expect(metaIds.length).toBe(1);
    expect(graph.sequences.get(metaIds[0]!)!.sequence[1]).toBe("confidence[0.7]");
  });

  test("every code host accepts all four 1.1 forms and erases only directive/tag syntax", () => {
    for (const [path, comment, profile] of [
      ["future.ts.rn", "//", R.tsJsProfile],
      ["future.py.rn", "#", R.pythonProfile],
    ] as const) {
      const source = `#!renown/1.1\n${comment} {<future ^Sarthak ^sarthak ^SARTHAK ^SarThak>}\n`;
      const parser = R.hostParserFor(path)!;
      const parsed = parser.parse(source, path as never);
      expect(parsed.ok).toBe(true);
      if (parsed.ok) {
        expect(parsed.grammarVersion).toBe("renown/1.1");
        expect([...parsed.graph.ragIds].map((id) => parsed.graph.sequences.get(id)!.sequence[1])).toEqual([
          "Sarthak",
          "sarthak",
          "SARTHAK",
          "SarThak",
        ]);
      }
      const stripped = R.stripHostDocument(source, path as never, profile);
      expect(stripped).toMatchObject({ ok: true, output: `\n${comment} future\n` });
    }
  });
});

describe("the package surface (§3.3, §0.5)", () => {
  test("src/index.ts re-exports the whole §3.3 surface flat; RenownProfilesError is an Error class; hostile input never throws", () => {
    for (const name of [
      "tsJsProfile",
      "pythonProfile",
      "codeProfileByName",
      "profileForPathExtended",
      "parseHostDocument",
      "stripHostDocument",
      "hostParserFor",
      "RenownProfilesError",
    ]) {
      expect((PKG as Record<string, unknown>)[name]).toBeDefined();
    }
    expect((PKG as Record<string, unknown>)["tsJsProfile"]).toBe(R.tsJsProfile as never);
    expect(typeof R.RenownProfilesError).toBe("function");
    expect(Object.getPrototypeOf(R.RenownProfilesError.prototype)).toBe(Error.prototype);
    const broken = text(TS_DIR, "unterminated.ts");
    const parseHost = R.parseHostDocument as unknown as (s: string, d: string, p: unknown) => { ok: boolean };
    expect(() => parseHost(broken, "unterminated.ts", R.tsJsProfile)).not.toThrow();
    expect(parseHost(broken, "unterminated.ts", R.tsJsProfile).ok).toBe(false);
  });
});
