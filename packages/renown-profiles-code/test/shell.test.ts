/**
 * Red-phase suite for packages/renown-profiles-code/src/shell.ts — the shell
 * host scanner (Track M4 of plans/dogfooding-closure_20260828.rn).
 *
 * {<The acceptance bar is checkpoints/svrn-demo.sh itself: ADR-0030 already
 * put 8 hand-authored sequences into that file, every one of them inside a
 * `<<'RN'`-style heredoc body or a single-quoted argument, never behind a
 * `#`. A profile that only recognized `#` comments would see none of them —
 * this suite proves the shell profile sees all of them. ^contract ^why>}
 *
 * Contract mirror of rust.ts/python.ts: `#` comments (shebang excluded) are
 * prose; single-quoted strings and quoted/escaped-delimiter heredoc bodies
 * are ALSO prose (bash disables all expansion in both, so their content is
 * static, unlike a double-quoted string or a bare-delimiter heredoc, which
 * stay opaque); H1 total partition; H3 blocks; RN102 for an unterminated
 * quote or heredoc; scans are pure functions of (source, documentId).
 */
import { describe, test, expect } from "bun:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { shellProfile } from "../src/shell.ts";
import { codeProfileByName, hostParserFor, parseHostDocument, profileForPathExtended, stripHostDocument } from "../src/resolve.ts";

const FIXTURE = fileURLToPath(new URL("./fixtures/shell-sample.sh", import.meta.url));
const fixture = (): string => readFileSync(FIXTURE, "utf8");

const REPO_ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const repoFile = (path: string): string => readFileSync(`${REPO_ROOT}${path}`, "utf8");

type Region = { readonly kind: string; readonly startByte: number; readonly endByte: number };
type Line = {
  readonly hostStartByte: number;
  readonly hostEndByte: number;
  readonly prefixBytes: string;
  readonly contentText: string;
  readonly suffixBytes: string;
};
type Block = { readonly lines: readonly Line[] };

function okScan(source: string, documentId: string): { regions: readonly Region[]; blocks: readonly Block[] } {
  const outcome = shellProfile.scan(source, documentId as never);
  if (!outcome.ok) throw new Error(`expected ok scan: ${JSON.stringify(outcome)}`);
  return outcome as never;
}

function joined(source: string, regions: readonly Region[], kind: string): string {
  return regions
    .filter((region) => region.kind === kind)
    .map((region) => source.slice(region.startByte, region.endByte))
    .join("");
}

/** Mirrors scripts/renown-adoption-scan.ts's `countRnSequences` exactly: a literal substring count, not a grammar parse. */
function countOpeners(text: string): number {
  let count = 0;
  for (let i = text.indexOf("{<"); i !== -1; i = text.indexOf("{<", i + 2)) count += 1;
  return count;
}

/** Mirrors scripts/renown-adoption-scan.ts's `classifyCode`: sum `{<` openers over every prose line the profile finds. */
function sequenceCount(blocks: readonly Block[]): number {
  let total = 0;
  for (const block of blocks) for (const line of block.lines) total += countOpeners(line.contentText);
  return total;
}

describe("wiring and purity", () => {
  test("shellProfile is the shell CodeProfile and scanning is pure", () => {
    expect(shellProfile.name).toBe("shell");
    expect(typeof shellProfile.scan).toBe("function");
    const source = fixture();
    const first = shellProfile.scan(source, "shell-sample.sh" as never);
    const second = shellProfile.scan(source, "shell-sample.sh" as never);
    expect(second).toEqual(first as never);
  });
});

describe("H1 total partition", () => {
  test("regions are ordered, non-overlapping, and exhaustive over the fixture", () => {
    const source = fixture();
    const { regions } = okScan(source, "shell-sample.sh");
    let cursor = 0;
    for (const region of regions) {
      expect(region.startByte).toBe(cursor);
      expect(region.endByte).toBeGreaterThan(region.startByte);
      expect(["prose", "exempt", "opaque"]).toContain(region.kind);
      cursor = region.endByte;
    }
    expect(cursor).toBe(Buffer.byteLength(source, "utf8"));
  });

  test("`#` comments, single-quoted strings, and quoted heredoc bodies are prose", () => {
    const source = fixture();
    const { regions } = okScan(source, "shell-sample.sh");
    const prose = joined(source, regions, "prose");
    expect(prose).toContain("Deploy staging before production");
    expect(prose).toContain("trailing note after the string closes");
    expect(prose).toContain("the apostrophe rule");
    expect(prose).toContain("A quoted heredoc delimiter disables expansion");
    expect(prose).toContain("A second sequence survives the blank line");
  });

  test("the shebang, double-quoted strings, and an UNQUOTED heredoc body are opaque", () => {
    const source = fixture();
    const { regions } = okScan(source, "shell-sample.sh");
    const opaque = joined(source, regions, "opaque");
    const prose = joined(source, regions, "prose");
    expect(opaque).toContain("#!/usr/bin/env bash");
    expect(opaque).toContain('"price is # not a comment"');
    expect(opaque).toContain("This one must stay invisible");
    expect(prose).not.toContain("This one must stay invisible");
    expect(prose).not.toContain("set -euo pipefail");
  });
});

describe("bash-specific quote and heredoc semantics", () => {
  test("a `#` inside a double-quoted string is not a comment opener, but a real trailing comment still is", () => {
    const source = 'echo "value is # five" # {<real trailing comment ^info>}\n';
    const { blocks } = okScan(source, "trailing.sh");
    expect(sequenceCount(blocks)).toBe(1);
    const line = blocks.flatMap((b) => b.lines).find((l) => l.contentText.includes("real trailing comment"))!;
    expect(line.contentText).toBe("{<real trailing comment ^info>}");
  });

  test("`${var#pattern}` and `$#` are never mistaken for a comment (word-boundary rule)", () => {
    const source = "name=${1#prefix-}\ncount=$#\necho done\n";
    const { blocks } = okScan(source, "params.sh");
    expect(blocks.length).toBe(0);
  });

  test("a single-quoted string's content is prose even though it contains no `#`", () => {
    const source = "single='no hash marker here, just {<a payload sequence. ^contract>}'\n";
    const { blocks } = okScan(source, "squote.sh");
    expect(sequenceCount(blocks)).toBe(1);
  });

  test("a double-quoted string's content stays opaque even when it looks like it carries a sequence", () => {
    const source = 'double="not visible: {<a sequence inside a string ^hazard>}"\n';
    const { blocks } = okScan(source, "dquote.sh");
    expect(sequenceCount(blocks)).toBe(0);
  });

  test("a quoted-delimiter heredoc body is prose; a bare-delimiter heredoc body is opaque", () => {
    const quoted = "cat <<'EOF'\n{<quoted delimiter, visible. ^decision>}\nEOF\n";
    expect(sequenceCount(okScan(quoted, "q.sh").blocks)).toBe(1);
    const bare = "cat <<EOF\n{<bare delimiter, invisible. ^hazard>}\nEOF\n";
    expect(sequenceCount(okScan(bare, "b.sh").blocks)).toBe(0);
    const escaped = "cat <<\\EOF\n{<backslash-escaped delimiter, also visible. ^decision>}\nEOF\n";
    expect(sequenceCount(okScan(escaped, "e.sh").blocks)).toBe(1);
  });

  test("a `<<<` here-string is never mistaken for a heredoc introducer", () => {
    const source = "cmd <<<\"$payload\"\necho '{<after the here-string ^info>}'\n";
    const outcome = shellProfile.scan(source, "herestring.sh" as never);
    expect(outcome.ok).toBe(true);
    // The here-string consumes nothing beyond itself: the next line still
    // scans normally and its sequence is still found, instead of the file
    // being swallowed whole as a runaway phantom heredoc body.
    if (outcome.ok) expect(sequenceCount(outcome.blocks)).toBe(1);
  });

  test("`<<-` strips leading tabs from the closing delimiter line only", () => {
    const source = "cat <<-'EOF'\n{<tab-indented heredoc body. ^decision>}\n\t\tEOF\n";
    const { blocks } = okScan(source, "dash.sh");
    expect(sequenceCount(blocks)).toBe(1);
  });
});

describe("decoration (per-line prefixes)", () => {
  test("prefixBytes + contentText + suffixBytes reproduces every prose line byte-for-byte", () => {
    const source = fixture();
    const { blocks } = okScan(source, "shell-sample.sh");
    const lines = blocks.flatMap((b) => [...b.lines]);
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) {
      expect(line.prefixBytes + line.contentText + line.suffixBytes).toBe(
        source.slice(line.hostStartByte, line.hostEndByte),
      );
    }
  });

  test("`#` decoration strips one optional space; single-quote decoration strips exactly the quote characters", () => {
    const source = fixture();
    const { blocks } = okScan(source, "shell-sample.sh");
    const lines = blocks.flatMap((b) => [...b.lines]);
    const comment = lines.find((l) => l.contentText.includes("Deploy staging"))!;
    expect(comment.prefixBytes).toBe("# ");
    const squote = lines.find((l) => l.contentText.includes("apostrophe rule"))!;
    expect(squote.prefixBytes).toBe("'");
    expect(squote.suffixBytes).toBe("'");
    const heredocLine = lines.find((l) => l.contentText.includes("quoted heredoc delimiter"))!;
    expect(heredocLine.prefixBytes).toBe("");
    expect(heredocLine.suffixBytes).toBe("");
  });
});

describe("blocks (H3)", () => {
  test("consecutive `#` comment lines merge; a single-quoted string or heredoc is always its own block", () => {
    const source = "# a\n# b\n\nliteral='c'\ncat <<'D'\nd1\nd2\nD\n# e\n# f\n";
    const { blocks } = okScan(source, "blocks.sh");
    expect(blocks.length).toBe(4);
    expect(blocks[0]!.lines.map((l) => l.contentText)).toEqual(["a", "b"]);
    expect(blocks[1]!.lines.map((l) => l.contentText)).toEqual(["c"]);
    expect(blocks[2]!.lines.map((l) => l.contentText)).toEqual(["d1", "d2"]);
    expect(blocks[3]!.lines.map((l) => l.contentText)).toEqual(["e", "f"]);
  });

  test("the fixture holds exactly four prose-bearing blocks (the invisible DYNAMIC heredoc contributes none)", () => {
    const { blocks } = okScan(fixture(), "shell-sample.sh");
    expect(blocks.length).toBe(4);
  });
});

describe("loud failure (H9)", () => {
  test("an unterminated single-quoted string fails the whole scan with RN102", () => {
    const outcome = shellProfile.scan("literal='never closed\necho done\n", "bad.sh" as never);
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.diagnostics[0]!.code).toBe("RN102");
  });

  test("an unterminated double-quoted string fails the whole scan with RN102", () => {
    const outcome = shellProfile.scan('echo "never closed\n', "bad.sh" as never);
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.diagnostics[0]!.code).toBe("RN102");
  });

  test("an unterminated heredoc fails the whole scan with RN102, pinned at the `<<`", () => {
    const source = "cat <<'EOF'\nbody line, no terminator\n";
    const outcome = shellProfile.scan(source, "bad.sh" as never);
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) {
      expect(outcome.diagnostics[0]!.code).toBe("RN102");
      expect(source.slice(outcome.diagnostics[0]!.span!.startByte, outcome.diagnostics[0]!.span!.startByte + 2)).toBe(
        "<<",
      );
    }
  });
});

describe("end-to-end through the §3.0 wrapper engine", () => {
  test("parseHostDocument parses the fixture's sequences into a graph", () => {
    const source = fixture();
    const outcome = parseHostDocument(source, "shell-sample.sh" as never, shellProfile);
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      const values = [...outcome.graph.sequences.values()]
        .filter((r) => r.virtualKind === null)
        .map((r) => r.sequence[1]);
      expect(values.some((v) => typeof v === "string" && v.includes("Deploy staging"))).toBe(true);
      expect(values.some((v) => typeof v === "string" && v.includes("Literal argument text counts"))).toBe(true);
      expect(values.some((v) => typeof v === "string" && v.includes("body is prose"))).toBe(true);
      expect(values.some((v) => typeof v === "string" && v.includes("stay invisible"))).toBe(false);
    }
  });

  test("stripHostDocument erases the recognized (prose) sequences and leaves every opaque byte untouched", () => {
    const source = fixture();
    const outcome = stripHostDocument(source, "shell-sample.sh" as never, shellProfile);
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      // The four prose-borne sequences (comment, trailing comment, single
      // quote, quoted heredoc) are erased.
      expect(outcome.output).not.toContain("^decision");
      expect(outcome.output).not.toContain("^info");
      expect(outcome.output).not.toContain("^contract");
      expect(outcome.output).not.toContain("^evidence");
      expect(outcome.output).toContain('echo "price is # not a comment"');
      // The DYNAMIC heredoc's body is opaque to this profile (§ header,
      // bare-delimiter heredocs stay unscanned) — strip never touches it, so
      // its sequence-shaped text survives byte-for-byte, exactly like any
      // other opaque code.
      expect(outcome.output).toContain("{<This one must stay invisible: an unquoted delimiter allows expansion. ^hazard>}");
    }
  });
});

describe("dispatch registration (free-path resolve.ts)", () => {
  test("codeProfileByName resolves shell; profileForPathExtended selects .sh and .sh.rn", () => {
    expect((codeProfileByName("shell") as { name?: string } | null)?.name).toBe("shell");
    expect((profileForPathExtended("checkpoints/svrn-demo.sh") as { name?: string } | null)?.name).toBe("shell");
    expect((profileForPathExtended("notes.sh.rn") as { name?: string } | null)?.name).toBe("shell");
  });

  test("hostParserFor('*.sh') parses through the same seam the router's auto-detect uses", () => {
    const parser = hostParserFor("shell-sample.sh");
    expect(parser).not.toBeNull();
    expect(parser!.profileName).toBe("shell");
    const parsed = parser!.parse(fixture(), "shell-sample.sh" as never);
    expect(parsed.ok).toBe(true);
  });
});

describe("Track M4 acceptance — checkpoints/svrn-demo.sh", () => {
  test("the shell profile scans the live file and finds its real sequences (>= 8, the plan's own count)", () => {
    const source = repoFile("checkpoints/svrn-demo.sh");
    const outcome = shellProfile.scan(source, "checkpoints/svrn-demo.sh" as never);
    expect(outcome.ok).toBe(true);
    if (outcome.ok) expect(sequenceCount(outcome.blocks)).toBeGreaterThanOrEqual(8);
  });

  test("the four named .sh files carry exactly 13 sequences total (plans/dogfooding-closure_20260828.rn §1)", () => {
    const files = [
      "checkpoints/svrn-demo.sh",
      "checkpoints/m2-demo.sh",
      "checkpoints/r2-demo.sh",
      "checkpoints/r1-demo.sh",
    ];
    let total = 0;
    for (const path of files) {
      const outcome = shellProfile.scan(repoFile(path), path as never);
      expect(outcome.ok).toBe(true);
      if (outcome.ok) total += sequenceCount(outcome.blocks);
    }
    expect(total).toBe(13);
  });
});
