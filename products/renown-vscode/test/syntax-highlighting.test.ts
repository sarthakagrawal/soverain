import { beforeAll, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadWASM, OnigScanner, OnigString } from "vscode-oniguruma";
import { Registry, parseRawGrammar, type IRawGrammar } from "vscode-textmate";

const PRODUCT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const require = createRequire(import.meta.url);
const grammarFiles: Record<string, string> = {
  "text.html.markdown.renown": join(PRODUCT, "syntaxes", "renown.tmLanguage.json"),
  "source.renown.embedded": join(PRODUCT, "syntaxes", "renown-embedded.tmLanguage.json"),
  "renown.injection": join(PRODUCT, "syntaxes", "renown-injection.tmLanguage.json"),
};

interface Theme {
  readonly colors: Readonly<Record<string, string>>;
  readonly tokenColors: readonly { readonly settings?: { readonly foreground?: string } }[];
}

function theme(name: string): Theme {
  return JSON.parse(readFileSync(join(PRODUCT, "themes", name), "utf8")) as Theme;
}

function relativeLuminance(hex: string): number {
  const channels = [1, 3, 5].map((offset) => Number.parseInt(hex.slice(offset, offset + 2), 16) / 255);
  const linear = channels.map((value) => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  return 0.2126 * linear[0]! + 0.7152 * linear[1]! + 0.0722 * linear[2]!;
}

function contrast(left: string, right: string): number {
  const a = relativeLuminance(left);
  const b = relativeLuminance(right);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

beforeAll(async () => {
  const wasm = readFileSync(require.resolve("vscode-oniguruma/release/onig.wasm"));
  await loadWASM(wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength));
});

function registry(extra: Record<string, IRawGrammar> = {}, injections: Record<string, string[]> = {}): Registry {
  return new Registry({
    onigLib: Promise.resolve({
      createOnigScanner: (sources) => new OnigScanner(sources),
      createOnigString: (text) => new OnigString(text),
    }),
    loadGrammar: async (scopeName) => {
      const path = grammarFiles[scopeName];
      if (path !== undefined) return parseRawGrammar(readFileSync(path, "utf8"), path);
      return extra[scopeName] ?? null;
    },
    getInjections: (scopeName) => injections[scopeName] ?? [],
  });
}

function scopesAt(tokens: readonly { startIndex: number; endIndex: number; scopes: string[] }[], line: string, fragment: string): readonly string[] {
  const index = line.indexOf(fragment);
  if (index < 0) throw new Error(`missing fragment ${fragment}`);
  return tokens.find((token) => token.startIndex <= index && token.endIndex > index)?.scopes ?? [];
}

describe("Renown TextMate grammar", () => {
  test("direct, meta, modifier, delimiter, and escape roles receive distinct scopes", async () => {
    const grammar = await registry().loadGrammar("source.renown.embedded");
    if (grammar === null) throw new Error("embedded Renown grammar did not load");
    const line = "{<A \\^literal ^topic(confidence[0.5],tone)>}";
    const result = grammar.tokenizeLine(line);
    expect(scopesAt(result.tokens, line, "{<")).toContain("punctuation.definition.sequence.begin.renown");
    expect(scopesAt(result.tokens, line, "\\^literal")).toContain("constant.character.escape.renown");
    expect(scopesAt(result.tokens, line, "topic")).toContain("entity.name.type.rag.renown");
    expect(scopesAt(result.tokens, line, "confidence")).toContain("entity.other.attribute-name.meta.renown");
    expect(scopesAt(result.tokens, line, "0.5")).toContain("constant.numeric.modifier.renown");
    expect(scopesAt(result.tokens, line, ">}")).toContain("punctuation.definition.sequence.end.renown");
  });

  test("an unfinished sequence keeps its useful lexical roles", async () => {
    const grammar = await registry().loadGrammar("source.renown.embedded");
    if (grammar === null) throw new Error("embedded Renown grammar did not load");
    const line = "{<unfinished prose ^topic(confidence[0.5";
    const tokens = grammar.tokenizeLine(line).tokens;
    expect(scopesAt(tokens, line, "{<")).toContain("punctuation.definition.sequence.begin.renown");
    expect(scopesAt(tokens, line, "topic")).toContain("entity.name.type.rag.renown");
    expect(scopesAt(tokens, line, "confidence")).toContain("entity.other.attribute-name.meta.renown");
    expect(scopesAt(tokens, line, "0.5")).toContain("constant.numeric.modifier.renown");
  });

  test("native Renown preserves Markdown inline-code and fenced-code opacity", async () => {
    const markdown: IRawGrammar = {
      scopeName: "text.html.markdown",
      patterns: [
        { begin: "^```", end: "^```", name: "markup.raw.block.markdown" },
        { match: "`[^`]*`", name: "markup.inline.raw.string.markdown" },
      ],
    };
    const grammar = await registry({ "text.html.markdown": markdown }).loadGrammar("text.html.markdown.renown");
    if (grammar === null) throw new Error("native Renown grammar did not load");

    const inline = "literal `{<not ^renown>}` then {<active ^topic>}";
    const inlineTokens = grammar.tokenizeLine(inline).tokens;
    expect(scopesAt(inlineTokens, inline, "not")).not.toContain("entity.name.type.rag.renown");
    expect(scopesAt(inlineTokens, inline, "topic")).toContain("entity.name.type.rag.renown");

    const open = grammar.tokenizeLine("```ts");
    const opaque = grammar.tokenizeLine("{<not code ^topic>}", open.ruleStack);
    expect(scopesAt(opaque.tokens, "{<not code ^topic>}", "topic")).not.toContain("entity.name.type.rag.renown");
    const close = grammar.tokenizeLine("```", opaque.ruleStack);
    const active = grammar.tokenizeLine("{<active ^topic>}", close.ruleStack);
    expect(scopesAt(active.tokens, "{<active ^topic>}", "topic")).toContain("entity.name.type.rag.renown");
  });

  test("the host injection colors comments without touching program text", async () => {
    const host: IRawGrammar = {
      scopeName: "source.ts",
      patterns: [{ begin: "//", end: "$", name: "comment.line.double-slash.ts" }],
    };
    const grammar = await registry({ "source.ts": host }, { "source.ts": ["renown.injection"] }).loadGrammar("source.ts");
    if (grammar === null) throw new Error("host grammar did not load");
    const program = "const fake = '{<x ^topic>}'";
    const comment = "// {<x ^topic>}";
    expect(scopesAt(grammar.tokenizeLine(program).tokens, program, "topic")).not.toContain("entity.name.type.rag.renown");
    expect(scopesAt(grammar.tokenizeLine(comment).tokens, comment, "topic")).toContain("entity.name.type.rag.renown");
  });

  test("both optional themes keep every syntax foreground above 4.5:1", () => {
    for (const file of ["renown-obsidian-color-theme.json", "renown-paper-color-theme.json"]) {
      const value = theme(file);
      const background = value.colors["editor.background"];
      const foregrounds = [value.colors["editor.foreground"], ...value.tokenColors.map((entry) => entry.settings?.foreground)];
      expect(background).toMatch(/^#[0-9A-F]{6}$/);
      for (const foreground of foregrounds) {
        expect(foreground).toMatch(/^#[0-9A-F]{6}$/);
        expect(contrast(background!, foreground!)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});
