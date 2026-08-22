import { describe, expect, test } from "bun:test";
import { selectForTargets } from "../src/core/select.ts";
import { sourcesFromText } from "../src/core/sources.ts";
import type { PropagationRule, PropagationTarget } from "../src/core/config.ts";

const targets: PropagationTarget[] = [
  { id: "claude-global", kind: "markdown-region", form: "md+rn", path: "/h/.claude/CLAUDE.md" },
  { id: "codex-global", kind: "markdown-region", form: "md+rn", path: "/h/.codex/AGENTS.md" },
  { id: "claude-agents", kind: "agent-definition", form: "mixed", path: "/h/.claude/agents" },
];
const rules: PropagationRule[] = [{ id: "philosophy", when: ["principle"], to: ["claude-global", "codex-global"] }];

function selected(text: string) {
  return selectForTargets(sourcesFromText(text, "source.rn").sources, rules, targets);
}

describe("selection by written action rags", () => {
  test("rule matches a written rag", () => expect(selected("{<A. ^principle>}").map((item) => item.targetId)).toEqual(["claude-global", "codex-global"]));
  test("to meta-rag routes directly", () => expect(selected("{<A. ^to(claude-global)>}").map((item) => item.targetId)).toEqual(["claude-global"]));
  test("sub-address is retained", () => expect(selected("{<A. ^to(claude-agents(merge-gate-reviewer))>}")[0]?.subAddress).toBe("merge-gate-reviewer"));
  test("no-propagate always wins", () => expect(selected("{<A. ^principle ^no-propagate>}")).toEqual([]));
  test("outer selected sequence suppresses selected inner sequence", () => expect(selected("{<outer {<inner ^principle>} ^principle>}")).toHaveLength(2));
  test("inherited rags do not select the outer sequence", () => expect(selected("{<outer {<inner ^principle>}>}").filter((item) => item.bytes.startsWith("{<outer"))).toEqual([]));
  test("items are ordered by path and byte", () => expect(selected("{<first ^principle>}\n{<second ^principle>}").filter((item) => item.targetId === "claude-global").map((item) => item.bytes)).toEqual(["{<first ^principle>}", "{<second ^principle>}"]));
  test("modifier does not change rag matching", () => expect(selected("{<A. ^principle[0.4]>}")).toHaveLength(2));
  test("one sequence may route to multiple targets", () => expect(new Set(selected("{<A. ^principle>}").map((item) => item.targetId))).toEqual(new Set(["claude-global", "codex-global"])));
  test("nothing selects without a rule or to rag", () => expect(selected("{<A. ^note>}")).toEqual([]));
});
