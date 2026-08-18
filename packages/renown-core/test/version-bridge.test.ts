import { describe, expect, test } from "bun:test";
import {
  RENOWN_1_1_DIRECTIVE,
  RENOWN_SUPPORTED_GRAMMAR_VERSIONS,
  inspectRenownGrammarVersion,
  markdownProfile,
  parseDocument,
  stripDocument,
} from "../src/index.ts";

const options = { documentId: "bridge.rn" as never, profile: markdownProfile };

describe("Renown 1.1 lowercase compatibility bridge [ADR-0021]", () => {
  test("headerless files remain 1.0 and preserve existing parse/strip behavior", () => {
    const source = "{<legacy ^lowercase>}\n";
    expect(inspectRenownGrammarVersion(source)).toEqual({ grammarVersion: "renown/1.0", declared: false, directiveEnd: 0 });
    expect(parseDocument(source, options).ok).toBe(true);
    expect(stripDocument(source, options)).toMatchObject({ ok: true, output: "legacy\n" });
    expect(RENOWN_SUPPORTED_GRAMMAR_VERSIONS).toEqual(["renown/1.0"]);
  });

  test("recognizes only the exact byte-zero 1.1 directive line", () => {
    expect(inspectRenownGrammarVersion(`${RENOWN_1_1_DIRECTIVE}\ntext`)).toMatchObject({ grammarVersion: "renown/1.1", declared: true });
    expect(inspectRenownGrammarVersion(`${RENOWN_1_1_DIRECTIVE}\r\ntext`)).toMatchObject({ grammarVersion: "renown/1.1", declared: true });
    for (const source of [` ${RENOWN_1_1_DIRECTIVE}\n`, `\uFEFF${RENOWN_1_1_DIRECTIVE}\n`, `x\n${RENOWN_1_1_DIRECTIVE}\n`, `${RENOWN_1_1_DIRECTIVE} trailing\n`]) {
      expect(inspectRenownGrammarVersion(source).grammarVersion).toBe("renown/1.0");
    }
  });

  test("returns RN103 before producing an AST or stripped output", () => {
    const source = `${RENOWN_1_1_DIRECTIVE}\n{<future ^Uppercase>}\n`;
    const parsed = parseDocument(source, options);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.diagnostics).toHaveLength(1);
      expect(parsed.diagnostics[0]).toMatchObject({ code: "RN103", severity: "error", span: { startByte: 0, endByte: 12, startLine: 1, endLine: 1 } });
      expect(parsed.diagnostics[0]!.message).toContain("recognized but unsupported");
    }
    const stripped = stripDocument(source, options);
    expect(stripped.ok).toBe(false);
    expect("output" in stripped).toBe(false);
  });
});
