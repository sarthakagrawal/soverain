import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { has } from "@soverain/soverain-kernel";
import { canonicalChain, sprintChain, sprintStep } from "../src/index.js";

const CLI = fileURLToPath(new URL("../src/cli.ts", import.meta.url));

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "sprint-cli-"));
  const workspace = join(root, "workspace");
  mkdirSync(workspace);
  const artifact = "process.stdout.write('SPRINT-EVIDENCE: greeted\\n')\n";
  writeFileSync(join(workspace, "greet.mjs"), artifact, "utf8");
  const chain = sprintChain("hello", [sprintStep({
    noun: "greet",
    spine: { artifact: "greet.mjs", digest: createHash("sha256").update(artifact).digest("hex") },
    tissue: "A greeting occurred.",
    print: has("evidence", "greeted"),
  })]);
  const chainPath = join(root, "hello.sprint.json");
  writeFileSync(chainPath, `${canonicalChain(chain)}\n`, "utf8");
  return { root, workspace, chainPath, home: join(root, "home") };
}

function sprint(args: readonly string[], home: string) {
  const result = spawnSync(process.execPath, [CLI, ...args], {
    encoding: "utf8",
    env: { ...process.env, SOVERAIN_HOME: home },
  });
  return { code: result.status, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
}

describe("Sprint CLI", () => {
  test("manifest is clock-free and does not create a run database", () => {
    const setup = fixture();
    const args = ["manifest", setup.chainPath, "--workspace", setup.workspace, "--label", "demo", "--json"];
    const first = sprint(args, setup.home);
    const second = sprint(args, setup.home);
    expect(first.code).toBe(0);
    expect(second.code).toBe(0);
    expect(JSON.parse(first.stdout).digest).toBe(JSON.parse(second.stdout).digest);
    expect(existsSync(setup.home)).toBe(false);
  });

  test("an absent recorded judgment blocks honestly and is inspectable", () => {
    const setup = fixture();
    const run = sprint(["run", setup.chainPath, "--workspace", setup.workspace, "--label", "demo", "--json"], setup.home);
    expect(run.code).toBe(1);
    const report = JSON.parse(run.stdout);
    expect(report).toMatchObject({ ok: false, schema: "sprint-run/1", status: "blocked" });
    expect(report.steps[0]).toMatchObject({ gate: true, status: "blocked", evidence: ["greeted"] });
    const listed = sprint(["runs", "--last", "1", "--json"], setup.home);
    expect(listed.code).toBe(0);
    expect(JSON.parse(listed.stdout).runs[0].runId).toBe(report.runId);
    const shown = sprint(["show", report.runId, "--json"], setup.home);
    expect(JSON.parse(shown.stdout).steps[0].judgeReason).toBe("no-fixture");
  });
});
