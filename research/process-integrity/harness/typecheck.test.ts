import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";

/**
 * Bun strips types rather than checking them, so `bun test` is green on code that does not
 * compile. The merge gate of 2026-09-08 found flip.ts returning an object missing two required
 * fields of `Score` — in the actuator, the module that decides whether a process changes —
 * with 38 tests passing. No repo gate ran tsc. This is that gate.
 */
describe("the harness compiles", () => {
  test("tsc --noEmit --strict is clean over every harness module", () => {
    const dir = resolve(import.meta.dir);
    const files = ["records.ts", "score.ts", "flip.ts", "lint.ts", "derive.ts", "kappa.ts", "assign.ts"].map((f) => resolve(dir, f));
    const proc = Bun.spawnSync(
      [
        resolve(dir, "..", "..", "..", "node_modules", ".bin", "tsc"),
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
      { cwd: resolve(dir, "..", "..", "..") },
    );
    const out = (new TextDecoder().decode(proc.stdout) + new TextDecoder().decode(proc.stderr)).trim();
    expect(out).toBe("");
    expect(proc.exitCode).toBe(0);
  }, 120_000);
});
