/**
 * Red-phase safety regression suite for packages/renown-profiles-code/src/ts-js.ts
 * — the C2 merge-gate findings (F1 blocker, F2 coverage gap).
 *
 * F1 (BLOCKER — r1-interfaces.md §3.1.2): in scanCode, `//` and `/*` open
 * comments before any context guard. When a genuine regex start is misread as
 * division (the sanctioned prev-significant-token rule: `)` ⇒ value ⇒
 * division), only the single `/` is consumed and the lexer stays in code
 * state INSIDE what is really a character class — so an in-class `//` or `/*`
 * flips it into comment mode and real program text is emitted as prose. That
 * is the forbidden direction: "uncertainty may hide prose as opaque or fail
 * loudly (RN102), but may never expose possible program text as prose"
 * (r1 §3.1.2, H11). Both F1 vectors are executed reproductions of the review's
 * proofs and are RED against the C2 implementation.
 *
 * The F1 assertions pin the CONSERVATIVE property only: no byte of the
 * protected span (the regex literal's interior plus the trailing genuine
 * code) may land in any prose region. A fix may classify those bytes opaque
 * OR reject the whole scan with RN102 — both safe resolutions pass; prose is
 * the only forbidden outcome, so these tests survive either resolution.
 *
 * Overshoot guards pin correct behavior a fix must not break: the same
 * in-class slash-pair bodies where regex context IS detected stay regexes
 * with their trailing comments prose, and true division followed by a genuine
 * line comment keeps exactly that comment prose.
 *
 * F2 (should-fix): the ts-js executor ASCII-normalized the real-world fixture
 * inputs mid-wave, leaving zero non-ASCII bytes in the whole profiles corpus
 * — the byte-offset conversion machinery (toByte) is golden-untested.
 * `ts/non-ascii.ts` [ADR-0007] puts é/—/§/🦉 in a line comment, a string, a
 * template literal and block comments; the test pins exact byte region
 * boundaries computed by hand (arithmetic in the comment) and cross-checks
 * every pinned offset by slicing the raw bytes with Buffer.subarray.
 *
 * 6 tests. At authoring (red phase): the two F1 vectors fail; the three
 * overshoot guards and the F2 golden pass.
 */
import { describe, test, expect } from "bun:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { tsJsProfile } from "../src/ts-js.ts";

const TS_DIR = new URL("../../../conformance/fixtures/renown-profiles/ts/", import.meta.url);

interface ProseView {
  readonly rejected: boolean;
  readonly prose: readonly (readonly [number, number])[];
}

/** Scan → prose byte ranges, or the sanctioned RN102 refusal (r1 §3.1.5). */
function proseView(source: string, documentId: string): ProseView {
  const outcome = tsJsProfile.scan(source, documentId as never);
  if (!outcome.ok) {
    for (const diagnostic of outcome.diagnostics) expect(diagnostic.code).toBe("RN102");
    return { rejected: true, prose: [] };
  }
  return {
    rejected: false,
    prose: outcome.regions
      .filter((region) => region.kind === "prose")
      .map((region) => [region.startByte, region.endByte] as const),
  };
}

/**
 * The F1 safety property: not one byte of [lo, hi) may be prose. An RN102
 * rejection passes (fail-loudly is sanctioned); opaque passes; prose overlap
 * is the one forbidden outcome. The probes are pure ASCII, so char indexes
 * are byte offsets.
 */
function expectNoProseWithin(source: string, documentId: string, lo: number, hi: number): void {
  const view = proseView(source, documentId);
  if (view.rejected) return;
  const overlaps = view.prose.filter(([start, end]) => Math.max(start, lo) < Math.min(end, hi));
  expect(overlaps).toEqual([]);
}

describe("F1 — misread-division comment flips (r1 §3.1.2: never program text as prose)", () => {
  test("in-class `//` after a `)`-division misread must not expose the regex tail as prose", () => {
    // `)` ⇒ value ⇒ the `/` at 11 is consumed as division (sanctioned); the
    // `//` at 13 — really inside the character class — opens a line comment
    // and C2 emits prose [13, 26) = "//]/.test(x);": program text as prose.
    const source = "if (ready) /[//]/.test(x);\n";
    const lo = source.indexOf("/[");
    expect(lo).toBe(11);
    // Protected: the regex literal and everything after it — no byte right of
    // 11 is a comment under any correct reading of this line.
    expectNoProseWithin(source, "f1a.ts", lo, source.length);
  });

  test("in-class `/*` after a `)`-division misread must not swallow later genuine code as prose", () => {
    // Same misread, but the in-class `/*` at 13 opens a BLOCK comment whose
    // close search runs to the next `*/` anywhere later — here the genuine
    // trailing comment's — so C2 emits prose [13, 53): forty bytes of real
    // program text ("/*]/.test(x);\nmore();\ncode();\n/* tail */") as prose.
    const source = "if (ready) /[/*]/.test(x);\nmore();\ncode();\n/* tail */\n";
    const lo = source.indexOf("/[");
    const hi = source.indexOf("/* tail");
    expect(lo).toBe(11);
    expect(hi).toBe(43);
    // Protected: regex start through the byte before the genuine trailing
    // block comment, which is legitimately prose and stays unprotected.
    expectNoProseWithin(source, "f1b.ts", lo, hi);
  });
});

describe("overshoot guards — correct classifications a fix must preserve", () => {
  test("`/[/*]/` where regex context IS detected (after `=`) stays a regex; the trailing comment stays prose", () => {
    const source = "const hit = /[/*]/.test(x); // note\n";
    const view = proseView(source, "guard-eq.ts");
    expect(view.rejected).toBe(false);
    // Exactly one prose region: the genuine line comment, to end of line.
    expect(view.prose).toEqual([[source.indexOf("// note"), source.length - 1]]);
  });

  test("true division followed by a genuine line comment keeps exactly that comment prose", () => {
    const source = "a = b / 2 // note\nnext();\n";
    const view = proseView(source, "guard-div.ts");
    expect(view.rejected).toBe(false);
    expect(view.prose).toEqual([[source.indexOf("// note"), source.indexOf("\n")]]);
  });

  test("`return /[//]/` — regex-context keyword: the in-class `//` stays inside the regex, comment prose", () => {
    // The nearest correct-context neighbor of the first F1 vector: `return`
    // is a regex-context keyword, the class-body `//` never opens a comment.
    const source = "return /[//]/.test(x); // ok\n";
    const view = proseView(source, "guard-kw.ts");
    expect(view.rejected).toBe(false);
    expect(view.prose).toEqual([[source.indexOf("// ok"), source.length - 1]]);
  });
});

describe("F2 — non-ASCII byte-offset goldens (ts/non-ascii.ts [ADR-0007])", () => {
  test("multibyte é/—/§/🦉 in comments, strings and templates: exact byte region boundaries", () => {
    const source = readFileSync(fileURLToPath(new URL("non-ascii.ts", TS_DIR)), "utf8");
    const bytes = Buffer.from(source, "utf8");
    // Byte arithmetic (UTF-8 widths: é=2, —=3, §=2, à=2, 🦉=4):
    //   L1 `// café — §1 ok` = 6+2+1+3+1+2+4 = 19          → prose [0,19), NL → 20
    //   L2 `const s = "héllo";` = 11+1+2+6 = 20             → opaque, spans [20,40)
    //   L3 `const t = ` 10 → 50 | backtick 1 → 51 | `émoji ` 7 → 58 | 🦉 4 → 62
    //      | ` ` 1 → 63 | `${` 2 → 65 | `x ` 2 → 67 | `/* né */` 9 → prose [67,76)
    //      | `}` 1 → 77 | ` end` 4 → 81 | backtick 1 → 82 | `;` 1 → 83 | NL → 84
    //   L4 `/* fin — voilà */` = 2+1+3+1+3+1+6+1+2 = 20     → prose [84,104), NL → 105 = EOF
    expect(bytes.byteLength).toBe(105);

    const outcome = tsJsProfile.scan(source, "non-ascii.ts" as never);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.regions.map((region) => [region.kind, region.startByte, region.endByte])).toEqual([
      ["prose", 0, 19],
      ["opaque", 19, 67],
      ["prose", 67, 76],
      ["opaque", 76, 84],
      ["prose", 84, 104],
      ["opaque", 104, 105],
    ]);

    // The pinned offsets slice back to the pinned bytes (Buffer cross-check).
    expect(bytes.subarray(0, 19).toString("utf8")).toBe("// café — §1 ok");
    expect(bytes.subarray(67, 76).toString("utf8")).toBe("/* né */");
    expect(bytes.subarray(84, 104).toString("utf8")).toBe("/* fin — voilà */");
    expect(bytes.subarray(58, 62).toString("utf8")).toBe("🦉");

    // §3.1.3 per-line invariant across a multibyte block comment — the
    // interpolation-embedded né block: byte fields, then exact reassembly.
    const neBlock = outcome.blocks[1]!;
    expect(neBlock.lines.length).toBe(1);
    const line = neBlock.lines[0]!;
    expect([line.hostStartByte, line.hostEndByte]).toEqual([67, 76]);
    expect(line.prefixBytes + line.contentText + line.suffixBytes).toBe("/* né */");
  });
});
