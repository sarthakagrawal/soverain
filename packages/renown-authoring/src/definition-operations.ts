import { join } from "node:path";

export function buildFrozenDefinitionSource(
  source: string,
  operation: "split" | "merge",
  targets: readonly string[],
  judgment: { readonly likelihood: string; readonly author: string; readonly basis: string | null },
): string | null {
  const active = /\^def-v(\d+)\(active\)/;
  const match = active.exec(source);
  if (match === null) return null;
  const n = Number(match[1]);
  const driftKind = operation === "split" ? "referent-split" : "referent-merged";
  const basis = judgment.basis === null ? "" : `,basis(${judgment.basis})`;
  const terminal = source.replace(active, `^def-v${String(n)}(edit(${operation}),drift(${driftKind}[${judgment.likelihood}](judge(${judgment.author})${basis})))`).trimEnd();
  const relation = operation === "split"
    ? `^split-into(${targets.join(",")},effective(def-v${String(n)}))`
    : `^merged-into(${targets[0]},effective(def-v${String(n)}))`;
  const prose = operation === "split" ? "Successors." : "Merged target.";
  return `${terminal}\n\nJudgments:\n\n{<${prose} ${relation}>}\n`;
}
