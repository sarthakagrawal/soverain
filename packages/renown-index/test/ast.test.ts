/**
 * Red-phase suite for packages/renown-index/src/ast.ts — the canonical
 * occurrence graph verb (renown-spec §13.1.4).
 * Contract: specs/contracts/r1-interfaces.rn §2.2 — the FROZEN `renown-ast/1`
 * envelope; ids/spans are the stored node identities; corpus root excluded,
 * document root first, sequences by (startByte, id), occurrences in document
 * order; modifiers serialize canonicalized; declarationsUsed lists the
 * effective-environment split, both sides sorted; `--root` loads registry
 * FILES (never the index database); RX006 exit 2, parse failure envelope exit
 * 1; the `--json` flag is accepted and redundant. Normative:
 * renown-spec-1.0.md §13.1, §6.7 (the worked example), §3.4.
 *
 * Single subtask: 9 tests must pass.
 */
import { describe, test, expect } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseDocument, profileForPath, type DocumentId } from "@soverain/renown-core";
import * as FIX from "../../../conformance/fixtures-m2.ts";
import { EMPTY_ENVIRONMENT, mergeRegistryLayers, parseRegistryFile } from "../src/registry.ts";
import * as M from "../src/ast.ts";

const CLI = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
const fixtureText = (name: string): string =>
  readFileSync(fileURLToPath((FIX as Record<string, unknown>)[name] as URL), "utf8");

const parserFor = (path: string) => {
  const profile = profileForPath(path);
  if (profile === null) throw new Error(`no profile for ${path}`);
  return {
    profileName: profile.name,
    parse: (source: string, documentId: DocumentId) => parseDocument(source, { documentId, profile }),
  };
};

function corpusEnvironment() {
  const parsed = parseRegistryFile(fixtureText("QUERY_CORPUS_REGISTRY"));
  if (!parsed.ok) throw new Error("corpus registry does not parse");
  const merged = mergeRegistryLayers([parsed.layer]);
  if (!merged.ok) throw new Error("corpus registry does not merge");
  return merged.environment;
}

function okEnvelope(source: string, path: string, environment = EMPTY_ENVIRONMENT): M.AstEnvelope {
  const outcome = M.astDocument(source, path, parserFor(path), environment);
  if (!outcome.ok) throw new Error(`expected ok ast outcome: ${JSON.stringify(outcome)}`);
  return outcome.envelope;
}

type Row = Record<string, unknown>;
const rows = (value: unknown): readonly Row[] => value as readonly Row[];

function run(args: readonly string[], options?: { readonly cwd?: string; readonly home?: string }) {
  const out = spawnSync(process.execPath, [CLI, ...args], {
    encoding: "utf8",
    cwd: options?.cwd,
    env: { ...process.env, ...(options?.home === undefined ? {} : { SOVERAIN_HOME: options.home }) },
  });
  return { code: out.status, stdout: out.stdout ?? "", stderr: out.stderr ?? "" };
}

describe("astDocument — the graph rows (§2.2)", () => {
  test("root row first, corpus root excluded, sequences by (startByte, id) with span-derived ids", () => {
    const envelope = okEnvelope(fixtureText("QUERY_WORKED_EXAMPLE"), "worked-example.rn");
    expect(envelope.schema).toBe("renown-ast/1");
    expect((envelope.document as Row).path).toBe("worked-example.rn");
    expect((envelope.document as Row).profile).toBe("markdown");
    const sequences = rows(envelope.sequences);
    expect(sequences.length).toBe(5);
    const root = sequences[0]!;
    expect(root.virtualKind).toBe("document");
    expect(root.parentId).toBeNull();
    expect(root.span).toBeNull();
    expect(root.id).toBe("worked-example.rn#doc");
    let previousStart = -1;
    for (const row of sequences.slice(1)) {
      const span = row.span as { startByte: number; endByte: number };
      expect(row.id).toBe(`worked-example.rn#b${span.startByte}-${span.endByte}`);
      expect(span.startByte).toBeGreaterThanOrEqual(previousStart);
      previousStart = span.startByte;
    }
    expect(sequences.some((row) => String(row.id).includes("#corpus"))).toBe(false);
  });

  test("occurrences ride document order with sequence/rag targets and metaRags on the carrier", () => {
    const envelope = okEnvelope(fixtureText("QUERY_WORKED_EXAMPLE"), "worked-example.rn");
    const occurrences = rows(envelope.occurrences);
    expect(occurrences.map((o) => o.name)).toEqual(["punchline", "deadpan", "confidence", "deadpan", "posh"]);
    const carrier = occurrences[1]!;
    const meta = occurrences[2]!;
    expect(carrier.targetKind).toBe("sequence");
    expect(meta.targetKind).toBe("rag");
    expect(meta.targetId).toBe(carrier.id);
    expect(carrier.metaRags).toEqual([meta.id] as never);
    expect(meta.metaRags).toEqual([] as never);
    for (const occurrence of occurrences) {
      const span = occurrence.span as { startByte: number; endByte: number };
      expect(span.endByte).toBeGreaterThan(span.startByte);
    }
  });

  test("a 1.1 AST advertises its grammar and preserves every exact case form", () => {
    const envelope = okEnvelope(
      "#!renown/1.1\n{<forms ^Sarthak ^sarthak ^SARTHAK ^SarThak>}\n",
      "forms.rn",
    );
    expect(envelope.document).toEqual({
      path: "forms.rn",
      profile: "markdown",
      grammarVersion: "renown/1.1",
    });
    expect(rows(envelope.occurrences).map((occurrence) => occurrence.name)).toEqual([
      "Sarthak",
      "sarthak",
      "SARTHAK",
      "SarThak",
    ]);
  });

  test("modifiers serialize canonicalized: scalar sugar, interval openness, sorted sets, bare null", () => {
    const envelope = okEnvelope(fixtureText("QUERY_MODIFIERS"), "modifiers.rn");
    const byLexeme = new Map(rows(envelope.occurrences).map((o) => [o.lexeme, o.modifier]));
    expect(byLexeme.get("wink5")).toEqual({ kind: "scalar", value: "5" } as never);
    expect(byLexeme.get("wink[4,6]")).toEqual({
      kind: "interval",
      lower: "4",
      upper: "6",
      lowerClosed: true,
      upperClosed: true,
    } as never);
    expect(byLexeme.get("wink{4,5}")).toEqual({ kind: "set", values: ["4", "5"] } as never);
    const open = byLexeme.get("wink(0,1)") as Row;
    expect(open.lowerClosed).toBe(false);
    expect(open.upperClosed).toBe(false);
    expect(byLexeme.get("wink")).toBeNull();
    expect(byLexeme.get("vintage-1996")).toBeNull();
    expect(byLexeme.get("model_year1996")).toEqual({ kind: "scalar", value: "1996" } as never);
  });

  test("declarationsUsed splits the document's names by effective declaration, both sides sorted", () => {
    const envelope = okEnvelope(fixtureText("QUERY_WORKED_EXAMPLE"), "worked-example.rn", corpusEnvironment());
    const used = envelope.declarationsUsed as Row;
    const tags = used.tags as Record<string, { dimension: string; scale: string }>;
    expect(Object.keys(tags)).toEqual(["confidence"]);
    expect(tags.confidence!.dimension).toBe("confidence");
    expect(tags.confidence!.scale).toBe("probability");
    expect(used.undeclaredNames).toEqual(["deadpan", "posh", "punchline"] as never);
  });

  test("a failing document is the failure outcome carrying diagnostics", () => {
    const outcome = M.astDocument("x {<never closed\n", "broken.rn", parserFor("broken.rn"), EMPTY_ENVIRONMENT);
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) {
      expect(outcome.diagnostics.length).toBeGreaterThan(0);
      expect(outcome.diagnostics[0]!.code).toBe("RN001");
    }
  });
});

describe("renown ast — the CLI (§2.2)", () => {
  function corpus() {
    const root = mkdtempSync(join(tmpdir(), "r1-ast-corpus-"));
    const home = mkdtempSync(join(tmpdir(), "r1-ast-home-"));
    writeFileSync(join(root, "worked-example.rn"), fixtureText("QUERY_WORKED_EXAMPLE"));
    writeFileSync(join(root, "renown-registry.json"), fixtureText("QUERY_CORPUS_REGISTRY"));
    return { root, home };
  }

  test("emits a single-line renown-ast/1 envelope, exit 0; --json is accepted and redundant", () => {
    const c = corpus();
    const plain = run(["ast", "worked-example.rn", "--root", c.root], { cwd: c.root, home: c.home });
    expect(plain.code).toBe(0);
    expect(plain.stdout.trim().includes("\n")).toBe(false);
    const parsed = JSON.parse(plain.stdout.trim()) as Row;
    expect(parsed.ok).toBe(true);
    expect(parsed.schema).toBe("renown-ast/1");
    const flagged = run(["ast", "worked-example.rn", "--root", c.root, "--json"], { cwd: c.root, home: c.home });
    expect(flagged.stdout).toBe(plain.stdout);
    expect(flagged.code).toBe(0);
  });

  test("--root loads the registry files — no index database is touched or required", () => {
    const c = corpus();
    const out = run(["ast", "worked-example.rn", "--root", c.root], { cwd: c.root, home: c.home });
    expect(out.code).toBe(0);
    const parsed = JSON.parse(out.stdout.trim()) as { declarationsUsed: { tags: Record<string, unknown> } };
    expect(Object.keys(parsed.declarationsUsed.tags)).toEqual(["confidence"]);
  });

  test("an invalid registry environment is RX006 exit 2; missing operand is usage exit 2", () => {
    const c = corpus();
    mkdirSync(join(c.home, "renown"), { recursive: true });
    writeFileSync(join(c.home, "renown", "registry.json"), fixtureText("REGISTRY_CONFLICT"));
    const invalid = run(["ast", "worked-example.rn", "--root", c.root], { cwd: c.root, home: c.home });
    expect(invalid.code).toBe(2);
    const usage = run(["ast"], { cwd: c.root, home: c.home });
    expect(usage.code).toBe(2);
  });

  test("a parse failure emits the failure envelope on stdout, exit 1; lints pass through (RNL01)", () => {
    const c = corpus();
    writeFileSync(join(c.root, "broken.rn"), "x {<never closed\n");
    const failed = run(["ast", "broken.rn", "--root", c.root], { cwd: c.root, home: c.home });
    expect(failed.code).toBe(1);
    const envelope = JSON.parse(failed.stdout.trim()) as { ok: boolean; schema: string; diagnostics: readonly Row[] };
    expect(envelope.ok).toBe(false);
    expect(envelope.schema).toBe("renown-ast/1");
    expect(envelope.diagnostics.some((d) => d.code === "RN001")).toBe(true);

    writeFileSync(join(c.root, "linted.rn"), "first {<spans\n\nacross blocks>} done\n");
    const linted = run(["ast", "linted.rn", "--root", c.root], { cwd: c.root, home: c.home });
    expect(linted.code).toBe(0);
    const parsed = JSON.parse(linted.stdout.trim()) as { lints: readonly Row[] };
    expect(parsed.lints.some((l) => l.code === "RNL01")).toBe(true);
  });
});
