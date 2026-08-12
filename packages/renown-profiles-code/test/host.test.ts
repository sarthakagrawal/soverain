/**
 * Red-phase suite for packages/renown-profiles-code/src/host.ts — the §3.0
 * wrapper engine (subtask 1 of the resolve task).
 * Contract: specs/contracts/r1-interfaces.md §3.0 — content assembly (H3
 * joins: block lines by `\n`, consecutive blocks by one blank line), ONE core
 * parse over the content stream, remap to host coordinates with ids
 * recomputed from remapped spans (§5.4.1: id = path#b{start}-{end} holds
 * corpus-wide), RNL01 passthrough with remapped spans, the inherited
 * divergence rule (RN008 over the content stream), and host-shaped strip
 * (§3.0.5): 1:1 line redistribution, `prefix.trimEnd() + suffix.trimStart()`
 * for emptied lines (the §7.2 rule), unchanged bytes copied verbatim (G11),
 * line count preserved (G12/H8). Normative: renown-spec-1.0.md §2.2 H1–H9,
 * §7.2, §10.2 G10–G12.
 *
 * Single subtask (resolve st1): 7 tests must pass.
 */
import { describe, test, expect } from "bun:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { occurrenceLexeme } from "@soverain/renown-core";
import { parseHostDocument, stripHostDocument } from "../src/host.ts";
import { tsJsProfile } from "../src/ts-js.ts";
import { pythonProfile } from "../src/python.ts";

const TS_DIR = new URL("../../../conformance/fixtures/renown-profiles/ts/", import.meta.url);
const PY_DIR = new URL("../../../conformance/fixtures/renown-profiles/py/", import.meta.url);
const text = (dir: URL, name: string): string => readFileSync(fileURLToPath(new URL(name, dir)), "utf8");

type NodeRecord = {
  readonly id: string;
  readonly sequence: readonly [string | null, string, readonly string[]];
  readonly span: { readonly startByte: number; readonly endByte: number; readonly startLine: number; readonly endLine: number } | null;
  readonly virtualKind: string | null;
};

function okParse(source: string, documentId: string, profile: unknown) {
  const parse = parseHostDocument as unknown as (s: string, d: string, p: unknown) => {
    ok: boolean;
    graph?: { sequences: ReadonlyMap<string, NodeRecord>; ragIds: ReadonlySet<string> };
    lints?: readonly { code: string; span: { startByte: number } | null }[];
    diagnostics?: readonly { code: string }[];
  };
  const outcome = parse(source, documentId, profile);
  if (!outcome.ok) throw new Error(`expected ok host parse: ${JSON.stringify(outcome.diagnostics)}`);
  return outcome as { ok: true } & Required<Pick<ReturnType<typeof parse>, "graph" | "lints">>;
}

function okStrip(source: string, documentId: string, profile: unknown): string {
  const strip = stripHostDocument as unknown as (s: string, d: string, p: unknown) => {
    ok: boolean;
    output?: string;
    diagnostics?: readonly { code: string }[];
  };
  const outcome = strip(source, documentId, profile);
  if (!outcome.ok) throw new Error(`expected ok host strip: ${JSON.stringify(outcome.diagnostics)}`);
  return outcome.output!;
}

describe("parseHostDocument — host coordinates (§3.0.4)", () => {
  test("remapped ids are span-derived, sequence slices are delimiter-framed, rag slices are lexemes", () => {
    const source = text(TS_DIR, "annotated.ts.rn");
    const { graph } = okParse(source, "annotated.ts.rn", tsJsProfile);
    const nonVirtual = [...graph.sequences.values()].filter((node) => node.virtualKind === null);
    const rags = new Set(graph.ragIds);
    const sequenceNodes = nonVirtual.filter((node) => !rags.has(node.id));
    expect(sequenceNodes.length).toBe(3);
    for (const node of nonVirtual) {
      expect(node.span).not.toBeNull();
      expect(node.id).toBe(`annotated.ts.rn#b${node.span!.startByte}-${node.span!.endByte}`);
    }
    for (const node of sequenceNodes) {
      const slice = source.slice(node.span!.startByte, node.span!.endByte);
      expect(slice.startsWith("{<")).toBe(true);
      expect(slice.endsWith(">}")).toBe(true);
    }
    for (const ragId of rags) {
      const node = graph.sequences.get(ragId)!;
      const slice = source.slice(node.span!.startByte, node.span!.endByte);
      const written = occurrenceLexeme(graph as never, ragId as never);
      // The host slice IS the written lexeme: it opens with the atom name and
      // never captures the `^` sigil or trailing prose (m1 §1.9.3, remapped).
      expect(slice.startsWith(written.name)).toBe(true);
      expect(slice.includes(" ")).toBe(false);
    }
  });

  test("a two-line annotation inside one comment block parses as one host-spanning sequence", () => {
    const source = text(TS_DIR, "annotated.ts.rn");
    const { graph } = okParse(source, "annotated.ts.rn", tsJsProfile);
    const rags = new Set(graph.ragIds);
    const guess = [...graph.sequences.values()].find(
      (node) => node.virtualKind === null && !rags.has(node.id) && node.sequence[1].includes("A guess"),
    )!;
    expect(guess.span!.startLine).toBe(1);
    expect(guess.span!.endLine).toBe(2);
    expect(guess.sequence[1].includes("confidence")).toBe(false);
    expect(guess.sequence[1].includes("evidence")).toBe(false);
    // Both level-0 rags survive: confidence[0.4] and evidence{1,2}.
    expect(guess.sequence[2].length).toBe(2);
    const modifiers = guess.sequence[2].map((id) => occurrenceLexeme(graph as never, id as never));
    expect(modifiers.map((m) => m.name).sort()).toEqual(["confidence", "evidence"]);
    const confidence = modifiers.find((m) => m.name === "confidence")!;
    expect(confidence.modifier).toEqual({ kind: "scalar", value: "0.4" } as never);
  });

  test("consecutive blocks join by one blank line and a spanning sequence lints RNL01 in host bytes", () => {
    const source = "// {<open\nconst x = 1;\n// close>}\n";
    const outcome = okParse(source, "spanning.ts", tsJsProfile);
    const rags = new Set(outcome.graph.ragIds);
    const spanning = [...outcome.graph.sequences.values()].find(
      (node) => node.virtualKind === null && !rags.has(node.id),
    )!;
    expect(spanning.sequence[1]).toBe("open\n\nclose");
    expect(outcome.lints.some((lint) => lint.code === "RNL01")).toBe(true);
    const lint = outcome.lints.find((l) => l.code === "RNL01")!;
    expect(lint.span).not.toBeNull();
    expect(source.slice(lint.span!.startByte, lint.span!.startByte + 2)).toBe("{<");
  });

  test("the core divergence rule inherits: an open sequence reaching indented-code-shaped content is RN008", () => {
    const source = "// {<open\n//\n//     indented content line\n// close>}\n";
    const parse = parseHostDocument as unknown as (s: string, d: string, p: unknown) => {
      ok: boolean;
      diagnostics?: readonly { code: string }[];
    };
    const outcome = parse(source, "diverging.ts", tsJsProfile);
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.diagnostics!.some((d) => d.code === "RN008")).toBe(true);
  });
});

describe("stripHostDocument — host-shaped compile (§3.0.5)", () => {
  test("annotated.ts.rn strips to the exact host-rendered output, lines and opaque bytes preserved", () => {
    const source = text(TS_DIR, "annotated.ts.rn");
    const output = okStrip(source, "annotated.ts.rn", tsJsProfile);
    expect(output).toBe(
      [
        "// A guess",
        "//",
        "export function shipEstimate(): string {",
        "  // The heuristic is deliberately coarse",
        '  return "Q3";',
        "}",
        "",
        "/**",
        " * Block prose carries tags too",
        " */",
        'export const note = "annotated";',
        "",
      ].join("\n"),
    );
    expect(output.split("\n").length).toBe(source.split("\n").length);
  });

  test("annotated.py.rn strips to the renown-spec §7.2 shape, docstring rendered in place", () => {
    const source = text(PY_DIR, "annotated.py.rn");
    const output = okStrip(source, "annotated.py.rn", pythonProfile);
    expect(output).toBe(
      [
        "# A guess",
        "#",
        "",
        "",
        "def guess() -> str:",
        '    """Docstrings carry annotations too"""',
        '    return "Q3"',
        "",
      ].join("\n"),
    );
  });

  test("clean code strips to itself (G10) and hostile input returns outcomes, never throws (RN102)", () => {
    const clean = text(TS_DIR, "basic.ts");
    expect(okStrip(clean, "basic.ts", tsJsProfile)).toBe(clean);
    const broken = text(TS_DIR, "unterminated.ts");
    const strip = stripHostDocument as unknown as (s: string, d: string, p: unknown) => {
      ok: boolean;
      diagnostics?: readonly { code: string }[];
    };
    const stripped = strip(broken, "unterminated.ts", tsJsProfile);
    expect(stripped.ok).toBe(false);
    if (!stripped.ok) expect(stripped.diagnostics!.some((d) => d.code === "RN102")).toBe(true);
    const parse = parseHostDocument as unknown as (s: string, d: string, p: unknown) => { ok: boolean };
    expect(parse(broken, "unterminated.ts", tsJsProfile).ok).toBe(false);
  });
});
