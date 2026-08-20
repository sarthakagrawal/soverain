/**
 * Red-phase suite for packages/renown-lsp/src/features.ts — task 2 of the
 * R3 lsp stream, subtask 2: diagnostics, inlay hints, near-atom hints +
 * quick-fix, fail-closed documents.
 * Contract: specs/contracts/r3-interfaces.md §1.2.4 (parseDocument +
 * validateGraph + checkDeclarations against the effective environment;
 * every RenownDiagnostic maps through §1.1.5 with severity 1, code = the
 * RN code, source "renown"; a clean document publishes the empty array),
 * §1.2.5 (inlay hint immediately after the modifier's closing bracket,
 * label ": <dimension-name>", kind 1, paddingLeft true), §1.2.6
 * (renown-near-atoms/1 consumed as .renown/near-atoms.json: severity-4
 * hints code "near-atom" with both names and the pair's cosineDistance;
 * quickfix per counterpart replacing exactly the occurrence's name token
 * span; absent/invalid file → no hints, never an error), §1.2 preamble
 * (fail-closed: a failed parse has diagnostics and nothing else).
 * Fixtures: conformance/fixtures/renown-r3/corpus [ADR-0010].
 *
 * Unit surface pinned for this task: documentDiagnostics(state, doc),
 * inlayHints(state, doc), codeActionsAt(state, doc, diagnostics); doc =
 * { uri, path, text }. Dynamic imports keep the red per-test.
 *
 * Task 2, subtask 2 of 2: 8 tests (14 for the task).
 */
import { describe, test, expect } from "bun:test";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const FEATURES_URL = new URL("../src/features.ts", import.meta.url);
const SERVER_URL = new URL("../src/server.ts", import.meta.url);
const CORPUS = fileURLToPath(new URL("../../../conformance/fixtures/renown-r3/corpus/", import.meta.url));

interface Position { line: number; character: number }
interface Range { start: Position; end: Position }
interface Doc { uri: string; path: string; text: string }
interface Diagnostic { range: Range; severity: number; code: string; source: string; message: string }
interface InlayHint { position: Position; label: string; kind: number; paddingLeft?: boolean }
interface CodeAction { title: string; kind: string; edit?: { changes: Record<string, { range: Range; newText: string }[]> } }

async function features(): Promise<Record<string, (...args: never[]) => unknown>> {
  return (await import(FEATURES_URL.href)) as Record<string, (...args: never[]) => unknown>;
}

async function stateOver(root: string): Promise<unknown> {
  const server = (await import(SERVER_URL.href)) as { createServerState?: (r: string, e: unknown) => unknown };
  if (typeof server.createServerState !== "function") throw new Error("red: createServerState missing from ../src/server.ts");
  return server.createServerState(root, { ...process.env, SOVERAIN_HOME: mkdtempSync(join(tmpdir(), "rl-diag-home-")) });
}

function corpusCopy(): string {
  const root = mkdtempSync(join(tmpdir(), "rl-diag-corpus-"));
  cpSync(CORPUS, root, { recursive: true });
  return root;
}

function docFor(root: string, relative: string, text?: string): Doc {
  const absolute = join(root, relative);
  return { uri: pathToFileURL(absolute).href, path: relative, text: text ?? readFileSync(absolute, "utf8") };
}

function posOf(text: string, index: number): Position {
  const before = text.slice(0, index);
  return { line: before.split("\n").length - 1, character: index - (before.lastIndexOf("\n") + 1) };
}

async function diagnosticsFor(root: string, relative: string, text?: string): Promise<readonly Diagnostic[]> {
  const m = await features();
  const state = await stateOver(root);
  return (m["documentDiagnostics"] as (s: unknown, d: Doc) => readonly Diagnostic[])(state, docFor(root, relative, text));
}

describe("diagnostics mapping (§1.2.4)", () => {
  test("a clean document publishes the empty array", async () => {
    const root = corpusCopy();
    expect(await diagnosticsFor(root, "docs/clean.md", "{<Plain note. ^e_widget>}\n")).toEqual([]);
  });

  test("an RN006 violation maps to a 0-based error with code, source, and byte-accurate range", async () => {
    const root = corpusCopy();
    const text = "{<Assessment. ^binds>}\n";
    const diags = await diagnosticsFor(root, "docs/bad.md", text);
    expect(diags.length).toBe(1);
    const diag = diags[0]!;
    expect(diag.severity).toBe(1);
    expect(diag.code).toBe("RN006");
    expect(diag.source).toBe("renown");
    const start = text.indexOf("binds");
    expect(diag.range).toEqual({ start: posOf(text, start), end: posOf(text, start + 5) });
  });

  test("multibyte text before the span still maps to UTF-16-accurate characters", async () => {
    const root = corpusCopy();
    const text = "{<A \u{1F642} note. ^binds>}\n";
    const diags = await diagnosticsFor(root, "docs/emoji.md", text);
    expect(diags.length).toBe(1);
    // indexOf is UTF-16 units — exactly what the LSP character must be.
    expect(diags[0]!.range.start).toEqual({ line: 0, character: text.indexOf("binds") });
    expect(diags[0]!.range.end).toEqual({ line: 0, character: text.indexOf("binds") + 5 });
  });
});

describe("inlay hints (§1.2.5)", () => {
  test("a scalar modifier on a tag with a declared dimension hints the dimension after the closing bracket", async () => {
    const m = await features();
    const root = corpusCopy();
    const state = await stateOver(root);
    const doc = docFor(root, "docs/notes.md");
    const hints = (m["inlayHints"] as (s: unknown, d: Doc) => readonly InlayHint[])(state, doc);
    expect(hints.length).toBe(1);
    const hint = hints[0]!;
    expect(hint.label).toBe(": binds-likelihood");
    expect(hint.kind).toBe(1);
    expect(hint.paddingLeft).toBe(true);
    expect(hint.position).toEqual(posOf(doc.text, doc.text.indexOf("[0.9]") + "[0.9]".length));
  });
});

describe("near-atom hints and quick-fix (§1.2.6)", () => {
  test("the reported pair gets severity-4 hints with both names and the distance; the absent control pair is silent", async () => {
    const root = corpusCopy();
    const doc = docFor(root, "docs/notes.md");
    const diags = await diagnosticsFor(root, "docs/notes.md");
    expect(diags.length).toBe(2);
    for (const diag of diags) {
      expect(diag.severity).toBe(4);
      expect(diag.code).toBe("near-atom");
      expect(diag.message).toContain("ship-confidence");
      expect(diag.message).toContain("ship_confidence");
      expect(diag.message).toContain("0.18");
    }
    const first = diags.find((d) => d.range.start.line === posOf(doc.text, doc.text.indexOf("ship-confidence")).line);
    expect(first?.range).toEqual({
      start: posOf(doc.text, doc.text.indexOf("ship-confidence")),
      end: posOf(doc.text, doc.text.indexOf("ship-confidence") + "ship-confidence".length),
    });
    expect(diags.some((d) => d.message.includes("warehouse"))).toBe(false);
  });

  test("the quick-fix replaces exactly the occurrence's name token with the counterpart", async () => {
    const m = await features();
    const root = corpusCopy();
    const state = await stateOver(root);
    const doc = docFor(root, "docs/notes.md");
    const diags = (m["documentDiagnostics"] as (s: unknown, d: Doc) => readonly Diagnostic[])(state, doc);
    const hint = diags.find((d) => d.code === "near-atom" && d.range.start.line === posOf(doc.text, doc.text.indexOf("ship-confidence")).line);
    if (hint === undefined) throw new Error("vacuity: the ship-confidence near-atom hint is missing");
    const actions = (m["codeActionsAt"] as (s: unknown, d: Doc, ds: readonly Diagnostic[]) => readonly CodeAction[])(state, doc, [hint]);
    expect(actions.length).toBe(1);
    const action = actions[0]!;
    expect(action.title).toBe("Replace with 'ship_confidence' (near-atom)");
    expect(action.kind).toBe("quickfix");
    const edits = action.edit?.changes[doc.uri];
    expect(edits?.length).toBe(1);
    expect(edits?.[0]).toEqual({
      range: {
        start: posOf(doc.text, doc.text.indexOf("ship-confidence")),
        end: posOf(doc.text, doc.text.indexOf("ship-confidence") + "ship-confidence".length),
      },
      newText: "ship_confidence",
    });
  });

  test("an absent or invalid near-atoms file degrades to no hints, never an error", async () => {
    const absent = corpusCopy();
    rmSync(join(absent, ".renown", "near-atoms.json"));
    expect(await diagnosticsFor(absent, "docs/notes.md")).toEqual([]);

    const garbage = corpusCopy();
    writeFileSync(join(garbage, ".renown", "near-atoms.json"), "{ nope");
    expect(await diagnosticsFor(garbage, "docs/notes.md")).toEqual([]);

    const wrongSchema = corpusCopy();
    writeFileSync(join(wrongSchema, ".renown", "near-atoms.json"), JSON.stringify({ ok: true, schema: "renown-similar/1", pairs: [] }));
    expect(await diagnosticsFor(wrongSchema, "docs/notes.md")).toEqual([]);
  });
});

describe("strict diagnostics with editor recovery (v0.6 §1)", () => {
  test("a failed parse keeps strict diagnostics while local completion, hover, and navigation recover", async () => {
    const m = await features();
    const root = corpusCopy();
    const state = await stateOver(root);
    const text = "{<never closed\n\n{<draft ^e_acme-corp";
    const doc = docFor(root, "docs/broken.md", text);
    const diags = (m["documentDiagnostics"] as (s: unknown, d: Doc) => readonly Diagnostic[])(state, doc);
    expect(diags.length).toBeGreaterThan(0);
    expect(diags[0]!.code).toBe("RN001");
    expect(diags[0]!.severity).toBe(1);
    const position = { line: 2, character: "{<draft ^e_ac".length };
    expect((m["completionsAt"] as (s: unknown, d: Doc, p: Position) => readonly unknown[])(state, doc, position).length).toBeGreaterThan(0);
    const hover = (m["hoverAt"] as (s: unknown, d: Doc, p: Position) => { contents?: { value?: string } } | null)(state, doc, position);
    expect(hover?.contents?.value).toContain("Provisional editor recovery");
    expect((m["definitionAt"] as (s: unknown, d: Doc, p: Position) => unknown)(state, doc, position)).not.toBeNull();
    expect((m["inlayHints"] as (s: unknown, d: Doc) => readonly unknown[])(state, doc)).toEqual([]);
  });
});
