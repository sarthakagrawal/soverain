import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { run } from "../src/log-template.ts";

const ROOT = resolve(import.meta.dir, "../..");
const RENOWN = resolve(ROOT, "packages/renown-index/src/cli.ts");
const roots: string[] = [];

function tempRoot(): string {
  const root = mkdtempSync(join(tmpdir(), "fleet-log-template-"));
  roots.push(root);
  return root;
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("fleet log-template", () => {
  test("previews both paths and skeletons without writing", async () => {
    const root = tempRoot();
    let stdout = "";
    const code = await run(["gpt-5-6-sol", "cm-w02"], {
      root,
      now: new Date(2026, 8, 13, 3, 45),
      write: (text) => { stdout += text; },
    });

    const stamp = "2026-09-13-0345-gpt-5-6-sol-cm-w02.rn";
    expect(code).toBe(0);
    expect(stdout).toContain(`portraits/observations/${stamp}\n`);
    expect(stdout).toContain(`renown-agent-logs/${stamp}\n`);
    expect(stdout.match(/#!renown\/1\.1/g)?.length).toBe(2);
    expect(existsSync(join(root, "portraits/observations", stamp))).toBe(false);
    expect(existsSync(join(root, "renown-agent-logs", stamp))).toBe(false);
  });

  test("names the judged clause and retained members in steelman guidance", async () => {
    const root = tempRoot();
    let stdout = "";
    const code = await run(["gpt-5-6-sol", "cm-w03"], {
      root,
      now: new Date(2026, 8, 13, 18, 11),
      write: (text) => { stdout += text; },
    });

    expect(code).toBe(0);
    expect(stdout).toContain("name the clause being judged");
    expect(stdout).toContain("`^held(<member>)`");
    expect(stdout).toContain("^template ^steelman-slot");
  });

  test("writes two valid comparable records only with --write", async () => {
    const root = tempRoot();
    let stdout = "";
    const code = await run(["gpt-5-6-sol", "cm-w02", "--write"], {
      root,
      now: new Date(2026, 8, 13, 3, 45),
      write: (text) => { stdout += text; },
    });

    const stamp = "2026-09-13-0345-gpt-5-6-sol-cm-w02.rn";
    const observation = join(root, "portraits/observations", stamp);
    const log = join(root, "renown-agent-logs", stamp);
    expect(code).toBe(0);
    expect(stdout.trim().split("\n")).toEqual([
      `portraits/observations/${stamp}`,
      `renown-agent-logs/${stamp}`,
    ]);
    expect(readFileSync(observation, "utf8")).toContain("schema: soverain/portrait-observation@1");
    expect(readFileSync(observation, "utf8")).toContain("## Engagements");
    expect(readFileSync(log, "utf8")).toContain("schema: soverain/renown-agent-log@1");
    expect(readFileSync(log, "utf8")).toContain("## The system");

    for (const file of [observation, log]) {
      const checked = Bun.spawnSync(["bun", RENOWN, "check", file, "--profile", "markdown"]);
      expect(checked.exitCode).toBe(0);
    }
  });
});
