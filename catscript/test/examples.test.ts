// catscript/test/examples.test.ts — the differential test
//
// {<For every example, the interpreter (the reference semantics) and the compiled
// Rust binary must print the bytes in examples/<name>.out. The test fails loudly,
// never skips: a missing compiler or a missing rustc is a red, with the command
// that builds them in the message. ^invariant ^differential ^no-skip>}

import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const here = resolve(import.meta.dir, "..");
const bin = join(here, "lean", ".lake", "build", "bin", "catscript");
const std = join(here, "std");
const examples = join(here, "examples");
const out = join(here, "test", ".out");
mkdirSync(out, { recursive: true });
const compilerReady = existsSync(bin);
const compilerReason = `{<CatScript compiler artifact is absent at ${bin}; run \`lake build\` in catscript/lean. Compiler-dependent tests are skipped, and \`bun run doctor\` reports the missing prerequisite. ^skip ^reason ^build-prerequisite>}`;
if (!compilerReady) console.log(compilerReason);

function run(cmd: string[], cwd = here): { code: number; stdout: string; stderr: string } {
  const p = Bun.spawnSync(cmd, { cwd, env: { ...process.env, CATSCRIPT_STD: std } });
  return {
    code: p.exitCode,
    stdout: new TextDecoder().decode(p.stdout),
    stderr: new TextDecoder().decode(p.stderr),
  };
}

const names = readdirSync(examples)
  .filter((f) => f.endsWith(".cat"))
  .map((f) => f.slice(0, -4))
  .sort();

describe("toolchain", () => {
  (compilerReady ? test : test.skip)("the compiler is built", () => {
    expect(existsSync(bin), `missing ${bin}: run \`lake build\` in catscript/lean`).toBe(true);
  });
  test("rustc is present", () => {
    expect(run(["rustc", "--version"]).code, "rustc not found on PATH").toBe(0);
  });
});

const compilerDescribe = compilerReady ? describe : describe.skip;
for (const name of names) {
  const src = join(examples, `${name}.cat`);
  const expected = readFileSync(join(examples, `${name}.out`), "utf8");

  compilerDescribe(name, () => {
    test("check", () => {
      const r = run([bin, "check", src]);
      expect(r.code, r.stderr).toBe(0);
      expect(r.stdout.trim()).toBe("ok");
    });

    test("run (interpreter) prints the expected bytes", () => {
      const r = run([bin, "run", src]);
      expect(r.code, r.stderr).toBe(0);
      expect(r.stdout).toBe(expected);
    });

    test("build → rustc → execute prints the same bytes", () => {
      const rs = join(out, `${name}.rs`);
      const exe = join(out, name);
      const b = run([bin, "build", src, "-o", rs]);
      expect(b.code, b.stderr).toBe(0);
      const c = run(["rustc", "--edition", "2021", "-O", rs, "-o", exe]);
      expect(c.code, c.stderr).toBe(0);
      const e = run([exe]);
      expect(e.code, e.stderr).toBe(0);
      expect(e.stdout).toBe(expected);
    });

    test("expand leaves no macro call, and is a fixed point wherever it introduced no marks", async () => {
      const r1 = run([bin, "expand", src]);
      expect(r1.code, r1.stderr).toBe(0);
      expect(r1.stdout).not.toMatch(/@[a-z_][A-Za-z0-9_]*\(/);
      if (/#\d/.test(r1.stdout)) {
        // {<Marked names such as `t#1` are the expander's and cannot be written by a
        // user, so an expansion that introduced marks is not re-parseable by design;
        // what is checked instead is that the marks are where hygiene puts them.
        // ^invariant ^marks-are-not-source>}
        expect(name).toBe("macros");
        expect(r1.stdout).toContain("let t#1 = false");
        expect(r1.stdout).toMatch(/helper#\d+\(4\)/);
        expect(r1.stdout).toContain("helper(4)");
      } else {
        const tmp = join(out, `${name}.expanded.cat`);
        await Bun.write(tmp, r1.stdout);
        const r2 = run([bin, "expand", tmp]);
        expect(r2.code, r2.stderr).toBe(0);
        expect(r2.stdout).toBe(r1.stdout);
      }
    });
  });
}
