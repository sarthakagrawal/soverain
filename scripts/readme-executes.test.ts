/**
 * Tests for scripts/readme-executes.ts — Track G of
 * plans/PLAN_portrait-one-shot_20260902.rn.
 *
 * {<Two layers, on purpose. The unit tests below drive the pure parser and
 * classifiers against small synthetic fixtures — fast, no subprocess, no
 * dependence on README.md's current content. The one integration test at the
 * bottom is the actual ratchet gate the plan asks for: it runs the REAL
 * analysis over the REAL README.md (real `bunx tsc`, real `renown check`
 * subprocesses) and cross-checks it against the checked-in allowlist. That
 * test is slow (~1-3s, all subprocess time) and deliberately not mocked —
 * a mocked version could never catch a README edit that fixes, or breaks, a
 * block. ^decision ^why>}
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  analyzeReadme,
  buildReport,
  classifyKind,
  extractImportSpecifiers,
  hasSudo,
  leadingCommand,
  parseReadmeBlocks,
  REPO_ROOT,
  renderReportJson,
  sha256,
  type CheckResult,
} from "./readme-executes.ts";

// ─── classifyKind ───────────────────────────────────────────────────────────

describe("classifyKind", () => {
  test("recognizes bash regardless of trailing whitespace", () => {
    expect(classifyKind("bash")).toBe("bash");
    expect(classifyKind("bash ")).toBe("bash");
    expect(classifyKind("bash\r")).toBe("bash");
  });

  test("recognizes typescript regardless of case or trailing whitespace", () => {
    expect(classifyKind("typescript")).toBe("typescript");
    expect(classifyKind("TypeScript")).toBe("typescript");
    expect(classifyKind("TypeScript ")).toBe("typescript");
  });

  test("recognizes renown exactly", () => {
    expect(classifyKind("renown")).toBe("renown");
  });

  test("falls back to other for anything else, including empty", () => {
    expect(classifyKind("")).toBe("other");
    expect(classifyKind("js")).toBe("other");
    expect(classifyKind("python")).toBe("other");
  });
});

// ─── parseReadmeBlocks ──────────────────────────────────────────────────────

describe("parseReadmeBlocks", () => {
  const fixture = [
    "# Title",
    "",
    "Some prose.",
    "```bash ",
    "sudo soverain",
    "```",
    "",
    "More prose.",
    "```TypeScript",
    'import { ground } from "harkness"',
    "```",
    "",
    "```renown",
    "{<hello ^wink>}",
    "```",
    "",
  ].join("\n");

  const blocks = parseReadmeBlocks(fixture);

  test("finds exactly the three fenced blocks, in order", () => {
    expect(blocks).toHaveLength(3);
    expect(blocks.map((b) => b.ordinal)).toEqual([1, 2, 3]);
  });

  test("records the 1-based line of the opening fence", () => {
    expect(blocks[0]?.line).toBe(4);
    expect(blocks[1]?.line).toBe(9);
    expect(blocks[2]?.line).toBe(13);
  });

  test("keeps the raw info string verbatim, trailing space and all", () => {
    expect(blocks[0]?.infoString).toBe("bash ");
    expect(blocks[1]?.infoString).toBe("TypeScript");
    expect(blocks[2]?.infoString).toBe("renown");
  });

  test("classifies kind from the info string", () => {
    expect(blocks.map((b) => b.kind)).toEqual(["bash", "typescript", "renown"]);
  });

  test("captures the exact content between the fences", () => {
    expect(blocks[0]?.content).toBe("sudo soverain");
    expect(blocks[1]?.content).toBe('import { ground } from "harkness"');
    expect(blocks[2]?.content).toBe("{<hello ^wink>}");
  });

  test("digest is the sha256 of the exact content, reproducible", () => {
    expect(blocks[0]?.digest).toBe(sha256("sudo soverain"));
    expect(blocks[0]?.digest).toHaveLength(64);
  });

  test("two blocks with different content never share a digest", () => {
    const digests = new Set(blocks.map((b) => b.digest));
    expect(digests.size).toBe(blocks.length);
  });

  test("a document with no fences produces no blocks", () => {
    expect(parseReadmeBlocks("just prose\nno fences here\n")).toHaveLength(0);
  });
});

// ─── extractImportSpecifiers ────────────────────────────────────────────────

describe("extractImportSpecifiers", () => {
  test("extracts a single named import", () => {
    expect(extractImportSpecifiers('import { desk } from "writ"')).toEqual(["writ"]);
  });

  test("extracts every import in a multi-line block, in document order", () => {
    const source = [
      'import { ground, scope, workspace } from "harkness"',
      'import { tag } from "renown"',
      'import { Builder } from "sva"',
    ].join("\n");
    expect(extractImportSpecifiers(source)).toEqual(["harkness", "renown", "sva"]);
  });

  test("extracts a subpath specifier verbatim, without splitting the root", () => {
    expect(extractImportSpecifiers('import { poetry } from "writ/desks"')).toEqual(["writ/desks"]);
  });

  test("a block with no import statement yields an empty list", () => {
    expect(extractImportSpecifiers("const x = 1\nexport { x }")).toEqual([]);
  });

  test("handles type-only imports", () => {
    expect(extractImportSpecifiers('import type { Foo } from "bar"')).toEqual(["bar"]);
  });
});

// ─── hasSudo / leadingCommand ───────────────────────────────────────────────

describe("hasSudo", () => {
  test("detects a bare sudo invocation", () => {
    expect(hasSudo("sudo soverain")).toBe(true);
    expect(hasSudo("npm install -g soverain\nsudo soverain harkness writ")).toBe(true);
  });

  test("does not false-positive on a word merely containing 'sudo'", () => {
    expect(hasSudo("pseudorandom soup")).toBe(false);
  });

  test("no sudo at all", () => {
    expect(hasSudo("git status\ngit push")).toBe(false);
  });
});

describe("leadingCommand", () => {
  test("skips leading comments and blank lines", () => {
    expect(leadingCommand("# a comment\n\nwrit desk poetry")).toBe("writ");
  });

  test("returns the first token of the first real line", () => {
    expect(leadingCommand("sudo soverain harkness writ")).toBe("sudo");
  });

  test("a block that is entirely comments yields null", () => {
    expect(leadingCommand("# only a comment\n# another")).toBeNull();
  });
});

// ─── buildReport (pure aggregation) ─────────────────────────────────────────

describe("buildReport", () => {
  const source = [
    "```bash",
    "sudo x",
    "```",
    "```typescript",
    'import { a } from "harkness"',
    "```",
    "```renown",
    "{<a ^b>}",
    "```",
    "```text",
    "plain",
    "```",
  ].join("\n");
  const blocks = parseReadmeBlocks(source);

  test("counts blocks by kind and aggregates pass/fail/not-executed correctly", () => {
    const tsResults = new Map<number, CheckResult>([
      [blocks[1]!.ordinal, { status: "fail", diagnostics: ["TS2307: Cannot find module 'harkness'."] }],
    ]);
    const renownResults = new Map<number, CheckResult>([[blocks[2]!.ordinal, { status: "pass", diagnostics: [] }]]);
    const report = buildReport("README.md", source, blocks, tsResults, renownResults);

    expect(report.schema).toBe("readme-executes/1");
    expect(report.totalBlocks).toBe(4);
    expect(report.counts).toEqual({ bash: 1, typescript: 1, renown: 1, other: 1 });
    // executed = typescript + renown blocks only (bash and other are never executed)
    expect(report.execution.executed).toBe(2);
    expect(report.execution.notExecuted).toBe(2);
    expect(report.execution.pass).toBe(1);
    expect(report.execution.fail).toBe(1);

    const bashReport = report.blocks.find((b) => b.kind === "bash")!;
    expect(bashReport.status).toBe("not-executed");
    expect(bashReport.hasSudo).toBe(true);

    const otherReport = report.blocks.find((b) => b.kind === "other")!;
    expect(otherReport.status).toBe("not-executed");

    const tsReport = report.blocks.find((b) => b.kind === "typescript")!;
    expect(tsReport.status).toBe("fail");
    expect(tsReport.imports).toEqual(["harkness"]);
    expect(tsReport.diagnostics).toEqual(["TS2307: Cannot find module 'harkness'."]);

    const rnReport = report.blocks.find((b) => b.kind === "renown")!;
    expect(rnReport.status).toBe("pass");
  });

  test("readmeDigest is the sha256 of the whole source, independent of block content", () => {
    const report = buildReport("README.md", source, blocks, new Map(), new Map());
    expect(report.readmeDigest).toBe(sha256(source));
  });

  test("a typescript or renown block with no recorded check result defaults to fail, never a silent pass", () => {
    const report = buildReport("README.md", source, blocks, new Map(), new Map());
    const tsReport = report.blocks.find((b) => b.kind === "typescript")!;
    const rnReport = report.blocks.find((b) => b.kind === "renown")!;
    expect(tsReport.status).toBe("fail");
    expect(rnReport.status).toBe("fail");
  });
});

// ─── renderReportJson determinism ───────────────────────────────────────────

describe("renderReportJson", () => {
  test("is byte-identical across repeated calls on the same report", () => {
    const source = ["```renown", "{<x ^y>}", "```"].join("\n");
    const blocks = parseReadmeBlocks(source);
    const report = buildReport("README.md", source, blocks, new Map(), new Map([[blocks[0]!.ordinal, { status: "pass", diagnostics: [] }]]));
    expect(renderReportJson(report)).toBe(renderReportJson(report));
  });

  test("ends with exactly one trailing newline", () => {
    const source = ["```renown", "{<x ^y>}", "```"].join("\n");
    const blocks = parseReadmeBlocks(source);
    const report = buildReport("README.md", source, blocks, new Map(), new Map());
    const text = renderReportJson(report);
    expect(text.endsWith("\n")).toBe(true);
    expect(text.endsWith("\n\n")).toBe(false);
  });
});

// ─── The real ratchet gate (integration; the actual acceptance criterion) ──

interface AllowlistEntry {
  readonly digest: string;
  readonly ordinal: number;
  readonly line: number;
  readonly kind: string;
  readonly reason: string;
}

describe("the README.md ratchet (real run, real tsc, real renown check)", () => {
  test(
    "every currently-failing block is allowlisted, and every allowlisted block is still currently failing",
    () => {
      const report = analyzeReadme(REPO_ROOT);
      const allowlistPath = join(REPO_ROOT, "scripts", "readme-executes.allowlist.json");
      const allowlist = JSON.parse(readFileSync(allowlistPath, "utf8")) as { entries: readonly AllowlistEntry[] };
      const allowedDigests = new Map(allowlist.entries.map((e) => [e.digest, e] as const));

      const failing = report.blocks.filter((b) => b.status === "fail");
      const failingDigests = new Set(failing.map((b) => b.digest));

      const unlisted = failing.filter((b) => !allowedDigests.has(b.digest));
      if (unlisted.length > 0) {
        const detail = unlisted.map((b) => `#${b.ordinal} (line ${b.line}, ${b.kind}): ${b.diagnostics?.[0] ?? "fails"}`).join("\n");
        throw new Error(`${unlisted.length} block(s) fail but are not in scripts/readme-executes.allowlist.json:\n${detail}`);
      }

      const nowPassing = [...allowedDigests.values()].filter((entry) => !failingDigests.has(entry.digest));
      if (nowPassing.length > 0) {
        const detail = nowPassing.map((e) => `#${e.ordinal} (line ${e.line}, ${e.kind}): ${e.reason}`).join("\n");
        throw new Error(
          `${nowPassing.length} allowlisted block(s) now PASS — the ratchet only tightens: remove their entries from scripts/readme-executes.allowlist.json.\n${detail}`,
        );
      }

      expect(unlisted).toHaveLength(0);
      expect(nowPassing).toHaveLength(0);
    },
    60_000,
  );

  test(
    "the checked-in report.json matches a fresh run byte for byte (it was regenerated for this delivery)",
    () => {
      const fresh = renderReportJson(analyzeReadme(REPO_ROOT));
      const checkedIn = readFileSync(join(REPO_ROOT, "scripts", "readme-executes.report.json"), "utf8");
      expect(fresh).toBe(checkedIn);
    },
    60_000,
  );
});
