/**
 * Red-phase suite for packages/renown-index/src/adopt.ts — the collision
 * report verb (renown-spec §13.1.5).
 * Contract: specs/contracts/r1-interfaces.rn §2.3 — the closed collision-kind
 * set over PROSE content (opaque/exempt bytes are inert and never collide);
 * the FROZEN `renown-adopt/1` envelope; exit 0 = no collisions anywhere, 1 =
 * collisions reported or unresolvable remainder after --write, 2 = usage/IO;
 * spans in host bytes; the round-trip property: after --write with
 * `unresolvable: 0`, `check` passes and `strip` output equals the ORIGINAL
 * bytes. Normative: renown-spec-1.0.md §13.1, §3.1 (escapes), §2.1 (exempt).
 *
 * Single subtask: 10 tests must pass.
 */
import { describe, test, expect } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  parseDocument,
  profileForPath,
  stripDocument,
  type DocumentId,
} from "@soverain/renown-core";
import * as M from "../src/adopt.ts";

const CLI = fileURLToPath(new URL("../src/cli.ts", import.meta.url));

const parserFor = (path: string) => {
  const profile = profileForPath(path);
  if (profile === null) throw new Error(`no profile for ${path}`);
  return {
    profileName: profile.name,
    parse: (source: string, documentId: DocumentId) => parseDocument(source, { documentId, profile }),
  };
};

function run(args: readonly string[], options?: { readonly cwd?: string }) {
  const out = spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8", cwd: options?.cwd });
  return { code: out.status, stdout: out.stdout ?? "", stderr: out.stderr ?? "" };
}

type Row = Record<string, unknown>;

describe("adoptScan — pure collision reporting (§2.3)", () => {
  test("a clean file reports no collisions and the resolved profile", () => {
    const report = M.adoptScan("plain prose without any markers\n", "clean.txt", parserFor("clean.txt"));
    expect(report.path).toBe("clean.txt");
    expect(report.profile).toBe("text");
    expect(report.collisions).toEqual([] as never);
    expect(report.unresolvable).toBe(0);
  });

  test("open and close digraphs collide with exact host-byte spans, in document order", () => {
    const single = M.adoptScan("an open {< marker\n", "open.txt", parserFor("open.txt"));
    expect(single.collisions.length).toBe(1);
    const collision = single.collisions[0]!;
    expect(collision.kind).toBe("open-digraph");
    expect(collision.excerpt).toBe("{<");
    expect(collision.span.startByte).toBe(8);
    expect(collision.span.endByte).toBe(10);
    expect(collision.span.startLine).toBe(1);
    expect(collision.span.endLine).toBe(1);
    expect(single.unresolvable).toBe(0);

    const many = M.adoptScan(
      "first {< then a close >} and another {< at the end\n",
      "many.txt",
      parserFor("many.txt"),
    );
    expect(many.collisions.map((c) => c.kind)).toEqual([
      "open-digraph",
      "close-digraph",
      "open-digraph",
    ] as never);
    const starts = many.collisions.map((c) => c.span.startByte);
    expect([...starts].sort((a, b) => a - b)).toEqual(starts);
  });

  test("pre-existing escape spellings are `escape` collisions and count as unresolvable", () => {
    const report = M.adoptScan("escaped \\{< and \\^ spellings\n", "esc.txt", parserFor("esc.txt"));
    expect(report.collisions.map((c) => c.kind)).toEqual(["escape", "escape"] as never);
    expect(report.unresolvable).toBe(2);
  });

  test("exempt content is inert: digraphs inside backtick spans and fences never collide", () => {
    const spans = M.adoptScan("quoted `{< inert >}` span\n", "span.txt", parserFor("span.txt"));
    expect(spans.collisions).toEqual([] as never);
    const fenced = M.adoptScan(
      "before\n\n```\n{< fenced >}\n```\n\nafter\n",
      "fence.txt",
      parserFor("fence.txt"),
    );
    expect(fenced.collisions).toEqual([] as never);
  });
});

describe("adoptRewrite — pure escaping (§2.3)", () => {
  test("digraphs are escaped, the report shows zero unresolvable, and a re-scan is clean", () => {
    const source = "open {< and close >} pair\n";
    const { output, report } = M.adoptRewrite(source, "pair.txt", parserFor("pair.txt"));
    expect(output).toBe("open \\{< and close \\>} pair\n");
    expect(report.unresolvable).toBe(0);
    expect(report.collisions.length).toBe(2);
    const rescan = M.adoptScan(output, "pair.txt", parserFor("pair.txt"));
    expect(rescan.collisions).toEqual([] as never);
  });

  test("round-trip: after a rewrite with unresolvable 0, check passes and strip returns the ORIGINAL bytes", () => {
    for (const [source, path] of [
      ["open {< and close >} pair\n", "pair.txt"],
      ["markdown with a stray {< digraph\nand a close >} on the next line\n", "stray.md"],
    ] as const) {
      const { output, report } = M.adoptRewrite(source, path, parserFor(path));
      expect(report.unresolvable).toBe(0);
      const profile = profileForPath(path)!;
      const parsed = parseDocument(output, { documentId: path as never, profile });
      expect(parsed.ok).toBe(true);
      const stripped = stripDocument(output, { documentId: path as never, profile });
      expect(stripped.ok).toBe(true);
      if (stripped.ok) expect(stripped.output).toBe(source);
    }
  });
});

describe("renown adopt — the CLI (§2.3)", () => {
  test("exit 0 when no file collides; exit 1 with the renown-adopt/1 envelope when any does", () => {
    const dir = mkdtempSync(join(tmpdir(), "r1-adopt-"));
    const clean = join(dir, "clean.txt");
    writeFileSync(clean, "nothing to see\n");
    expect(run(["adopt", clean, "--json"]).code).toBe(0);

    const dirty = join(dir, "dirty.txt");
    writeFileSync(dirty, "an open {< marker\n");
    const out = run(["adopt", clean, dirty, "--json"]);
    expect(out.code).toBe(1);
    const envelope = JSON.parse(out.stdout.trim()) as Row;
    expect(envelope.ok).toBe(true);
    expect(envelope.schema).toBe("renown-adopt/1");
    expect(envelope.written).toBe(false);
    const files = envelope.files as readonly Row[];
    expect(files.length).toBe(2);
    const dirtyReport = files.find((f) => String(f.path).endsWith("dirty.txt"))!;
    expect((dirtyReport.collisions as readonly Row[]).length).toBe(1);
    expect((dirtyReport.collisions as readonly Row[])[0]!.kind).toBe("open-digraph");
    expect(dirtyReport.unresolvable).toBe(0);
  });

  test("--write escapes files in place: the envelope says written, a second scan exits 0", () => {
    const dir = mkdtempSync(join(tmpdir(), "r1-adopt-write-"));
    const file = join(dir, "pair.txt");
    writeFileSync(file, "open {< and close >} pair\n");
    const wrote = run(["adopt", file, "--write", "--json"]);
    expect(wrote.code).toBe(0);
    const envelope = JSON.parse(wrote.stdout.trim()) as Row;
    expect(envelope.written).toBe(true);
    expect(readFileSync(file, "utf8")).toBe("open \\{< and close \\>} pair\n");
    expect(run(["adopt", file, "--json"]).code).toBe(0);
  });

  test("--write with an unresolvable remainder still exits 1", () => {
    const dir = mkdtempSync(join(tmpdir(), "r1-adopt-unres-"));
    const file = join(dir, "esc.txt");
    writeFileSync(file, "escaped \\{< spelling and an open {< marker\n");
    const out = run(["adopt", file, "--write", "--json"]);
    expect(out.code).toBe(1);
    const envelope = JSON.parse(out.stdout.trim()) as Row;
    const files = envelope.files as readonly Row[];
    expect(files[0]!.unresolvable).toBe(1);
  });

  test("usage and IO errors exit 2: no operands, and a missing file", () => {
    expect(run(["adopt"]).code).toBe(2);
    const dir = mkdtempSync(join(tmpdir(), "r1-adopt-io-"));
    expect(run(["adopt", join(dir, "absent.txt")]).code).toBe(2);
  });
});
