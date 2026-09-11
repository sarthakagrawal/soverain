import { describe, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { join, resolve } from "node:path";

/**
 * Bun strips types; it does not check them. The process-integrity gate of 2026-09-08 found an
 * actuator returning an object missing two required fields with every test green. This program
 * inherits that gate: every harness and spine module compiles under --strict.
 */
describe("the program compiles", () => {
  test("tsc --noEmit --strict is clean over every harness and spine module", () => {
    const program = resolve(import.meta.dir, "..");
    const repo = resolve(program, "..", "..");
    const files = ["harness", "spines"].flatMap((d) =>
      readdirSync(join(program, d))
        .filter((n) => n.endsWith(".ts"))
        .map((n) => join(program, d, n)),
    );
    const proc = Bun.spawnSync(
      [
        join(repo, "node_modules", ".bin", "tsc"),
        "--noEmit",
        "--strict",
        "--skipLibCheck",
        "--target",
        "es2022",
        "--module",
        "esnext",
        "--moduleResolution",
        "bundler",
        "--allowImportingTsExtensions",
        "--types",
        "bun",
        ...files,
      ],
      { cwd: repo },
    );
    const out = (new TextDecoder().decode(proc.stdout) + new TextDecoder().decode(proc.stderr)).trim();
    expect(out).toBe("");
    expect(proc.exitCode).toBe(0);
  }, 180_000);
});
