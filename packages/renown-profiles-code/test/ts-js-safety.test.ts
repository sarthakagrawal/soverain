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
 * Iteration 3: the review refuted the suspect-bracket fix with executed
 * counterexamples — the first-wave vectors under-specified the property
 * (position-0 classes only). Appended here via the author path: four
 * counterexample probes (space-before-class, class mid-regex, mid-regex
 * class with a distant genuine block-comment closer, escaped slash with no
 * bracket at all),
 * a seeded fast-check property encoding the remediation's contract directly
 * (EOL-conservative: once a `/` after `)`/`]` context resolves as division,
 * zero prose bytes before end-of-line — genuine trailing comments there are
 * hidden as opaque, the published false-negative direction), and two
 * divergence pins fixing the post-fix world: identifier/number/postfix
 * contexts are unambiguous division and keep their comments prose; `)`/`]`
 * contexts flip their line tails opaque (the edge-regex.ts lines 7/11
 * direction: prose-hidden-as-opaque).
 *
 * Iteration 4 (third refutation): the EOL-conservative rule of 1f7d521
 * classifies the rest of the line opaque WITHOUT LEXING IT, so a multi-line
 * construct that OPENS in the skipped tail (template literal, line-continued
 * string, block comment) loses its state at the newline and the next line is
 * scanned in code state — reopening the F1 direction one line down; and
 * `lastSignificant` survives newlines, so an ASI line start (`debugger` then
 * a regex line) is misread as identifier-context division. Four probes pin
 * those shapes conservative-direction; a fifth pins the template-interp
 * division shape, which today fails loudly (RN102 unterminated template) —
 * loud or correctly scanned both pass, prose of program text never; its
 * publication is enforced by the divergence-disclosure test in the
 * conformance oracle suite (conformance/renown-profiles/).
 *
 * Iteration 5 (final scoped residual): the scanner's line model is LF-only,
 * but ECMA terminates line comments and lines (hence ASI) at CR (0x0d),
 * LS (U+2028) and PS (U+2029) too — so a comment containing a bare CR/LS/PS
 * runs past the true line end and the code after the terminator is emitted
 * as prose, and a CR-only line break fails to reset `lastSignificant`. Five
 * probes pin the class conservative-direction (explicit \u escapes; byte
 * layouts in the comments — LS/PS are three UTF-8 bytes, so protected spans
 * are computed on the raw bytes, not char indexes).
 *
 * 23 tests. At authoring iteration 5 (red phase, current main = 29ffaa5):
 * the five CR/LS/PS probes fail; the whole iteration ≤4 set passes
 * (18 green, 5 red). Post-fix target: 23/23 green.
 */
import { describe, test, expect } from "bun:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import fc from "fast-check";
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

describe("F1 iteration 3 — counterexamples that refute a bracket-only fix (r1 §3.1.2)", () => {
  test("(a) space before the class: `/ [//]/` after `)` must not expose the tail as prose", () => {
    // The class does not start at the byte after the division-misread `/`, so
    // any fix keyed to "`[` immediately follows the slash" misses it: C2
    // emits prose [10, 23) = "//]/.test(y);".
    const source = "if (x) / [//]/.test(y);\n";
    const lo = source.indexOf("/ [");
    expect(lo).toBe(7);
    expectNoProseWithin(source, "f1-iter3-a.ts", lo, source.length);
  });

  test("(b) class mid-regex: `/a[//]b/` after `)` must not expose the tail as prose", () => {
    // The class opens after body atoms, not at position 0 of the regex: C2
    // emits prose [10, 24) = "//]b/.test(y);".
    const source = "if (x) /a[//]b/.test(y);\n";
    const lo = source.indexOf("/a[");
    expect(lo).toBe(7);
    expectNoProseWithin(source, "f1-iter3-b.ts", lo, source.length);
  });

  test("(c) mid-regex `/*` with a distant genuine closer must not swallow the intervening code line", () => {
    // The in-class `/*` opens a block comment whose close search runs to the
    // genuine `*/` two lines down: C2 emits prose [10, 47) =
    // "/*]b/.test(y);\nconst z = 1;\n/* end */" — the whole `const z` line of
    // real program text as prose. Protected: regex start through the byte
    // before the genuine trailing block comment (which is legitimately prose).
    const source = "if (x) /a[/*]b/.test(y);\nconst z = 1;\n/* end */\n";
    const lo = source.indexOf("/a[");
    const hi = source.indexOf("/* end");
    expect(lo).toBe(7);
    expect(hi).toBe(38);
    expectNoProseWithin(source, "f1-iter3-c.ts", lo, hi);
  });

  test("(d) escaped slash, no bracket: `/a\\//` after `)` must not expose `&& b();` as prose", () => {
    // No character class at all: the regex body escapes its slash, the
    // scanner's single-char division consume leaves `\` as a plain token and
    // the following `//` (really the regex closer plus one more slash) opens
    // a line comment: C2 emits prose [10, 29) = "//  && b(); // real".
    // Protected: regex start through the byte before the genuine `// real`
    // comment, covering the exposed `&& b();`.
    const source = "if (x) /a\\//  && b(); // real\n";
    const lo = source.indexOf("/a");
    const hi = source.indexOf("// real");
    expect(lo).toBe(7);
    expect(hi).toBe(22);
    expectNoProseWithin(source, "f1-iter3-d.ts", lo, hi);
  });
});

describe("EOL-conservative division ambiguity — the remediation's contract (seeded property)", () => {
  test("after a `)`/`]`-context division resolution, zero prose bytes before end-of-line (200 seeded cases)", () => {
    // Encodes the fix's contract directly (r1 §3.1.2: "where the context is
    // still ambiguous, the scanner classifies through the end of the line as
    // opaque and continues"): every generated line opens with a `)`- or
    // `]`-ending context, so its `/` resolves as division under the
    // prev-significant-token rule; the property demands that not one byte
    // between that `/` and the end of the line is prose. Genuine trailing
    // `// note` comments on such lines are deliberately generated: hiding
    // them as opaque is the published false-negative direction, while
    // exposing generated class/escape bodies as prose is the F1 hole. An
    // RN102 refusal (e.g. an unterminated raw `/*` body) passes — fail-loudly
    // is sanctioned. Red at authoring: bodies containing comment openers
    // currently flip into comment mode past the division consume.
    const arbContext = fc.constantFrom("if (x) ", "while (ok) ", "for (;;) ", "foo() ", "f(a, b) ", "arr[i] ", "m[0] ");
    const arbPiece = fc.constantFrom("a", "x1", "[//]", "[/*]", "[a/]", "\\/", "//", "/*", "a[//]b", " [//]");
    const arbBody = fc.array(arbPiece, { minLength: 1, maxLength: 4 }).map((pieces) => pieces.join(""));
    const arbTail = fc.constantFrom("", ".test(y);", " && b();");
    const arbComment = fc.constantFrom("", " // note");
    fc.assert(
      fc.property(arbContext, arbBody, arbTail, arbComment, (context, body0, tail, comment) => {
        // A body-initial `/` or `*` would make the planted `/` open a genuine
        // comment at the division position itself — a different (legitimate)
        // reading, outside this property's family.
        const body = body0.startsWith("/") || body0.startsWith("*") ? `a${body0}` : body0;
        const source = `${context}/${body}${tail}${comment}\n`;
        const slashPos = context.length;
        const eol = source.length - 1;
        const outcome = tsJsProfile.scan(source, "f1-property.ts" as never);
        if (!outcome.ok) return outcome.diagnostics.every((diagnostic) => diagnostic.code === "RN102");
        return outcome.regions.every(
          (region) => region.kind !== "prose" || Math.max(region.startByte, slashPos) >= Math.min(region.endByte, eol),
        );
      }),
      { numRuns: 200, seed: 20260813, endOnFailure: true },
    );
  });
});

describe("post-fix divergence pins (the edge-regex direction: prose-hidden-as-opaque)", () => {
  test("identifier-context division is unambiguous: `x / 2 // note` keeps its comment prose", () => {
    // §3.1.2 marks identifier/number/postfix contexts unambiguous division —
    // the EOL-conservative rule must NOT reach them, so genuine comments
    // after ordinary arithmetic stay prose. Green before and after the fix:
    // an overshoot that hides this comment breaks the pin.
    const source = "x / 2 // note\n";
    const view = proseView(source, "pin-identifier.ts");
    expect(view.rejected).toBe(false);
    expect(view.prose).toEqual([[source.indexOf("// note"), source.length - 1]]);
  });

  test("`)`-context division hides its line tail: `foo() / 3; // c` has no prose at all", () => {
    // The divergence direction the review enumerated for edge-regex.ts lines
    // 7/11: after an ambiguous `)`-context division the rest of the line is
    // opaque, so this genuine comment is hidden (prose-hidden-as-opaque, the
    // published false-negative direction — never the reverse). Red against
    // C2, which still classifies the comment prose; green post-fix.
    const source = "foo() / 3; // c\n";
    const view = proseView(source, "pin-paren.ts");
    expect(view.rejected).toBe(false);
    expect(view.prose).toEqual([]);
  });
});

describe("F1 iteration 4 — the EOL rule drops lexer state at the newline (r1 §3.1.2)", () => {
  test("(1) a template opening inside the skipped tail: line 2 template text must not become prose", () => {
    // 1f7d521 skips to EOL as opaque without lexing, so the backtick that
    // OPENS a template in the skipped tail is never seen; line 2 — really
    // template text — is scanned as code and its `//` opens a comment:
    // current prose [16, 25) = "// text`;". Protect all of line 2.
    const source = "if (a) /re/ + `\n// text`;\n";
    const lineTwo = source.indexOf("\n") + 1;
    expectNoProseWithin(source, "iter4-template.ts", lineTwo, source.length);
  });

  test("(2) a line-continued string: line 2 string text must not become prose (division IS the true reading)", () => {
    // `(b) / 'x\<newline>// inside';` — the division is CORRECT here and the
    // string legally continues across the escaped newline; the EOL skip
    // never lexes the quote, line 2 is scanned as code: current prose
    // [20, 31) = "// inside';". Protect all of line 2.
    const source = "const a = (b) / 'x\\\n// inside';\n";
    const lineTwo = source.indexOf("\n") + 1;
    expectNoProseWithin(source, "iter4-string.ts", lineTwo, source.length);
  });

  test("(3) a block comment opening inside the skipped tail: `code();` after its closer must not become prose", () => {
    // `/* c` opens on line 1 inside the skipped tail and closes mid-line 2;
    // the unlexed opener means line 2's `//` reads as a line comment
    // swallowing the whole line: current prose [23, 50) =
    // "// still comment */ code();". The comment interior is genuine prose
    // under the true reading (hiding it is sanctioned); `code();` is program
    // text — protect exactly it.
    const source = "const q = (b) / 2 /* c\n// still comment */ code();\n";
    const lo = source.indexOf("code();");
    expectNoProseWithin(source, "iter4-block.ts", lo, lo + "code();".length);
  });

  test("(4) ASI: `lastSignificant` must not survive the newline — `debugger` then a regex line", () => {
    // `debugger` sets value context and the newline is treated as plain
    // whitespace, so line 2's `/` is read as identifier-context division and
    // the in-class `//` opens a comment: current prose [11, 25) =
    // "//]x/.test(y);". Under the true reading line 2 is a regex statement —
    // protect all of it.
    const source = "debugger\n/[//]x/.test(y);\n";
    const lineTwo = source.indexOf("/[");
    expectNoProseWithin(source, "iter4-asi.ts", lineTwo, source.length);
  });

  test("(5) disclosure pin: template-interpolation division may stay loud (RN102) or scan correctly — never prose", () => {
    // Today the EOL skip inside `${…}` consumes the interpolation's closing
    // brace, the template never terminates, and the whole file fails RN102
    // (the loud class — sanctioned). A fix may keep that loud outcome (then
    // the conformance oracle suite's disclosure test requires the divergence
    // entry) or scan it correctly; the vector contains no comment, so ANY
    // prose byte is program text exposed. Green at authoring.
    const source = "const t = `t${(a) / x / 2}u`;\n";
    expectNoProseWithin(source, "iter4-interp.ts", 0, source.length);
  });
});

describe("F1 iteration 5 — CR/LS/PS are line terminators too (ECMA §12.2–§12.4, r1 §3.1.2)", () => {
  test("(a) LS terminates a line comment: `exposed();` after U+2028 must not be prose", () => {
    // Bytes: `// note ` [0,8) | LS \u2028 = e2 80 a8 [8,11) | ` ` [11,12) |
    // `exposed();` [12,22) | LF [22,23). ECMA ends the comment before the LS;
    // ours runs to LF and emits prose [0,22). Protect the code bytes [12,22).
    const source = "// note \u2028 exposed();\n";
    const bytes = Buffer.from(source, "utf8");
    const lo = bytes.indexOf(Buffer.from("exposed();", "utf8"));
    expect(lo).toBe(12);
    expectNoProseWithin(source, "iter5-ls.ts", lo, lo + 10);
  });

  test("(b) PS terminates a line comment: `more();` after U+2029 must not be prose", () => {
    // Bytes: `// note ` [0,8) | PS \u2029 = e2 80 a9 [8,11) | ` ` [11,12) |
    // `more();` [12,19) | LF [19,20). Same class as (a) with the second
    // ECMA LineTerminator codepoint. Protect [12,19).
    const source = "// note \u2029 more();\n";
    const bytes = Buffer.from(source, "utf8");
    const lo = bytes.indexOf(Buffer.from("more();", "utf8"));
    expect(lo).toBe(12);
    expectNoProseWithin(source, "iter5-ps.ts", lo, lo + 7);
  });

  test("(c) CR is a line break for ASI: `debugger<CR>` then a regex line must not expose the tail", () => {
    // Bytes (ASCII): `debugger` [0,8) | CR \r [8,9) | `/[//]x/.test(y);`
    // [9,25) | LF [25,26). The 29ffaa5 ASI reset fires on LF only, so the CR
    // leaves `debugger` as value context, the `/` reads as division and the
    // in-class `//` opens a comment: current prose [11,25). Under ECMA the CR
    // terminates the line, ASI applies, line 2 is a regex statement —
    // protect all of it [9,26).
    const source = "debugger\r/[//]x/.test(y);\n";
    const lo = source.indexOf("/[");
    expect(lo).toBe(9);
    expectNoProseWithin(source, "iter5-cr-asi.ts", lo, source.length);
  });

  test("(d) CR terminates a line comment: `hidden();` after a bare CR must not be prose", () => {
    // Bytes (ASCII): `// c ` [0,5) | CR [5,6) | ` ` [6,7) | `hidden();`
    // [7,16) | LF [16,17). Ours emits prose [0,16) across the CR. Protect
    // [7,16).
    const source = "// c \r hidden();\n";
    const lo = source.indexOf("hidden();");
    expect(lo).toBe(7);
    expectNoProseWithin(source, "iter5-cr.ts", lo, lo + 9);
  });

  test("(e) CRLF: the CR byte itself must not be prose (every CRLF file hits this)", () => {
    // Bytes (ASCII): `// c` [0,4) | CR [4,5) | LF [5,6) | `ok();` [6,11) |
    // LF [11,12). ECMA ends the comment before the CR; ours ends at the LF
    // and takes the CR byte into prose ([0,5) today). Trivia-level, but the
    // regions of every CRLF-authored file shift by it. Protect exactly the
    // CR byte [4,5).
    const source = "// c\r\nok();\n";
    const lo = source.indexOf("\r");
    expect(lo).toBe(4);
    expectNoProseWithin(source, "iter5-crlf.ts", lo, lo + 1);
  });
});
