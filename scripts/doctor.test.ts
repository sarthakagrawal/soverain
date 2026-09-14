import { afterEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { run, type CommandRequest, type CommandResult } from "./doctor.ts";

const REPO_ROOT = resolve(import.meta.dir, "..");
const roots: string[] = [];

function fixtureRoot(): string {
  const root = mkdtempSync(join(tmpdir(), "doctor-test-"));
  roots.push(root);
  mkdirSync(join(root, "packages/a"), { recursive: true });
  mkdirSync(join(root, "node_modules/@soverain"), { recursive: true });
  mkdirSync(join(root, "fleet/src"), { recursive: true });
  mkdirSync(join(root, "catscript/lean/.lake/build/bin"), { recursive: true });
  mkdirSync(join(root, "fleet/.local/winnow-runtime/python/bin"), { recursive: true });
  mkdirSync(join(root, "products/winnow/legislation"), { recursive: true });
  writeFileSync(join(root, "package.json"), JSON.stringify({ workspaces: ["packages/*"] }));
  writeFileSync(join(root, "packages/a/package.json"), JSON.stringify({ name: "@soverain/a" }));
  writeFileSync(join(root, "fleet/src/streams.ts"), "export {};\n");
  writeFileSync(join(root, "catscript/lean/.lake/build/bin/catscript"), "fixture\n");
  const adapter = join(root, "fleet/.local/winnow-runtime/python/bin/python");
  writeFileSync(adapter, '#!/bin/sh\nprintf \'%s\\n\' \'{"ok":true,"result":{"adapter":"winnow-source-adapter/1"}}\'\n');
  chmodSync(adapter, 0o755);
  writeFileSync(join(root, "products/winnow/legislation/bridge.py"), "fixture\n");
  symlinkSync(join(root, "packages/a"), join(root, "node_modules/@soverain/a"), "dir");
  return root;
}

function result(exitCode: number, stdout = "", stderr = ""): CommandResult {
  return { exitCode, stdout, stderr };
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("checkout doctor", () => {
  test("reports every proof step, totals, failing names, and rerun commands", async () => {
    const root = fixtureRoot();
    let stdout = "";
    let tick = 0;
    const runner = async ({ command, args }: CommandRequest): Promise<CommandResult> => {
      const joined = `${command} ${args.join(" ")}`;
      if (joined === "bun install --frozen-lockfile") return result(0);
      if (joined === "bunx tsc -b") return result(2, "", "type error");
      if (joined === "bun test") return result(1, "(fail) alpha > beta [1.00ms]\n\n 2 pass\n 1 fail\n 1 skip\n");
      if (joined === "git ls-files -z -- *.rn") return result(0, "a.rn\0b.rn\0");
      if (joined.includes("renown-index/src/cli.ts check a.rn")) return result(0);
      if (joined.includes("renown-index/src/cli.ts check b.rn")) return result(1, "b.rn:1: error RN001\n");
      if (joined.includes("dialectic-core/src/cli.ts units")) return result(0);
      if (joined.includes("fleet/src/cli.ts streams check")) return result(1, "streams check: FAIL\n");
      throw new Error(`unexpected command: ${joined}`);
    };

    const code = await run([], {
      root,
      runner,
      now: () => { tick += 1000; return tick; },
      write: (text) => { stdout += text; },
      renownConcurrency: 2,
    });

    expect(code).toBe(1);
    expect(stdout).toContain("PASS install 1.00s");
    expect(stdout).toContain("PASS workspace-links 1.00s — 1/1 @soverain workspace links");
    expect(stdout).toContain("FAIL typecheck 1.00s — exit 2; rerun: bunx tsc -b");
    expect(stdout).toContain("PASS catscript-compiler 1.00s — artifact present");
    expect(stdout).toContain("PASS winnow-source-adapter 1.00s — available");
    expect(stdout).toContain("FAIL tests 1.00s — 2 pass, 1 fail, 1 skip; failing: alpha > beta; rerun: bun test");
    expect(stdout).toContain("FAIL renown 1.00s — 1 clean, 1 dirty; dirty: b.rn; rerun: bun run packages/renown-index/src/cli.ts check b.rn --profile markdown");
    expect(stdout).toContain("PASS fifteen-unit-law 1.00s");
    expect(stdout).toContain("FAIL streams 1.00s — exit 1; rerun: bun run fleet streams check");
    expect(stdout).toContain("doctor: FAIL — 5 passed, 4 failed, 0 skipped\n");
  });

  test("--quick skips only the suite and the package script is the one entry point", async () => {
    const root = fixtureRoot();
    let stdout = "";
    const commands: string[] = [];
    const runner = async ({ command, args }: CommandRequest): Promise<CommandResult> => {
      commands.push(`${command} ${args.join(" ")}`);
      if (command === "git") return result(0, "a.rn\0");
      return result(0);
    };

    const code = await run(["--quick"], { root, runner, write: (text) => { stdout += text; } });

    expect(code).toBe(0);
    expect(commands).not.toContain("bun test");
    expect(stdout).toContain("SKIP tests 0.00s — --quick; rerun: bun test");
    expect(stdout).toContain("doctor: PASS — 8 passed, 0 failed, 1 skipped\n");
    expect(JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf8")).scripts.doctor)
      .toBe("bun run scripts/doctor.ts");
  });

  test("names the CatScript build command when its compiler artifact is absent", async () => {
    const root = fixtureRoot();
    rmSync(join(root, "catscript/lean/.lake/build/bin/catscript"));
    let stdout = "";
    const runner = async ({ command }: CommandRequest): Promise<CommandResult> =>
      command === "git" ? result(0, "a.rn\0") : result(0);

    const code = await run(["--quick"], { root, runner, write: (text) => { stdout += text; } });

    expect(code).toBe(1);
    expect(stdout).toContain("FAIL catscript-compiler");
    expect(stdout).toContain("rerun: cd catscript/lean && lake build");
    expect(stdout).toContain("doctor: FAIL — 7 passed, 1 failed, 1 skipped\n");
  });

  test("names the Winnow setup command when its source adapter artifact is absent", async () => {
    const root = fixtureRoot();
    rmSync(join(root, "fleet/.local/winnow-runtime/python/bin/python"));
    let stdout = "";
    const runner = async ({ command }: CommandRequest): Promise<CommandResult> =>
      command === "git" ? result(0, "a.rn\0") : result(0);

    const code = await run(["--quick"], { root, runner, write: (text) => { stdout += text; } });

    expect(code).toBe(1);
    expect(stdout).toContain("FAIL winnow-source-adapter");
    expect(stdout).toContain("rerun: bun products/winnow/scripts/setup.ts");
    expect(stdout).toContain("doctor: FAIL — 7 passed, 1 failed, 1 skipped\n");
  });
});
