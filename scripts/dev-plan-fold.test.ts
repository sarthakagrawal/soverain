import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "..");
const RENOWN = resolve(ROOT, "packages/renown-index/src/cli.ts");
const SOURCE = resolve(ROOT, "dev_plan.md");
const TARGET = resolve(ROOT, "dev_plan.rn");

function sequences(text: string): string[] {
  const found: string[] = [];
  let start = -1;
  let depth = 0;
  for (let index = 0; index < text.length - 1; index += 1) {
    const pair = text.slice(index, index + 2);
    if (pair === "{<") {
      if (depth === 0) start = index;
      depth += 1;
      index += 1;
    } else if (pair === ">}" && depth > 0) {
      depth -= 1;
      index += 1;
      if (depth === 0) found.push(text.slice(start, index + 1));
    }
  }
  expect(depth).toBe(0);
  return found;
}

describe("canonical development plan", () => {
  test("folds the rebuild week into the Renown plan", () => {
    expect(existsSync(SOURCE)).toBe(false);

    const text = readFileSync(TARGET, "utf8");
    expect(text.startsWith("#!renown/1.1\n")).toBe(true);
    expect(text).toContain("## 2026-09-12 — the rebuild week, as planned");
    expect(text).toContain("This file is the dispatch-ready elaboration of one week's work");
    expect(text).toContain("Named so they are cut on purpose rather than forgotten");

    const active = text
      .split("### Active sequence fold\n\n", 2)[1]!
      .split("\n\n### Verbatim source bytes", 1)[0]!;
    const sourceSequences = sequences(active).map((sequence) => sequence
      .replace("^dated-2026-09-12", "^2026-09-12")
      .replace("^l6", "^L6")
      .replace("^defaults-in-effect(w)", "^defaults-in-effect(W)"));
    expect(sourceSequences).toHaveLength(45);
    expect(createHash("sha256").update(sourceSequences.join("\n\n")).digest("hex"))
      .toBe("202b3a782609ba6c570bf65af018125c9ad766e98bbe9be5ed05d64e409dc64e");
    expect(text).toContain("^re-verified ^2026-09-12>}");
    expect(text).toContain("^question ^L6 ^defaults-in-effect(W)>}");

    const checked = Bun.spawnSync(["bun", RENOWN, "check", TARGET, "--profile", "markdown"]);
    expect(checked.exitCode).toBe(0);
  });
});
