import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const SCRIPT = resolve(import.meta.dir, "coverage.ts");
const PORTRAIT = `#!renown/1.1
# Fixture portrait

{<**Keeps the exact source.** The first judgment. ^who ^judgment>}

{<Maps relations before names in every design. ^thinks ^judgment>}

{<**Builds from the smallest seed.** The third judgment. ^thinks ^judgment>}

{<Wants a complete public path now. ^wants ^judgment>}

{<Invites another reader into the model. ^wants ^judgment>}
`;

const EXACT = `#!renown/1.1
# Exact fixture philosophy

{<record: biography-claim
judgment-opening: Keeps the exact source.
^biography-component>}

{<record: biography-claim
judgment-opening: Maps relations before names in every design.
^biography-claim>}

{<record: portrait-claim
judgment: Builds from the smallest seed.
^portrait-claim>}

{<record: biography-component
portrait-opening: Wants a complete public path now.
^biography-component>}

{<record: biography-claim
claim: Invites another reader into the model.
^biography-claim>}
`;

const ORPHAN = `#!renown/1.1
# Orphan fixture philosophy

{<record: biography-component
portrait-opening: Keeps the exact source.
^biography-component>}

{<record: biography-component
portrait-opening: Maps relations before names in every design.
^biography-component>}

{<record: biography-component
portrait-opening: Builds from the smallest seed.
^biography-component>}

{<record: biography-component
portrait-opening: Wants a complete public path now.
^biography-component>}
`;

const INVALID = `#!renown/1.1
# Invalid fixture philosophy

{<record: biography-claim
claim: Keeps the exact source.
^biography-claim>}

{<record: biography-claim
claim: Maps relations before names in every design.
^biography-claim>}

{<record: biography-claim
claim: Builds from the smallest seed.
^biography-claim>}

{<record: biography-claim
claim: Wants a complete public path now.
^biography-claim>}

{<record: biography-claim
claim: Invites another reader into the model.
^biography-claim>}

{<record: biography-claim
claim: Keeps an imaginary source.
^biography-claim>}
`;

function fixture(persona: string, philosophy: string): string {
  const root = mkdtempSync(join(tmpdir(), "persona-coverage-"));
  mkdirSync(join(root, "portraits"), { recursive: true });
  mkdirSync(join(root, "agents", persona), { recursive: true });
  writeFileSync(join(root, "portraits", "sarthak-2026-09-13-0000.rn"), PORTRAIT);
  writeFileSync(join(root, "agents", persona, "PHILOSOPHY.rn"), philosophy);
  return root;
}

function run(root: string, extra: readonly string[] = []): { code: number; out: string; err: string } {
  const process = Bun.spawnSync(["bun", "run", SCRIPT, "--root", root, ...extra]);
  return {
    code: process.exitCode,
    out: new TextDecoder().decode(process.stdout),
    err: new TextDecoder().decode(process.stderr),
  };
}

describe("persona coverage", () => {
  test("an exact cover reports no orphan or invalid claim and exits zero", () => {
    const result = run(fixture("exact", EXACT));
    expect(result.code).toBe(0);
    expect(result.err).toBe("");
    expect(result.out).toContain("ORPHANS (0)\nnone");
    expect(result.out).toContain("INVALID (0)\nnone");
    expect(result.out).toContain("judgments=5 claims=5 valid=5 orphans=0 over-claims=0 invalid=0");
  });

  test("a missing claim reports the orphan and exits one", () => {
    const result = run(fixture("orphan", ORPHAN));
    expect(result.code).toBe(1);
    expect(result.err).toBe("");
    expect(result.out).toContain("ORPHANS (1)");
    expect(result.out).toContain("wants: Invites another reader into the model");
    expect(result.out).toContain("INVALID (0)\nnone");
  });

  test("an unknown opening reports an invalid claim and exits one unless report-only", () => {
    const root = fixture("invalid", INVALID);
    const result = run(root);
    expect(result.code).toBe(1);
    expect(result.err).toBe("");
    expect(result.out).toContain("ORPHANS (0)\nnone");
    expect(result.out).toContain("INVALID (1)");
    expect(result.out).toContain("invalid: Keeps an imaginary source. (nearest: Keeps the exact source.");
    expect(run(root, ["--report-only"]).code).toBe(0);
  }, 20_000);

  test("the newest filename wins unless portrait selects the older sitting", () => {
    const root = fixture("exact", EXACT);
    writeFileSync(
      join(root, "portraits", "sarthak-2026-09-14-0000.rn"),
      `${PORTRAIT}\n{<A newer sitting adds another want. ^wants ^judgment>}\n`,
    );
    const newest = run(root);
    expect(newest.code).toBe(1);
    expect(newest.out).toContain("PORTRAIT portraits/sarthak-2026-09-14-0000.rn");
    const older = run(root, ["--portrait", "portraits/sarthak-2026-09-13-0000.rn"]);
    expect(older.code).toBe(0);
    expect(older.out).toContain("PORTRAIT portraits/sarthak-2026-09-13-0000.rn");
  }, 20_000);
});
