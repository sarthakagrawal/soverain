/**
 * Red-phase suite for packages/renown-core/src/tokens.ts
 * Contract: specs/contracts/m1-interfaces.md §1.2 (host profiles, partition,
 * dispatch), §1.9.7 (published divergence set is NOT exempt);
 * specs/normative/renown-spec-1.0.md §2 (H1–H5, H10), §2.3; CONFLICTS #4.
 *
 * Subtask groups (cumulative pass thresholds):
 *   1 profile-dispatch       → 7
 *   2 total-partition        → 14
 *   3 exempt-scan            → 21
 *   4 published-divergence   → 28
 *   5 region-structure       → 35
 */
import { describe, test, expect } from "bun:test";
import { readFileSync } from "node:fs";
import * as M from "../src/tokens.ts";
import { RAG_AS_RULE_RN } from "../../../conformance/fixtures.ts";

const DOC = "doc.md" as never;

function partition(source: string, profile: { partition: (s: string, d: never) => unknown } = M.markdownProfile) {
  const outcome = profile.partition(source, DOC) as
    | { ok: true; regions: readonly { kind: string; startByte: number; endByte: number }[] }
    | { ok: false; diagnostics: readonly unknown[] };
  if (!outcome.ok) throw new Error("partition failed unexpectedly");
  return outcome.regions;
}

/** H1: ordered, exhaustive, non-overlapping byte coverage of [0, byteLength). */
function assertTotal(source: string, regions: readonly { startByte: number; endByte: number }[]) {
  const len = Buffer.byteLength(source, "utf8");
  let cursor = 0;
  for (const r of regions) {
    expect(r.startByte).toBe(cursor);
    expect(r.endByte).toBeGreaterThanOrEqual(r.startByte);
    cursor = r.endByte;
  }
  expect(cursor).toBe(len);
}

/** Region kind covering the byte at `offset`. */
function kindAt(regions: readonly { kind: string; startByte: number; endByte: number }[], offset: number): string {
  const hit = regions.find((r) => r.startByte <= offset && offset < r.endByte);
  if (!hit) throw new Error(`no region covers byte ${offset}`);
  return hit.kind;
}

describe("profile dispatch (H10, §1.2)", () => {
  test(".md resolves to the markdown profile", () => {
    expect(M.profileForPath("notes/readme.md")?.name).toBe("markdown");
  });

  test(".markdown and .rn resolve to the markdown profile", () => {
    expect(M.profileForPath("a.markdown")?.name).toBe("markdown");
    expect(M.profileForPath("spec.rn")?.name).toBe("markdown");
  });

  test(".txt resolves to the text profile", () => {
    expect(M.profileForPath("plain.txt")?.name).toBe("text");
  });

  test("compound source forms are null in M1 (H11 gate)", () => {
    expect(M.profileForPath("mod.ts.rn")).toBeNull();
    expect(M.profileForPath("mod.py.rn")).toBeNull();
  });

  test("unknown extensions and extensionless paths are null", () => {
    expect(M.profileForPath("mod.ts")).toBeNull();
    expect(M.profileForPath("data.json")).toBeNull();
    expect(M.profileForPath("README")).toBeNull();
  });

  test("exported profiles carry their contractual names", () => {
    expect(M.markdownProfile.name).toBe("markdown");
    expect(M.textProfile.name).toBe("text");
  });

  test("dispatch looks at the final extension of nested paths", () => {
    expect(M.profileForPath("a/b/c.note.md")?.name).toBe("markdown");
    expect(M.profileForPath("a/b/c.note.txt")?.name).toBe("text");
  });
});

describe("total deterministic partition (H1)", () => {
  test("a plain paragraph partitions ok with prose/exempt kinds only", () => {
    const src = "Just a paragraph of prose.\n";
    const regions = partition(src);
    for (const r of regions) expect(["prose", "exempt"]).toContain(r.kind);
    assertTotal(src, regions);
  });

  test("coverage starts at 0 and ends at byte length", () => {
    const src = "alpha\n\nbeta\n";
    assertTotal(src, partition(src));
  });

  test("clean prose bytes are all prose-kind", () => {
    const src = "no annotations here at all\n";
    const regions = partition(src);
    for (let i = 0; i < Buffer.byteLength(src); i++) expect(kindAt(regions, i)).toBe("prose");
  });

  test("empty input partitions ok with zero-length coverage", () => {
    const outcome = M.markdownProfile.partition("", DOC) as { ok: boolean; regions?: readonly { startByte: number; endByte: number }[] };
    expect(outcome.ok).toBe(true);
    let covered = 0;
    for (const r of outcome.regions ?? []) covered += r.endByte - r.startByte;
    expect(covered).toBe(0);
  });

  test("multi-byte UTF-8 is measured in bytes", () => {
    const src = "café 🎯 prose\n";
    assertTotal(src, partition(src));
  });

  test("multi-paragraph documents stay total", () => {
    const src = "one\n\ntwo\n\nthree\n";
    assertTotal(src, partition(src));
  });

  test("the text profile is total over the same content", () => {
    const src = "text profile content `x` here\n";
    assertTotal(src, partition(src, M.textProfile));
  });
});

describe("H5 exemption scan inside prose", () => {
  test("inline code span content is exempt", () => {
    const src = "a `{<` b\n";
    const regions = partition(src);
    const idx = src.indexOf("{<");
    expect(kindAt(regions, idx)).toBe("exempt");
    expect(kindAt(regions, idx + 1)).toBe("exempt");
  });

  test("prose around an inline span stays prose", () => {
    const src = "a `{<` b\n";
    const regions = partition(src);
    expect(kindAt(regions, 0)).toBe("prose");
    expect(kindAt(regions, src.indexOf(" b"))).toBe("prose");
  });

  test("fenced code block content is exempt", () => {
    const src = "p\n\n```\n{<code\n```\nq\n";
    const regions = partition(src);
    expect(kindAt(regions, src.indexOf("{<code"))).toBe("exempt");
    expect(kindAt(regions, src.indexOf("q\n"))).toBe("prose");
  });

  test("the text profile runs the same exemption scan (H5 in every profile)", () => {
    const src = "quote `{<` inline\n";
    const regions = partition(src, M.textProfile);
    expect(kindAt(regions, src.indexOf("{<"))).toBe("exempt");
  });

  test("escape spellings inside code spans are inert exempt bytes", () => {
    const src = "see `\\^wink` quoted\n";
    const regions = partition(src);
    expect(kindAt(regions, src.indexOf("\\^"))).toBe("exempt");
  });

  test("tilde fences are exempt like backtick fences", () => {
    const src = "p\n\n~~~\n{<tilde\n~~~\nq\n";
    const regions = partition(src);
    expect(kindAt(regions, src.indexOf("{<tilde"))).toBe("exempt");
  });

  test("an unmatched single backtick creates no exemption", () => {
    const src = "a `bc d\n";
    const regions = partition(src);
    for (let i = 0; i < Buffer.byteLength(src); i++) expect(kindAt(regions, i)).toBe("prose");
  });
});

describe("published divergence set stays prose (§1.9.7, CONFLICTS #4)", () => {
  test("indented code after a blank line is NOT exempt", () => {
    const src = "para\n\n    indented code\n";
    const regions = partition(src);
    expect(kindAt(regions, src.indexOf("indented"))).toBe("prose");
  });

  test("a digraph inside indented code is live prose bytes", () => {
    const src = "para\n\n    code {< here\n";
    const regions = partition(src);
    expect(kindAt(regions, src.indexOf("{<"))).toBe("prose");
  });

  test("tab-indented code after a blank line is also prose", () => {
    const src = "para\n\n\tcode line\n";
    const regions = partition(src);
    expect(kindAt(regions, src.indexOf("code line"))).toBe("prose");
  });

  test("blockquote-prefixed fence lines are not exempt", () => {
    const src = "a\n> ``` fenced\nb\n";
    const regions = partition(src);
    expect(kindAt(regions, src.indexOf("fenced"))).toBe("prose");
  });

  test("list-prefixed fence lines are not exempt", () => {
    const src = "a\n- ``` fenced\nb\n";
    const regions = partition(src);
    expect(kindAt(regions, src.indexOf("fenced"))).toBe("prose");
  });

  test("ordered-list-prefixed fence lines are not exempt", () => {
    const src = "a\n1. ``` fenced\nb\n";
    const regions = partition(src);
    expect(kindAt(regions, src.indexOf("fenced"))).toBe("prose");
  });

  test("a plain fence closes its exemption; following prose is prose", () => {
    const src = "p\n\n```\ninside\n```\nafter\n";
    const regions = partition(src);
    expect(kindAt(regions, src.indexOf("inside"))).toBe("exempt");
    expect(kindAt(regions, src.indexOf("after"))).toBe("prose");
  });
});

describe("region structure and determinism", () => {
  test("regions are ordered with non-negative extents", () => {
    const src = "a `b` c `d` e\n";
    const regions = partition(src);
    let prevEnd = 0;
    for (const r of regions) {
      expect(r.startByte).toBeGreaterThanOrEqual(prevEnd);
      expect(r.endByte).toBeGreaterThanOrEqual(r.startByte);
      prevEnd = r.endByte;
    }
  });

  test("markdown profile emits no opaque regions", () => {
    const src = "p\n\n```\ncode\n```\ninline `x`\n";
    for (const r of partition(src)) expect(r.kind).not.toBe("opaque");
  });

  test("text profile emits no opaque regions", () => {
    const src = "plain `x` text\n";
    for (const r of partition(src, M.textProfile)) expect(r.kind).not.toBe("opaque");
  });

  test("ok outcomes expose a regions array", () => {
    const outcome = M.markdownProfile.partition("hello\n", DOC) as { ok: boolean; regions: unknown };
    expect(outcome.ok).toBe(true);
    expect(Array.isArray(outcome.regions)).toBe(true);
  });

  test("partition is deterministic", () => {
    const src = "a `b` c\n\n```\nd\n```\n";
    expect(partition(src)).toEqual(partition(src) as never);
  });

  test("fixture #1 source partitions totally under the markdown profile", () => {
    const src = readFileSync(RAG_AS_RULE_RN, "utf8");
    assertTotal(src, partition(src));
  });

  test("documentId does not change the partition", () => {
    const src = "same `content` twice\n";
    const a = M.markdownProfile.partition(src, "one.md" as never);
    const b = M.markdownProfile.partition(src, "two.md" as never);
    expect(a).toEqual(b as never);
  });
});
