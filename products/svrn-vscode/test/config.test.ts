import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_CONFIG, initializeConfig, parseConfig } from "../src/core/config.ts";
import { read, scratch } from "./contract-fixtures.ts";

describe("SVRN config contract", () => {
  test("default parses to four targets and one rule", () => {
    const result = parseConfig(DEFAULT_CONFIG, "/home/sarthak");
    expect(result.diagnostics).toEqual([]);
    expect(result.config?.targets.map((target) => [target.id, target.form])).toEqual([
      ["claude-global", "md+rn"], ["codex-global", "md+rn"], ["claude-agents", "mixed"], ["soverain2", "rn"],
    ]);
    expect(result.config?.rules).toHaveLength(1);
  });

  const cases = [
    ["unknown-key", "bogus.key: yes", "unknown-key"],
    ["bad-value", "decisions.format: MALFORMED", "bad-value"],
    ["unknown-kind", "kind: MALFORMED", "unknown-kind"],
    ["unknown-form", "form: MALFORMED", "unknown-form"],
    ["duplicate-id", "id: claude-global", "duplicate-id"],
    ["unknown-target", "to: not-declared", "unknown-target"],
    ["relative-path", "path: relative/file.md", "relative-path"],
    ["missing-sub-address", "to: claude-agents", "missing-sub-address"],
    ["rule-rag-not-action", "when: undeclared-action", "rule-rag-not-action"],
  ] as const;

  for (const [name, mutation, token] of cases) {
    test(`${name} refuses a non-empty malformed value`, () => {
      const base = DEFAULT_CONFIG;
      const text = name === "duplicate-id"
        ? `${base}\n${base.match(/\{<record: propagation-target[\s\S]*?\^propagation-target>}/)?.[0] ?? mutation}`
        : name === "unknown-kind" ? base.replace("kind: markdown-region", mutation)
        : name === "unknown-form" ? base.replace("form: md+rn", mutation)
        : name === "unknown-target" ? base.replace("to: claude-global, codex-global", mutation)
        : name === "relative-path" ? base.replace("path: ~/.claude/CLAUDE.md", mutation)
        : name === "missing-sub-address" ? `${base}\n{<record: propagation-rule\nschema: svrn/propagation-rule@1\nid: agents\nwhen: agent-definition\n${mutation}\n^propagation-rule>}`
        : name === "rule-rag-not-action" ? base.replace("when: product-philosophy | design-philosophy | philosophy | principle", mutation)
        : `${base.replace(/^\{<record: svrn-config/m, `{<record: svrn-config\n${mutation}`)}`;
      expect(parseConfig(text, "/h").diagnostics.map((diagnostic) => diagnostic.class)).toContain(token);
    });
  }

  test("missing effects is refused", () => {
    const text = DEFAULT_CONFIG.replace(/\n\{<record: effects[\s\S]*?\^effects>}\n/, "\n");
    expect(parseConfig(text, "/h").diagnostics.map((diagnostic) => diagnostic.class)).toContain("missing-effects");
  });

  test("empty config is refused", () => {
    expect(parseConfig("\n", "/h").diagnostics.map((diagnostic) => diagnostic.class)).toEqual(["empty-config"]);
  });

  test("tilde expands only from the injected home", () => {
    const result = parseConfig(DEFAULT_CONFIG, "/injected-home");
    expect(result.config?.targets[0]?.path).toBe("/injected-home/.claude/CLAUDE.md");
  });

  test("init writes DEFAULT_CONFIG only when absent", () => {
    const root = scratch("svrn-config-");
    expect(initializeConfig(root).created).toBe(true);
    const path = join(root, "svrn", "config.rn");
    expect(existsSync(path)).toBe(true);
    expect(read(path)).toBe(DEFAULT_CONFIG);
    expect(initializeConfig(root).created).toBe(false);
    expect(read(path)).toBe(DEFAULT_CONFIG);
  });
});
