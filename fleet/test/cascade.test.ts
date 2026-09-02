/**
 * `fleet cascade` — no git, no scratch repository: the verb's only input is a
 * `.rn` file of `soverain/cascade-rule@1` records, so these tests write one
 * to a temp directory and read it back.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { obligationsFor, parseCascadeRules, run, type CascadeRule } from "../src/cascade.ts";

const dirs: string[] = [];
function scratchDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "soverain-fleet-cascade-"));
  dirs.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function writeRules(text: string): string {
  const dir = scratchDir();
  const path = join(dir, "rules.rn");
  writeFileSync(path, text, "utf8");
  return path;
}

async function captureOutput(fn: () => Promise<number>): Promise<{ readonly code: number; readonly out: string; readonly err: string }> {
  const originalOut = process.stdout.write.bind(process.stdout);
  const originalErr = process.stderr.write.bind(process.stderr);
  let out = "";
  let err = "";
  process.stdout.write = ((chunk: string | Uint8Array) => {
    out += typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8");
    return true;
  }) as typeof process.stdout.write;
  process.stderr.write = ((chunk: string | Uint8Array) => {
    err += typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8");
    return true;
  }) as typeof process.stderr.write;
  try {
    const code = await fn();
    return { code, out, err };
  } finally {
    process.stdout.write = originalOut;
    process.stderr.write = originalErr;
  }
}

const ONE_RULE = `# rules
{<record: cascade-rule
schema: soverain/cascade-rule@1
from: sarthak-one
to: persona-1 | persona-2
reason: it could also be built into writ that checkpoints on sarthak.one itself require new checkpoints on the other 6 sites
^cascade-rule>}
`;

describe("parseCascadeRules", () => {
  test("reads from, the pipe-separated to list, and the verbatim reason", () => {
    const { rules, errors } = parseCascadeRules(ONE_RULE, "rules.rn");
    expect(errors).toEqual([]);
    expect(rules.length).toBe(1);
    expect(rules[0]).toEqual({
      from: "sarthak-one",
      to: ["persona-1", "persona-2"],
      reason: "it could also be built into writ that checkpoints on sarthak.one itself require new checkpoints on the other 6 sites",
    });
  });

  test("reads more than one record from the same file", () => {
    const text = `${ONE_RULE}
{<record: cascade-rule
schema: soverain/cascade-rule@1
from: persona-1
to: shared-style-kit
reason:
^cascade-rule>}
`;
    const { rules, errors } = parseCascadeRules(text, "rules.rn");
    expect(errors).toEqual([]);
    expect(rules.map((rule) => rule.from)).toEqual(["sarthak-one", "persona-1"]);
    expect(rules[1]?.to).toEqual(["shared-style-kit"]);
    expect(rules[1]?.reason).toBe("");
  });

  test("ignores sequences that do not carry the cascade-rule rag", () => {
    const text = `{<record: something-else
schema: soverain/something@1
from: a
to: b
^something-else>}
`;
    const { rules, errors } = parseCascadeRules(text, "rules.rn");
    expect(errors).toEqual([]);
    expect(rules).toEqual([]);
  });

  test("reports a missing to: field as an error rather than a silent empty rule", () => {
    const text = `{<record: cascade-rule
schema: soverain/cascade-rule@1
from: sarthak-one
reason: none
^cascade-rule>}
`;
    const { rules, errors } = parseCascadeRules(text, "rules.rn");
    expect(rules).toEqual([]);
    expect(errors.length).toBe(1);
    expect(errors[0]).toContain("to:");
  });
});

describe("obligationsFor", () => {
  const CHAIN: readonly CascadeRule[] = [
    { from: "a", to: ["b", "c"], reason: "" },
    { from: "b", to: ["d"], reason: "" },
    { from: "c", to: ["d"], reason: "" },
  ];

  test("obliges the transitive closure, deduplicated, of a chain", () => {
    const result = obligationsFor(CHAIN, "a");
    expect(result.obligations).toEqual(["b", "c", "d"]);
    expect(result.cyclesDetected).toBe(false);
  });

  test("a desk with no outgoing rule obliges nothing", () => {
    const result = obligationsFor(CHAIN, "d");
    expect(result.obligations).toEqual([]);
  });

  test("is cycle-safe and reports a cycle back to the checkpoint", () => {
    const cyclical: readonly CascadeRule[] = [
      { from: "a", to: ["b"], reason: "" },
      { from: "b", to: ["a"], reason: "" },
    ];
    const result = obligationsFor(cyclical, "a");
    expect(result.obligations).toEqual(["b"]);
    expect(result.cyclesDetected).toBe(true);
  });
});

describe("fleet cascade run()", () => {
  test("emits a `writ keep <desk>` line per obliged desk, in closure order", async () => {
    const path = writeRules(ONE_RULE);
    const { code, out } = await captureOutput(() => run(["--rules", path, "--checkpoint", "sarthak-one", "--emit"]));
    expect(code).toBe(0);
    expect(out).toContain("obliges (2): persona-1, persona-2");
    expect(out).toContain("writ keep persona-1\n");
    expect(out).toContain("writ keep persona-2\n");
  });

  test("without --emit, prints the obligation report but no writ keep lines", async () => {
    const path = writeRules(ONE_RULE);
    const { code, out } = await captureOutput(() => run(["--rules", path, "--checkpoint", "sarthak-one"]));
    expect(code).toBe(0);
    expect(out).toContain("obliges (2): persona-1, persona-2");
    expect(out).not.toContain("writ keep");
  });

  test("--json emits the full result plus the emitted lines", async () => {
    const path = writeRules(ONE_RULE);
    const { code, out } = await captureOutput(() => run(["--rules", path, "--checkpoint", "sarthak-one", "--emit", "--json"]));
    expect(code).toBe(0);
    const parsed = JSON.parse(out) as Record<string, unknown>;
    expect(parsed["checkpoint"]).toBe("sarthak-one");
    expect(parsed["obligations"]).toEqual(["persona-1", "persona-2"]);
    expect(parsed["emitted"]).toEqual(["writ keep persona-1", "writ keep persona-2"]);
  });

  test("a checkpoint desk with no rule still exits 0 with an empty obligation set", async () => {
    const path = writeRules(ONE_RULE);
    const { code, out } = await captureOutput(() => run(["--rules", path, "--checkpoint", "persona-1"]));
    expect(code).toBe(0);
    expect(out).toContain("obliges: (none)");
  });

  test("exits 1 on a malformed rules file", async () => {
    const path = writeRules("{<record: cascade-rule\nschema: soverain/cascade-rule@1\nfrom: a\n^cascade-rule>}\n");
    const { code, err } = await captureOutput(() => run(["--rules", path, "--checkpoint", "a"]));
    expect(code).toBe(1);
    expect(err).toContain("to:");
  });

  test("exits 2 when --rules or --checkpoint is missing", async () => {
    const missingCheckpoint = await captureOutput(() => run(["--rules", "/dev/null"]));
    expect(missingCheckpoint.code).toBe(2);
    const missingRules = await captureOutput(() => run(["--checkpoint", "a"]));
    expect(missingRules.code).toBe(2);
  });

  test("exits 2 when the rules file cannot be read", async () => {
    const { code, err } = await captureOutput(() => run(["--rules", join(scratchDir(), "missing.rn"), "--checkpoint", "a"]));
    expect(code).toBe(2);
    expect(err).toContain("cannot read");
  });

  test("--help prints usage and exits 0", async () => {
    const { code, out } = await captureOutput(() => run(["--help"]));
    expect(code).toBe(0);
    expect(out).toContain("fleet cascade");
  });
});
