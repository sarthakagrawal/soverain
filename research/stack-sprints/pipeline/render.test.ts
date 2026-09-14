import { describe, expect, test } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { PIPELINE_DIR, PREAMBLE_FILE, RESEARCH_DIR, RenderError, defaultStamp, extractPreamble, renderPrompt, researchStatus, sha256 } from "./render.ts";

const ROOT = resolve(import.meta.dir, "..", "..", "..");
const RECORD = `${RESEARCH_DIR}/probe.rn`;

/**
 * {<Mutants these tests exist to kill, applied by hand and reverted while the
 * suite was written: (1) `researchStatus` returning "complete" for every text —
 * "refused while the record is not complete" goes red; (2) `sha256` returning a
 * constant — "a changed record changes the digest" goes red; (3) `fill` returning
 * the key instead of throwing — "a template variable with no value is refused"
 * goes red; (4) `extractPreamble` returning the whole file — "the fenced block is
 * the preamble" goes red on the fence check; (5) dropping the builder's
 * `--research` guard — "refused without a research record" goes red.
 * ^mutation-receipt ^five-named>}
 */
function fixtureRoot(status: string | null): string {
  const root = mkdtempSync(join(tmpdir(), "pipeline-render-"));
  cpSync(join(ROOT, PREAMBLE_FILE), join(root, PREAMBLE_FILE));
  mkdirSync(join(root, PIPELINE_DIR, "briefs"), { recursive: true });
  for (const name of ["role-common.md", "role-researcher.md", "role-builder.md"]) {
    cpSync(join(ROOT, PIPELINE_DIR, name), join(root, PIPELINE_DIR, name));
  }
  writeFileSync(join(root, PIPELINE_DIR, "briefs", "probe.md"), "# Brief — probe\n\nThe problem, in one line.\n", "utf8");
  if (status !== null) {
    mkdirSync(join(root, RESEARCH_DIR), { recursive: true });
    writeFileSync(
      join(root, RECORD),
      `#!renown/1.1\n# Research — probe\n\n{<record: research\nschema: soverain/stack-sprints-research@1\nid: probe\nstatus: ${status}\n^research ^header>}\n`,
      "utf8",
    );
  }
  return root;
}

const base = { brief: "probe", worktree: "/tmp/wt", branch: "research/probe", base: "abc1234", stamp: "2026-09-08-1800" } as const;

describe("extractPreamble", () => {
  test("the fenced block of the standing file is the preamble, without its fences", () => {
    const preamble = extractPreamble(readFileSync(join(ROOT, PREAMBLE_FILE), "utf8"));
    expect(preamble.startsWith("STANDING PREAMBLE — Sarthak")).toBe(true);
    expect(preamble).toContain("4. PROPAGATE.");
    expect(preamble).not.toContain("```");
  });
  test("a file with no fenced block, or with a fence that is not the preamble, is refused", () => {
    expect(() => extractPreamble("# nothing\n")).toThrow(RenderError);
    expect(() => extractPreamble("```\nnot it\n```\n")).toThrow(/not the preamble/);
    expect(() => extractPreamble("```\nSTANDING PREAMBLE\n")).toThrow(/never closes/);
  });
});

describe("researchStatus", () => {
  test("reads the header's status line and nothing else", () => {
    expect(researchStatus("id: x\nstatus: complete\n")).toBe("complete");
    expect(researchStatus("id: x\nstatus: partial\n")).toBe("partial");
    expect(researchStatus("id: x\nthe status: complete of another line\n")).toBeNull();
  });
});

describe("renderPrompt — researcher", () => {
  test("deterministic bytes, the preamble first, the scope and the brief present, nothing unfilled", () => {
    const root = fixtureRoot(null);
    const a = renderPrompt({ root, role: "researcher", ...base });
    const b = renderPrompt({ root, role: "researcher", ...base });
    expect(a.text).toBe(b.text);
    expect(a.text.startsWith("STANDING PREAMBLE")).toBe(true);
    expect(a.text).toContain("scopes/stack-sprints/researcher.ts");
    expect(a.text).toContain(RECORD);
    expect(a.text).toContain("=== THE BRIEF (research/stack-sprints/pipeline/briefs/probe.md, verbatim) ===");
    expect(a.text).toContain("The problem, in one line.");
    expect(a.text).not.toMatch(/\{\{[A-Z_]+\}\}/);
    expect(a.vars.RESEARCH_PATH).toBe("none");
    expect(a.vars.RESEARCH_DIGEST).toBe("none");
  });
  test("the stamp and the model reach the standing file names", () => {
    const root = fixtureRoot(null);
    const r = renderPrompt({ root, role: "researcher", ...base, model: "Claude Opus 5" });
    expect(r.text).toContain("portraits/observations/2026-09-08-1800-claude-opus-5-researcher-probe.rn");
    expect(r.text).toContain("renown-agent-logs/2026-09-08-1800-claude-opus-5-researcher-probe.rn");
  });
  test("a template variable with no value is refused, never left in the prompt", () => {
    const root = fixtureRoot(null);
    writeFileSync(join(root, PIPELINE_DIR, "role-researcher.md"), "Task with {{NOPE}} in it.\n", "utf8");
    expect(() => renderPrompt({ root, role: "researcher", ...base })).toThrow(/unfilled variable \{\{NOPE\}\}/);
  });
});

describe("renderPrompt — builder", () => {
  test("refused without a research record", () => {
    const root = fixtureRoot(null);
    expect(() => renderPrompt({ root, role: "builder", ...base })).toThrow(/needs --research/);
    expect(() => renderPrompt({ root, role: "builder", ...base, research: RECORD })).toThrow(/no research record/);
  });
  test("refused while the record is not complete", () => {
    for (const status of ["partial", "blocked"]) {
      const root = fixtureRoot(status);
      expect(() => renderPrompt({ root, role: "builder", ...base, research: RECORD })).toThrow(new RegExp(`${status}, not complete`));
    }
  });
  test("embeds the record's path and sha256 — the freeze receipt — and the builder's scope and record", () => {
    const root = fixtureRoot("complete");
    const r = renderPrompt({ root, role: "builder", ...base, research: RECORD });
    const digest = sha256(readFileSync(join(root, RECORD), "utf8"));
    expect(r.vars.RESEARCH_DIGEST).toBe(digest);
    expect(r.text).toContain(`sha256 ${digest}`);
    expect(r.text).toContain(RECORD);
    expect(r.text).toContain("scopes/stack-sprints/builder.ts");
    expect(r.text).toContain(`${PIPELINE_DIR}/records/build-probe.rn`);
    expect(r.text).not.toMatch(/\{\{[A-Z_]+\}\}/);
  });
  test("a changed record changes the digest", () => {
    const root = fixtureRoot("complete");
    const before = renderPrompt({ root, role: "builder", ...base, research: RECORD }).vars.RESEARCH_DIGEST;
    writeFileSync(join(root, RECORD), `${readFileSync(join(root, RECORD), "utf8")}\n{<one more sequence ^added>}\n`, "utf8");
    const after = renderPrompt({ root, role: "builder", ...base, research: RECORD }).vars.RESEARCH_DIGEST;
    expect(after).not.toBe(before);
    expect(after).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("renderPrompt — refusals", () => {
  test("an unknown role and a missing brief are refused with their codes", () => {
    const root = fixtureRoot(null);
    let code: string | null = null;
    try {
      renderPrompt({ root, role: "judge" as never, ...base });
    } catch (error) {
      code = error instanceof RenderError ? error.code : null;
    }
    expect(code).toBe("RP002");
    expect(() => renderPrompt({ root, role: "researcher", ...base, brief: "nope" })).toThrow(/no brief/);
  });
  test("the default stamp is the minute, local to UTC, in the standing-file shape", () => {
    expect(defaultStamp(new Date("2026-09-08T21:26:07Z"))).toBe("2026-09-08-2126");
  });
});

describe("the real tree", () => {
  test("the judge-seam brief renders for the researcher from the repository root", () => {
    const r = renderPrompt({ root: ROOT, role: "researcher", ...base, brief: "judge-seam" });
    expect(r.text).toContain("=== THE BRIEF (research/stack-sprints/pipeline/briefs/judge-seam.md, verbatim) ===");
    expect(r.text).toContain("Instruments over assertions");
  });
});
