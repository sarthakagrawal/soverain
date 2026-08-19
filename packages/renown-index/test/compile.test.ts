/**
 * Red-phase suite for packages/renown-index/src/compile.ts — strip plus the
 * v1 line map (renown-spec §7, §13.1.2).
 * Contract: specs/contracts/r1-interfaces.md §2.4 — stdout byte-identical to
 * `strip` without --json; the FROZEN `renown-linemap/1` format (exactly one
 * pair per output line, both columns strictly increasing, sourceLine = source
 * line of the first byte emitted); clean files map to the identity;
 * text-profile compiles are the identity always (G12); only the Markdown
 * collapse produces gaps; the FROZEN `renown-compile/1` envelope; exit codes
 * as `strip`. Normative: renown-spec-1.0.md §7.1–§7.3, §10.2 G10/G12.
 *
 * Single subtask: 8 tests must pass.
 */
import { describe, test, expect } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  parseDocument,
  profileForPath,
  stripDocument,
  type DocumentId,
} from "@soverain/renown-core";
import * as M from "../src/compile.ts";

const CLI = fileURLToPath(new URL("../src/cli.ts", import.meta.url));

const parserFor = (path: string) => {
  const profile = profileForPath(path);
  if (profile === null) throw new Error(`no profile for ${path}`);
  return {
    profileName: profile.name,
    parse: (source: string, documentId: DocumentId) => parseDocument(source, { documentId, profile }),
  };
};

function okCompile(source: string, path: string) {
  const outcome = M.compileWithMap(source, path, parserFor(path));
  if (!outcome.ok) throw new Error(`expected ok compile: ${JSON.stringify(outcome)}`);
  return outcome;
}

const pairsOf = (map: unknown): readonly (readonly [number, number])[] =>
  (map as { pairs: readonly (readonly [number, number])[] }).pairs;

function expectMapInvariants(output: string, map: unknown): void {
  const pairs = pairsOf(map);
  const outputLines = output.length === 0 ? 0 : output.split("\n").length - (output.endsWith("\n") ? 1 : 0);
  expect(pairs.length).toBe(outputLines);
  let previousOut = 0;
  let previousSource = 0;
  for (const [out, source] of pairs) {
    expect(out).toBe(previousOut + 1);
    expect(source).toBeGreaterThan(previousSource);
    previousOut = out;
    previousSource = source;
  }
}

function run(args: readonly string[]) {
  const out = spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8" });
  return { code: out.status, stdout: out.stdout ?? "", stderr: out.stderr ?? "" };
}

describe("compileWithMap — the library (§2.4)", () => {
  test("output is byte-identical to stripDocument over the same input", () => {
    const source = "They said {<the wry thing ^deadpan,wink5>} twice.\nAnd meant it.\n";
    const compiled = okCompile(source, "note.rn");
    const stripped = stripDocument(source, { documentId: "note.rn" as never, profile: profileForPath("note.rn")! });
    if (!stripped.ok) throw new Error("strip failed");
    expect(compiled.output).toBe(stripped.output);
    expectMapInvariants(compiled.output, compiled.map);
  });

  test("a clean file compiles to itself under the identity map (G10)", () => {
    const source = "plain line one\nline two\n";
    const compiled = okCompile(source, "clean.rn");
    expect(compiled.output).toBe(source);
    expect(pairsOf(compiled.map)).toEqual([
      [1, 1],
      [2, 2],
    ] as never);
  });

  test("the Markdown collapse removes an annotation-only line and the map records the gap", () => {
    const compiled = okCompile("alpha\n{<^wink5>}\nomega\n", "gap.rn");
    expect(compiled.output).toBe("alpha\nomega\n");
    expect(pairsOf(compiled.map)).toEqual([
      [1, 1],
      [2, 3],
    ] as never);
  });

  test("pairs are total and strictly increasing in both columns across a blank-flanked collapse", () => {
    const compiled = okCompile("alpha\n\n{<^wink5>}\n\nomega\n", "blanks.rn");
    expect(compiled.output).toBe("alpha\n\n\nomega\n");
    expect(pairsOf(compiled.map)).toEqual([
      [1, 1],
      [2, 2],
      [3, 4],
      [4, 5],
    ] as never);
    expectMapInvariants(compiled.output, compiled.map);
  });

  test("text-profile compiles are the identity map always, even when tags strip in-line (G12)", () => {
    const compiled = okCompile("one {<two ^wink5>}\nthree\n", "plain.txt");
    expect(compiled.output).toBe("one two\nthree\n");
    expect(pairsOf(compiled.map)).toEqual([
      [1, 1],
      [2, 2],
    ] as never);
  });

  test("Renown 1.1 erases directive characters while retaining its source line in the map", () => {
    const compiled = okCompile("#!renown/1.1\n{<future ^Sarthak ^sarthak>}\n", "future.rn");
    expect(compiled.output).toBe("\nfuture\n");
    expect(pairsOf(compiled.map)).toEqual([
      [1, 1],
      [2, 2],
    ] as never);
  });

  test("a directive-only EOF emits zero bytes and zero line-map pairs", () => {
    const compiled = okCompile("#!renown/1.1", "directive-only.rn");
    expect(compiled.output).toBe("");
    expect(pairsOf(compiled.map)).toEqual([]);
    expectMapInvariants(compiled.output, compiled.map);
  });
});

describe("renown compile — the CLI (§2.4)", () => {
  const dir = mkdtempSync(join(tmpdir(), "r1-compile-"));
  const annotated = join(dir, "annotated.rn");
  writeFileSync(annotated, "alpha\n{<^wink5>}\nomega\n");
  const broken = join(dir, "broken.rn");
  writeFileSync(broken, "x {<never closed\n");
  const headerlessCode = join(dir, "headerless.ts");
  writeFileSync(headerlessCode, "const future = \"^sarthak\";\n");
  const declaredCode = join(dir, "declared.ts");
  writeFileSync(declaredCode, "#!renown/1.1\nconst future = \"^Sarthak\";\n");
  const directiveOnlyCode = join(dir, "directive-only.ts");
  writeFileSync(directiveOnlyCode, "#!renown/1.1");

  test("without --json stdout is the strip bytes; --map writes the renown-linemap/1 file", () => {
    const stripped = run(["strip", annotated]);
    const mapPath = join(dir, "annotated.map.json");
    const compiled = run(["compile", annotated, "--map", mapPath]);
    expect(compiled.code).toBe(0);
    expect(compiled.stdout).toBe(stripped.stdout);
    expect(existsSync(mapPath)).toBe(true);
    const map = JSON.parse(readFileSync(mapPath, "utf8")) as Record<string, unknown>;
    expect(map.schema).toBe("renown-linemap/1");
    expect(map.file).toBe(annotated);
    expect(map.pairs).toEqual([
      [1, 1],
      [2, 3],
    ] as never);
  });

  test("with --json the renown-compile/1 envelope carries the output and the inline map", () => {
    const mapPath = join(dir, "inline.map.json");
    const out = run(["compile", annotated, "--json", "--map", mapPath]);
    expect(out.code).toBe(0);
    const envelope = JSON.parse(out.stdout.trim()) as Record<string, unknown>;
    expect(envelope.ok).toBe(true);
    expect(envelope.schema).toBe("renown-compile/1");
    expect(envelope.output).toBe("alpha\nomega\n");
    const map = envelope.map as Record<string, unknown>;
    expect(map.schema).toBe("renown-linemap/1");
    expect(map.pairs).toEqual([
      [1, 1],
      [2, 3],
    ] as never);
    expect(existsSync(mapPath)).toBe(true);
  });

  test("code-host compilation preserves frozen 1.0 bytes and strips declared 1.1", () => {
    const frozen = run(["compile", headerlessCode, "--profile", "ts-js"]);
    expect(frozen.code).toBe(0);
    expect(frozen.stdout).toBe("const future = \"^sarthak\";\n");

    const declared = run(["compile", declaredCode, "--profile", "ts-js"]);
    expect(declared.code).toBe(0);
    expect(declared.stdout).toBe("\nconst future = \"^Sarthak\";\n");

    const directiveOnly = run(["compile", directiveOnlyCode, "--profile", "ts-js", "--json", "--map", join(dir, "directive-only.map.json")]);
    expect(directiveOnly.code).toBe(0);
    const envelope = JSON.parse(directiveOnly.stdout) as { output: string; map: { pairs: readonly (readonly [number, number])[] } };
    expect(envelope.output).toBe("");
    expect(envelope.map.pairs).toEqual([]);
  });

  test("failure and usage ride the strip exit codes: diagnostics envelope at 1, missing file at 2", () => {
    const failed = run(["compile", broken, "--json"]);
    expect(failed.code).toBe(1);
    const envelope = JSON.parse(failed.stdout.trim()) as {
      ok: boolean;
      schema: string;
      diagnostics: readonly { code: string }[];
    };
    expect(envelope.ok).toBe(false);
    expect(envelope.schema).toBe("renown-compile/1");
    expect(envelope.diagnostics.some((d) => d.code === "RN001")).toBe(true);
    expect(run(["compile", join(dir, "absent.rn")]).code).toBe(2);
  });
});
