/**
 * Red-phase suite for scripts/renown-adoption-scan.ts — Track M1 of
 * plans/dogfooding-closure_20260828.rn (the ADR-0030 adoption scanner).
 *
 * {<The classification law under test: docs are annotated (≥1 sequence per
 * ~100 lines, or ≥3 total), thin (≥1), bare (0), with renown-in-name-only
 * flagged at ≥100 lines and 0 sequences; code files are renown-commented
 * (≥1 sequence inside a comment), commented-plain (comments, 0 sequences),
 * or uncommented — decided by the real host profiles, so a `{<` inside a
 * string literal never counts. ^contract ^invariant>}
 */
import { describe, test, expect } from "bun:test";
import {
  aggregate,
  classifyCode,
  classifyDoc,
  countRnSequences,
  packageOf,
  renderRnProjection,
  shouldScanCode,
} from "./renown-adoption-scan.ts";

describe("doc-side classification", () => {
  test("countRnSequences counts `{<` openers", () => {
    expect(countRnSequences("no sequences here")).toBe(0);
    expect(countRnSequences("{<one ^tag>} and {<two ^tag>}")).toBe(2);
  });

  test("bare: zero sequences", () => {
    const doc = classifyDoc("adr/x.rn", "# Title\n\nplain prose\n");
    expect(doc.classification).toBe("bare");
    expect(doc.inNameOnly).toBe(false);
  });

  test("thin: one sequence in a 150-line file (below the per-100-lines floor)", () => {
    const body = "line\n".repeat(148);
    const doc = classifyDoc("adr/x.rn", `# T\n{<claim ^tag>}\n${body}`);
    expect(doc.lines).toBeGreaterThanOrEqual(150);
    expect(doc.classification).toBe("thin");
  });

  test("annotated: three sequences anywhere, or one per ~100 lines", () => {
    const three = classifyDoc("a.rn", "{<a ^t>}\n{<b ^t>}\n{<c ^t>}\n" + "line\n".repeat(400));
    expect(three.classification).toBe("annotated");
    const dense = classifyDoc("b.rn", "{<a ^t>}\n" + "line\n".repeat(50));
    expect(dense.classification).toBe("annotated");
  });

  test("renown-in-name-only: >=100 lines with zero sequences", () => {
    const doc = classifyDoc("dev_status.rn", "line\n".repeat(120));
    expect(doc.classification).toBe("bare");
    expect(doc.inNameOnly).toBe(true);
  });
});

describe("code-side classification (through the real host profiles)", () => {
  test("a ts file with a renown comment is renown-commented", () => {
    const source = "// {<Load-bearing claim. ^invariant>}\nexport const x = 1;\n";
    expect(classifyCode("packages/p/src/a.ts", source).classification).toBe("renown-commented");
  });

  test("a `{<` inside a string literal does not count — but plain comments do", () => {
    const source = 'const s = "{<not a sequence ^tag>}";\n// just a plain comment\nexport const x = 1;\n';
    const code = classifyCode("packages/p/src/a.ts", source);
    expect(code.classification).toBe("commented-plain");
    expect(code.sequences).toBe(0);
  });

  test("a file with no comments at all is uncommented", () => {
    expect(classifyCode("packages/p/src/a.ts", "export const x = 1;\n").classification).toBe("uncommented");
  });

  test("rust files classify through the rust profile", () => {
    const rn = "//! {<Apply order is fixed. ^decision>}\nfn main() {}\n";
    expect(classifyCode("native/src/launch.rs", rn).classification).toBe("renown-commented");
    const plain = 'fn main() { let s = "{<no>}"; } // note\n';
    expect(classifyCode("native/src/plain.rs", plain).classification).toBe("commented-plain");
  });

  test("Track M4: shell files classify through the shell profile — a `#` comment counts, a `#` inside a string does not", () => {
    const rn = "#!/usr/bin/env bash\n# {<Deploy in order. ^decision>}\necho hi\n";
    expect(classifyCode("checkpoints/demo.sh", rn).classification).toBe("renown-commented");
    const plain = 'echo "{<no ^tag>}" # just a plain note\n';
    expect(classifyCode("checkpoints/plain.sh", plain).classification).toBe("commented-plain");
  });

  test("Track M4: a single-quoted heredoc/string payload is visible to the shell profile too", () => {
    const heredoc = "cat <<'EOF'\n{<Payload sequence. ^decision>}\nEOF\n";
    expect(classifyCode("checkpoints/heredoc.sh", heredoc).classification).toBe("renown-commented");
  });
});

describe("package aggregation", () => {
  test("packageOf groups by workspace package, product, or top-level directory", () => {
    expect(packageOf("packages/renown-core/src/parse.ts")).toBe("packages/renown-core");
    expect(packageOf("products/renown-vscode/src/x.ts")).toBe("products/renown-vscode");
    expect(packageOf("fleet/src/capabilities.ts")).toBe("fleet");
    expect(packageOf("subagent/hooks/check-adr.ts")).toBe("subagent");
  });

  test("shouldScanCode excludes tests, node_modules, .worktrees, and .d.ts", () => {
    expect(shouldScanCode("packages/p/src/a.ts")).toBe(true);
    expect(shouldScanCode("packages/p/native/src/a.rs")).toBe(true);
    expect(shouldScanCode("packages/p/test/a.test.ts")).toBe(false);
    expect(shouldScanCode("packages/p/src/a.spec.ts")).toBe(false);
    expect(shouldScanCode("packages/p/test/helpers.ts")).toBe(false);
    expect(shouldScanCode("node_modules/x/a.ts")).toBe(false);
    expect(shouldScanCode(".worktrees/w/src/a.ts")).toBe(false);
    expect(shouldScanCode("packages/p/src/types.d.ts")).toBe(false);
  });

  test("Track M4: shouldScanCode's denominator gains non-test .sh files", () => {
    expect(shouldScanCode("checkpoints/svrn-demo.sh")).toBe(true);
    expect(shouldScanCode("bootstrap/linux/bin/doctor.sh")).toBe(true);
    expect(shouldScanCode("packages/p/test/fixture.sh")).toBe(false);
    expect(shouldScanCode("node_modules/x/a.sh")).toBe(false);
  });

  test("aggregate produces the dogfood/renown-adoption@1 shape with consistent totals", () => {
    const docs = [
      classifyDoc("a.rn", "{<a ^t>}\n"),
      classifyDoc("b.rn", "plain\n"),
      classifyDoc("c.rn", "line\n".repeat(120)),
    ];
    const code = [
      classifyCode("packages/p/src/a.ts", "// {<x ^t>}\nexport const a = 1;\n"),
      classifyCode("packages/p/src/b.ts", "// plain\nexport const b = 1;\n"),
      classifyCode("fleet/src/c.ts", "export const c = 1;\n"),
    ];
    const report = aggregate(docs, code, "2026-08-28T00:00:00.000Z");
    expect(report.schemaVersion).toBe("dogfood/renown-adoption@1");
    expect(report.docs.rnFiles).toBe(3);
    expect(report.docs.annotated).toBe(1);
    expect(report.docs.bare).toBe(2);
    expect(report.docs.inNameOnly).toEqual(["c.rn"]);
    expect(report.code.totals.files).toBe(3);
    expect(report.code.totals.renownCommented).toBe(1);
    expect(report.code.totals.commentedPlain).toBe(1);
    expect(report.code.totals.uncommented).toBe(1);
    const pkg = report.code.perPackage.find((p) => p.package === "packages/p");
    expect(pkg).toMatchObject({ renownCommented: 1, commentedPlain: 1, uncommented: 0 });
  });

  test("Track M4: a .sh file's classification naturally joins its top-level-directory package row, no special-casing", () => {
    const code = [
      classifyCode("packages/p/src/a.ts", "// {<x ^t>}\nexport const a = 1;\n"),
      classifyCode("checkpoints/svrn-demo.sh", "# {<y ^t>}\necho hi\n"),
      classifyCode("checkpoints/plain.sh", "echo hi\n"),
    ];
    const report = aggregate([], code, "2026-08-28T00:00:00.000Z");
    const pkg = report.code.perPackage.find((p) => p.package === "checkpoints");
    expect(pkg).toMatchObject({ renownCommented: 1, commentedPlain: 0, uncommented: 1 });
  });
});

describe("the .rn projection", () => {
  test("renderRnProjection carries the headline numbers and is itself renown-annotated", () => {
    const report = aggregate(
      [classifyDoc("a.rn", "{<a ^t>}\n")],
      [classifyCode("packages/p/src/a.ts", "// {<x ^t>}\nexport const a = 1;\n")],
      "2026-08-28T00:00:00.000Z",
    );
    const rn = renderRnProjection(report);
    expect(rn).toContain("{<");
    expect(rn).toContain("^measurement");
    expect(rn).toContain("1/1");
  });

  test("Track M1 fix (b): the header pins the 'sequence = counted occurrence' definition", () => {
    const report = aggregate([], [], "2026-08-28T00:00:00.000Z");
    const rn = renderRnProjection(report);
    expect(rn).toContain("sequence = counted occurrence");
  });

  test("Track M1 fix (c): the report records the deep-import deviation as an owed export ceremony", () => {
    const report = aggregate([], [], "2026-08-28T00:00:00.000Z");
    const rn = renderRnProjection(report);
    expect(rn.toLowerCase()).toContain("deep import");
    expect(rn).toContain("resolve.ts");
    expect(rn.toLowerCase()).toContain("owed");
    expect(rn).toContain("rustProfile");
    expect(rn).toContain("shellProfile");
  });
});
