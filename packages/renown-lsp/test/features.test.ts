/**
 * Red-phase suite for packages/renown-lsp/src/features.ts — task 2 of the
 * R3 lsp stream, subtask 1: completion, hover, go-to-card.
 * Contract: specs/contracts/r3-interfaces.md §1.2.1 (one item per declared
 * handle + one per declared tag; handle kind 18, tag kind 14; textEdit
 * replaces the maximal rag-name run containing the position, empty run
 * inserts; a resolvable handle's item carries markdown documentation with
 * the served definition text verbatim + the active version atom AND the
 * renown.recordReceipt command with pinned RecordReceiptArgs; handles
 * without a resolvable definition complete bare), §1.2.2–.3 (occurrence
 * detection; hover = active version atom + definition text + `frozen`
 * literal + sorted drift kinds; non-handles are null), §1.2.7 (go-to-card:
 * Location at the card, range = the active version's sequenceId byte span
 * through the card bytes; frozen → the zero range; card-less → null),
 * §1.3.2–.3 (serve resolution + args shape). Fixtures:
 * conformance/fixtures/renown-r3/corpus [ADR-0010].
 *
 * The suite drives the exported unit surface pinned for this task:
 *   completionsAt(state, doc, position) / hoverAt(state, doc, position) /
 *   definitionAt(state, doc, position), doc = { uri, path, text }, over
 * createServerState from ../src/server.ts (task 1). Dynamic imports keep
 * the pre-implementation red per-test, never a load error.
 *
 * Task 2, subtask 1 of 2: 6 tests (14 for the task).
 */
import { describe, test, expect } from "bun:test";
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { readCard } from "@soverain/renown-identity";
import { parseRegistryFile, mergeRegistryLayers } from "@soverain/renown-index";

const FEATURES_URL = new URL("../src/features.ts", import.meta.url);
const SERVER_URL = new URL("../src/server.ts", import.meta.url);
const CORPUS = fileURLToPath(new URL("../../../conformance/fixtures/renown-r3/corpus/", import.meta.url));
const VOCAB = fileURLToPath(new URL("../../../conformance/fixtures/renown-identity/drift-vocabulary.json", import.meta.url));

const ACME_V2 = "Acme Corporation, the US industrial holding company headquartered in Toledo.";
const HANDLES = ["e_acme-corp", "e_orphan", "e_widget", "prop_quarter-3-ship"];
const TAGS = ["attribute-changed", "binds", "referent-merged", "referent-split", "renamed", "same-as", "scope-narrowed", "scope-widened"];

const sha256 = (t: string): string => createHash("sha256").update(t, "utf8").digest("hex");

interface Position { line: number; character: number }
interface Range { start: Position; end: Position }
interface Doc { uri: string; path: string; text: string }
interface Item {
  label: string;
  kind: number;
  textEdit?: { range: Range; newText: string };
  insertTextFormat?: number;
  documentation?: { kind: string; value: string };
  command?: { title: string; command: string; arguments?: readonly unknown[] };
}

async function features(): Promise<Record<string, (...args: never[]) => unknown>> {
  return (await import(FEATURES_URL.href)) as Record<string, (...args: never[]) => unknown>;
}

async function stateOver(root: string): Promise<unknown> {
  const server = (await import(SERVER_URL.href)) as { createServerState?: (r: string, e: unknown) => unknown };
  if (typeof server.createServerState !== "function") throw new Error("red: createServerState missing from ../src/server.ts");
  return server.createServerState(root, { ...process.env, SOVERAIN_HOME: mkdtempSync(join(tmpdir(), "rl-feat-home-")) });
}

function corpusCopy(): string {
  const root = mkdtempSync(join(tmpdir(), "rl-feat-corpus-"));
  cpSync(CORPUS, root, { recursive: true });
  return root;
}

/** A scratch corpus from explicit files; the registry = drift vocabulary + declarations. */
function inlineCorpus(declarations: Record<string, unknown>, files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "rl-feat-inline-"));
  const vocabulary = JSON.parse(readFileSync(VOCAB, "utf8")) as Record<string, unknown>;
  writeFileSync(join(root, "renown-registry.json"), JSON.stringify({ ...vocabulary, ...declarations }));
  for (const [relative, text] of Object.entries(files)) {
    const absolute = join(root, relative);
    mkdirSync(join(absolute, ".."), { recursive: true });
    writeFileSync(absolute, text);
  }
  return root;
}

function docFor(root: string, relative: string, text?: string): Doc {
  const absolute = join(root, relative);
  return { uri: pathToFileURL(absolute).href, path: relative, text: text ?? readFileSync(absolute, "utf8") };
}

/** 0-based LSP position of a character index in ASCII-line text. */
function posOf(text: string, index: number): Position {
  const before = text.slice(0, index);
  const line = before.split("\n").length - 1;
  return { line, character: index - (before.lastIndexOf("\n") + 1) };
}

describe("completion (§1.2.1)", () => {
  test("the item set is the identity state: one item per declared handle and per declared tag, kinds pinned", async () => {
    const m = await features();
    const root = corpusCopy();
    const state = await stateOver(root);
    const doc = docFor(root, "docs/notes.md");
    const items = (m["completionsAt"] as (s: unknown, d: Doc, p: Position) => readonly Item[])(state, doc, { line: 0, character: 0 });
    expect(items.map((i) => i.label).sort()).toEqual([...HANDLES, ...TAGS].sort());
    for (const handle of HANDLES) expect(items.find((i) => i.label === handle)?.kind).toBe(18);
    for (const tag of TAGS) expect(items.find((i) => i.label === tag)?.kind).toBe(14);
  });

  test("textEdit replaces the maximal rag-name run containing the position; an empty run inserts at the position", async () => {
    const m = await features();
    const root = corpusCopy();
    const state = await stateOver(root);
    const completions = m["completionsAt"] as (s: unknown, d: Doc, p: Position) => readonly Item[];

    const text = "{<Draft memo. ^e_acm>}\n";
    const doc = { ...docFor(root, "docs/draft.md", text) };
    const runStart = text.indexOf("e_acm");
    const inside = posOf(text, runStart + 3);
    const items = completions(state, doc, inside);
    expect(items.length).toBeGreaterThan(0);
    for (const item of items) {
      expect(item.textEdit?.range).toEqual({ start: posOf(text, runStart), end: posOf(text, runStart + 5) });
      expect(item.textEdit?.newText).toBe(item.label);
    }

    const bare = "{<Draft memo. ^>}\n";
    const bareDoc = { ...docFor(root, "docs/draft.md", bare) };
    const at = posOf(bare, bare.indexOf("^") + 1);
    for (const item of completions(state, bareDoc, at)) {
      expect(item.textEdit?.range).toEqual({ start: at, end: at });
    }
  });

  test("Renown 1.1 completion treats uppercase ASCII as part of the same name run", async () => {
    const m = await features();
    const root = corpusCopy();
    const state = await stateOver(root);
    const text = "#!renown/1.1\n{<Draft memo. ^E_AcmE>}\n";
    const doc = docFor(root, "docs/draft.md", text);
    const completions = m["completionsAt"] as (s: unknown, d: Doc, p: Position) => readonly Item[];
    const start = text.indexOf("E_AcmE");
    const items = completions(state, doc, posOf(text, start + 3));
    expect(items.length).toBeGreaterThan(0);
    for (const item of items) {
      expect(item.textEdit?.range).toEqual({ start: posOf(text, start), end: posOf(text, start + 6) });
    }
  });

  test("a resolvable handle's item serves the definition and carries the receipt command; e_orphan and tags complete bare", async () => {
    const m = await features();
    const root = corpusCopy();
    const state = await stateOver(root);
    const text = "{<Draft memo. ^e_acm>}\n";
    const doc = docFor(root, "docs/draft.md", text);
    const items = (m["completionsAt"] as (s: unknown, d: Doc, p: Position) => readonly Item[])(state, doc, posOf(text, text.indexOf("e_acm") + 2));

    const acme = items.find((i) => i.label === "e_acme-corp");
    expect(acme?.documentation?.kind).toBe("markdown");
    expect(acme?.documentation?.value).toContain(ACME_V2);
    expect(acme?.documentation?.value).toContain("def-v2");
    expect(acme?.command?.command).toBe("renown.recordReceipt");
    expect(acme?.command?.title).toBe("renown: record receipt");
    expect(acme?.command?.arguments?.length).toBe(1);
    const args = acme?.command?.arguments?.[0] as { handle: string; defVersion: string; contextSha256: string; uri: string; range: Range };
    expect(args.handle).toBe("e_acme-corp");
    expect(args.defVersion).toBe("def-v2");
    expect(args.contextSha256).toBe(sha256(ACME_V2));
    expect(args.uri).toBe(doc.uri);
    expect(args.range).toEqual(acme?.textEdit?.range);

    const orphan = items.find((i) => i.label === "e_orphan");
    expect(orphan?.documentation).toBeUndefined();
    expect(orphan?.command).toBeUndefined();
    const tag = items.find((i) => i.label === "binds");
    expect(tag?.command).toBeUndefined();
  });

  test("a completed declared tag offers documented modifier snippets in an incomplete sequence", async () => {
    const m = await features();
    const root = corpusCopy();
    const state = await stateOver(root);
    const text = "{<Draft memo. ^binds";
    const doc = docFor(root, "docs/draft.md", text);
    const items = (m["completionsAt"] as (s: unknown, d: Doc, p: Position) => readonly Item[])(
      state,
      doc,
      posOf(text, text.length),
    );

    const tag = items.find((item) => item.label === "binds");
    expect(tag?.documentation?.value).toContain("binds-likelihood");
    expect(tag?.documentation?.value).toContain("required; scalar");
    expect(tag?.documentation?.value).toContain("[0, 1]");

    const snippet = items.find((item) => item.label === "binds — scalar modifier");
    expect(snippet?.kind).toBe(15);
    expect(snippet?.insertTextFormat).toBe(2);
    expect(snippet?.textEdit?.newText).toBe("binds[${1:value}]");
    expect(snippet?.textEdit?.range).toEqual({
      start: posOf(text, text.indexOf("binds")),
      end: posOf(text, text.length),
    });
  });
});

describe("hover and go-to-card (§1.2.2–.3, §1.2.7)", () => {
  test("hover serves defined identities and explains declared tags and unresolved rags in .rn files", async () => {
    const m = await features();
    const root = corpusCopy();
    const state = await stateOver(root);
    const doc = docFor(root, "docs/notes.md");
    const hoverAt = m["hoverAt"] as (s: unknown, d: Doc, p: Position) => { contents: { kind: string; value: string } } | null;

    const at = posOf(doc.text, doc.text.indexOf("e_acme-corp") + 4);
    const hover = hoverAt(state, doc, at);
    expect(hover?.contents.kind).toBe("markdown");
    expect(hover?.contents.value).toContain("def-v2");
    expect(hover?.contents.value).toContain(ACME_V2);

    expect(hoverAt(state, doc, posOf(doc.text, doc.text.indexOf("Acme announced") + 1))).toBeNull();
    const tag = hoverAt(state, doc, posOf(doc.text, doc.text.indexOf("binds") + 2));
    expect(tag?.contents.value).toContain("Declared tag");
    expect(tag?.contents.value).toContain("binds-likelihood");

    const unresolved = hoverAt(state, doc, posOf(doc.text, doc.text.indexOf("ship-confidence") + 2));
    expect(unresolved?.contents.value).toContain("^ship-confidence");
    expect(unresolved?.contents.value).toContain("Needs definition");

    const rnDoc = { ...doc, uri: doc.uri.replace(/notes\.md$/, "notes.rn"), path: "docs/notes.rn" };
    const rnHover = hoverAt(state, rnDoc, posOf(rnDoc.text, rnDoc.text.indexOf("e_acme-corp") + 4));
    expect(rnHover?.contents.value).toContain("def-v2");
  });

  test("hover reports each distinct drift kind on the card, sorted", async () => {
    const m = await features();
    const root = inlineCorpus(
      { entities: { e_gauge: { card: "entities/e_gauge.rn" } } },
      {
        "entities/e_gauge.rn":
          "# e_gauge\n\n{<Gauge, the submarine pressure line. ^def-v2(active)>}\n\n" +
          "{<Gauge, the pressure line. ^def-v1(superseded_by(def-v2),edit(narrow)," +
          "drift(scope-narrowed[0.8](judge(model-x))),drift(renamed[0.6](judge(model-x))))>}\n",
        "docs/use.md": "{<A gauge use. ^e_gauge>}\n",
      },
    );
    const state = await stateOver(root);
    const doc = docFor(root, "docs/use.md");
    const hover = (m["hoverAt"] as (s: unknown, d: Doc, p: Position) => { contents: { value: string } } | null)(
      state,
      doc,
      posOf(doc.text, doc.text.indexOf("e_gauge") + 2),
    );
    expect(hover).not.toBeNull();
    const value = hover?.contents.value ?? "";
    expect(value).toContain("renamed");
    expect(value).toContain("scope-narrowed");
    expect(value.indexOf("renamed")).toBeLessThan(value.indexOf("scope-narrowed"));
  });

  test("go-to-card: the active version's span; frozen handles hover `frozen` and get the zero range; card-less is null", async () => {
    const m = await features();
    const hoverAt = m["hoverAt"] as (s: unknown, d: Doc, p: Position) => { contents: { value: string } } | null;
    const definitionAt = m["definitionAt"] as (s: unknown, d: Doc, p: Position) => { uri: string; range: Range } | null;

    // Active: the Location targets the card file at the active version's
    // sequenceId byte span (derived through the frozen R2 readCard, no
    // magic numbers).
    const root = corpusCopy();
    const state = await stateOver(root);
    const doc = docFor(root, "docs/notes.md");
    const location = definitionAt(state, doc, posOf(doc.text, doc.text.indexOf("e_acme-corp") + 1));
    expect(location?.uri.endsWith("entities/e_acme-corp.rn")).toBe(true);
    const cardText = readFileSync(join(root, "entities/e_acme-corp.rn"), "utf8");
    const layer = parseRegistryFile(readFileSync(join(root, "renown-registry.json"), "utf8"));
    if (!layer.ok) throw new Error("fixture registry failed to parse");
    const merged = mergeRegistryLayers([layer.layer]);
    if (!merged.ok) throw new Error("fixture environment failed to merge");
    const card = readCard(cardText, "entities/e_acme-corp.rn", "e_acme-corp" as never, merged.environment);
    if (!card.ok) throw new Error("fixture card failed to read");
    const active = card.card.versions.find((v) => v.active);
    const span = /#b(\d+)-(\d+)$/.exec(active?.sequenceId ?? "");
    if (span === null) throw new Error("fixture card has no active sequence span");
    expect(location?.range).toEqual({
      start: posOf(cardText, Number(span[1])),
      end: posOf(cardText, Number(span[2])),
    });

    // Card-less: null.
    expect(definitionAt(state, doc, posOf(doc.text, doc.text.indexOf("e_orphan") + 1))).toBeNull();

    // Frozen: hover carries the `frozen` literal; the definition range is
    // the zero range.
    const frozenRoot = inlineCorpus(
      {
        entities: {
          e_pipe: { card: "entities/e_pipe.rn" },
          "e_pipe-a": { card: "entities/e_pipe-a.rn" },
          "e_pipe-b": { card: "entities/e_pipe-b.rn" },
        },
      },
      {
        "entities/e_pipe.rn":
          "# e_pipe\n\n{<Pipe, the conduit registry before the split. ^def-v1(edit(split)," +
          "drift(referent-split[0.9](judge(model-x))))>}\n\nJudgments:\n\n" +
          "{<Successors. ^split-into(e_pipe-a,e_pipe-b,effective(def-v1))>}\n",
        "entities/e_pipe-a.rn": "# e_pipe-a\n\n{<Pipe A, the upstream successor. ^def-v1(active)>}\n",
        "entities/e_pipe-b.rn": "# e_pipe-b\n\n{<Pipe B, the downstream successor. ^def-v1(active)>}\n",
        "docs/pipes.md": "{<A pipe use. ^e_pipe>}\n",
      },
    );
    const frozenState = await stateOver(frozenRoot);
    const pipesDoc = docFor(frozenRoot, "docs/pipes.md");
    const at = posOf(pipesDoc.text, pipesDoc.text.indexOf("e_pipe") + 1);
    expect(hoverAt(frozenState, pipesDoc, at)?.contents.value).toContain("frozen");
    const frozenLocation = definitionAt(frozenState, pipesDoc, at);
    expect(frozenLocation?.uri.endsWith("entities/e_pipe.rn")).toBe(true);
    expect(frozenLocation?.range).toEqual({ start: { line: 0, character: 0 }, end: { line: 0, character: 0 } });
  });

  test("Renown 1.1 hover preserves the exact form while go-to-definition opens its base-family card", async () => {
    const m = await features();
    const root = inlineCorpus(
      {},
      {
        "lexemes/signal.rn": "#!renown/1.1\n{<Lexeme family for Signal and signal. ^signal>}\n",
        "docs/use.md": "#!renown/1.1\n{<An exact form. ^Signal>}\n",
      },
    );
    const state = await stateOver(root);
    const doc = docFor(root, "docs/use.md");
    const at = posOf(doc.text, doc.text.indexOf("Signal") + 2);
    const hover = (m["hoverAt"] as (s: unknown, d: Doc, p: Position) => { contents: { value: string } } | null)(state, doc, at);
    expect(hover?.contents.value).toContain("^Signal");
    expect(hover?.contents.value).toContain("family **signal**");
    const location = (m["definitionAt"] as (s: unknown, d: Doc, p: Position) => { uri: string; range: Range } | null)(state, doc, at);
    expect(location?.uri.endsWith("lexemes/signal.rn")).toBe(true);
    expect(location?.range).toEqual({ start: { line: 0, character: 0 }, end: { line: 0, character: 0 } });
  });
});
