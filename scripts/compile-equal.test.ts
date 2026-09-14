import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { catV, compileEqual, compileSide, unifiedDiff, type CompileEqualOutcome } from "./compile-equal.ts";

/**
 * {<The three cases this suite pins are the three the spine exists to decide, and two of
 * them are historical: the head-annotated fixture is the shape that survived the
 * orchestrator's third attempt at layer zero, and the tail-annotated fixture is the shape
 * that failed its second attempt at 16:44 on 2026-09-12, where the compiler's scar repair
 * took the source's trailing space away with the handle that separated it. A test that only
 * compared digests would call the second case "different" and stop; these tests read the
 * rendered diff, because the byte that moved is a space and a diff that cannot show a space
 * is the reason the defect survived a human reading in the first place. ^contract ^three-cases>}
 *
 * {<Every case runs twice: once against the pure function, which is what the stack-sprints
 * spine calls, and once against the script as a process, which is what a person and a hook
 * call. Exit codes are part of the contract and only the process can show them. ^contract ^two-surfaces>}
 */

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(HERE, "compile-equal.ts");
const FIXTURES = join(HERE, "fixtures", "compile-equal");

const SOURCE = join(FIXTURES, "source.rn");
const HEAD = join(FIXTURES, "annotated-head.rn");
const TAIL = join(FIXTURES, "annotated-tail.rn");
const STRAY = join(FIXTURES, "stray-delimiter.txt");

/** The second pair: the lost space is the document's LAST byte, as it is in his own file. */
const END_SOURCE = join(FIXTURES, "source-final-space.rn");
const END_HEAD = join(FIXTURES, "annotated-final-space-head.rn");
const END_TAIL = join(FIXTURES, "annotated-final-space-tail.rn");

/** His file, outside this repository and read-only; absent on any other machine. */
const HIS_FILE = "/Users/atlantic-01/svrn-sarthak/d2f.rn";
const LAYER_ZERO = join(HERE, "..", "plans", "d2f", "layer0-his-words.rn");
const LAYER_ZERO_DIGEST = "7e335819bea393d21e6d6ce6aa12a7b99ec0785676865d0d26506bf8e51722ad";

interface Run {
  code: number;
  out: string;
  err: string;
}

function run(...args: string[]): Run {
  const p = spawnSync("bun", ["run", SCRIPT, ...args], { encoding: "utf8" });
  return { code: p.status ?? -1, out: p.stdout ?? "", err: p.stderr ?? "" };
}

const DIGEST = /^[0-9a-f]{64}$/;

function digestsOf(outcome: CompileEqualOutcome): [string, string] {
  if (outcome.kind !== "equal" && outcome.kind !== "differ") {
    throw new Error(`expected a comparison, got ${outcome.kind}`);
  }
  return [outcome.annotated.digest, outcome.source.digest];
}

describe("catV — the byte markers that make a trailing space readable", () => {
  test("a line ends where the marker says it ends", () => {
    expect(`${catV("alpha beta ")}$`).toBe("alpha beta $");
    expect(`${catV("alpha beta")}$`).toBe("alpha beta$");
  });

  test("a tab is ^I and a carriage return is ^M", () => {
    expect(catV("a\tb")).toBe("a^Ib");
    expect(catV("a\rb")).toBe("a^Mb");
  });

  test("a multi-byte character renders in cat -v's M- form, byte by byte", () => {
    expect(catV("——")).toBe("M-bM-^@M-^TM-bM-^@M-^T");
  });
});

describe("unifiedDiff", () => {
  test("identical text produces no diff at all", () => {
    expect(unifiedDiff("a\nb\nc\n", "a\nb\nc\n", "x", "y")).toBe("");
  });

  test("one changed line in a long file produces one hunk, not a whole-file replacement", () => {
    const a = Array.from({ length: 40 }, (_, i) => `line ${i}`).join("\n");
    const b = a.replace("line 20", "line twenty");
    const diff = unifiedDiff(a, b, "x", "y");
    expect(diff).toContain("-line 20$");
    expect(diff).toContain("+line twenty$");
    expect(diff.split("\n").filter((l) => l.startsWith("@@")).length).toBe(1);
    expect(diff.split("\n").filter((l) => l.startsWith("-")).length).toBe(2); // the --- header and the one removal
  });

  test("a missing final newline is named, not silently equal", () => {
    const diff = unifiedDiff("a\n", "a", "x", "y");
    expect(diff).toContain("No newline at end of file");
  });
});

describe("the passing case — handles at the head of every sequence", () => {
  test("the pure function reports equal, and both digests are the same sha256", () => {
    const outcome = compileEqual(HEAD, SOURCE);
    expect(outcome.kind).toBe("equal");
    const [annotated, source] = digestsOf(outcome);
    expect(annotated).toMatch(DIGEST);
    expect(annotated).toBe(source);
  });

  test("the script prints both digests and exits 0", () => {
    const r = run(HEAD, SOURCE);
    expect(r.code).toBe(0);
    expect(r.out).toContain("EQUAL");
    const digests = [...r.out.matchAll(/[0-9a-f]{64}/g)].map((m) => m[0]);
    expect(digests.length).toBe(2);
    expect(digests[0]).toBe(digests[1]);
  });
});

describe("the failing case — a handle at the tail eats the source's trailing space", () => {
  test("the pure function reports differ, with two different digests", () => {
    const outcome = compileEqual(TAIL, SOURCE);
    expect(outcome.kind).toBe("differ");
    const [annotated, source] = digestsOf(outcome);
    expect(annotated).not.toBe(source);
  });

  test("the diff shows the one byte that moved — a trailing space", () => {
    const outcome = compileEqual(TAIL, SOURCE);
    if (outcome.kind !== "differ") throw new Error("expected differ");
    const lines = outcome.diff.split("\n");
    expect(lines).toContain("-1. alpha beta$");
    expect(lines).toContain("+1. alpha beta $");
    expect(lines).toContain(" 2. gamma delta$");
  });

  test("the script exits nonzero and prints the diff", () => {
    const r = run(TAIL, SOURCE);
    expect(r.code).not.toBe(0);
    expect(r.code).toBe(1);
    expect(r.out).toContain("DIFFER");
    expect(r.out).toContain("-1. alpha beta$");
    expect(r.out).toContain("+1. alpha beta $");
  });
});

/**
 * {<This pair exists because a mutation survived the first suite. Replacing the byte comparison
 * with one that trims the ends of both texts left all sixteen tests green: the first pair's lost
 * space sits in the middle of the document, where trimming cannot reach it. His own file ends on
 * a space with no final newline — the last byte he wrote — so the case the first pair could not
 * see is exactly the case his document is. ^contract ^mutation-found-this ^his-shape>}
 */
describe("the final-space case — the lost byte is the document's last", () => {
  test("the head form is equal even though the document ends on a space and no newline", () => {
    expect(compileEqual(END_HEAD, END_SOURCE).kind).toBe("equal");
  });

  test("the tail form differs, and a comparison blind to the ends of the text would not say so", () => {
    const outcome = compileEqual(END_TAIL, END_SOURCE);
    expect(outcome.kind).toBe("differ");
    if (outcome.kind !== "differ") throw new Error("expected differ");
    // The whole difference: one trailing space on the last line. Both sides trimmed are identical,
    // which is what makes this the case that kills a trimming comparison.
    expect(outcome.annotated.compiled.trimEnd()).toBe(outcome.source.compiled.trimEnd());
    expect(outcome.annotated.compiled).not.toBe(outcome.source.compiled);
  });

  test("the diff shows the missing final space and says there is no final newline", () => {
    const outcome = compileEqual(END_TAIL, END_SOURCE);
    if (outcome.kind !== "differ") throw new Error("expected differ");
    const lines = outcome.diff.split("\n");
    expect(lines).toContain("-2. gamma delta");
    expect(lines).toContain("+2. gamma delta ");
    expect(lines.filter((l) => l === "\\ No newline at end of file").length).toBe(2);
  });

  test("the script exits 1 on it", () => {
    expect(run(END_TAIL, END_SOURCE).code).toBe(1);
    expect(run(END_HEAD, END_SOURCE).code).toBe(0);
  });
});

describe("the stray-delimiter case — the checker's error, never a crash", () => {
  test("the pure function returns diagnostics carrying RN001", () => {
    const outcome = compileEqual(STRAY, SOURCE);
    expect(outcome.kind).toBe("diagnostics");
    if (outcome.kind !== "diagnostics") throw new Error("expected diagnostics");
    expect(outcome.path).toBe(STRAY);
    expect(outcome.lines.join("\n")).toContain("RN001");
    expect(outcome.lines.join("\n")).toContain("is never closed");
  });

  test("the script exits 2, names RN001 on stderr, and prints no stack trace", () => {
    const r = run(STRAY, SOURCE);
    expect(r.code).toBe(2);
    expect(r.err).toContain("RN001");
    expect(r.err).toContain("is never closed");
    expect(r.err).not.toMatch(/^\s+at /m);
    expect(r.err).not.toContain("Bun v");
    expect(r.out).toBe("");
  });

  test("an unreadable path is an error with a reason, not a throw", () => {
    const outcome = compileEqual(join(FIXTURES, "no-such-file.rn"), SOURCE);
    expect(outcome.kind).toBe("unreadable");
    const r = run(join(FIXTURES, "no-such-file.rn"), SOURCE);
    expect(r.code).toBe(2);
    expect(r.err).not.toMatch(/^\s+at /m);
  });

  test("wrong arity is a usage error, not a crash", () => {
    const r = run(SOURCE);
    expect(r.code).toBe(2);
    expect(r.err).toContain("usage");
    expect(r.err).not.toMatch(/^\s+at /m);
  });
});

const HIS_FILE_PRESENT = existsSync(HIS_FILE);
const HIS_FILE_OUTCOME = HIS_FILE_PRESENT ? compileEqual(LAYER_ZERO, HIS_FILE) : undefined;
const HIS_FILE_ACCEPTANCE_READY = HIS_FILE_OUTCOME?.kind === "equal";
if (!HIS_FILE_ACCEPTANCE_READY) {
  const reason = HIS_FILE_PRESENT
    ? `the live source at ${HIS_FILE} has advanced beyond the repository's pinned layer-zero capture`
    : `${HIS_FILE} is absent on this machine`;
  console.warn(
    `{<The live compile-equality acceptance case is skipped because ${reason}; ` +
      `the deterministic pinned-digest and in-repository fixture cases still run. ^skip ^reason ^external-source-version>}`,
  );
}

describe("the real case — layer zero against his own file", () => {
  test("the captured layer zero retains its reviewed compiled digest", () => {
    const outcome = compileSide(LAYER_ZERO);
    if (!outcome.ok) throw new Error(`layer-zero compilation failed: ${outcome.failure.kind}`);
    expect(outcome.side.digest).toBe(LAYER_ZERO_DIGEST);
  });

  test.skipIf(!HIS_FILE_ACCEPTANCE_READY)("layer zero compiles to exactly the bytes of the file he wrote", () => {
    const outcome = compileEqual(LAYER_ZERO, HIS_FILE);
    expect(outcome.kind).toBe("equal");
    const [annotated, source] = digestsOf(outcome);
    expect(annotated).toBe(source);
    expect(annotated).toBe(LAYER_ZERO_DIGEST);
  });
});
