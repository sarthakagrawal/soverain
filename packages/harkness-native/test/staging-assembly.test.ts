/**
 * The R1 pre-ceremony assembly proof.
 *
 * {<plans/phase0-wall-contract.rn §3 requires a FREE `staging-assembly.test.ts`
 * that mkdtemp-composes the staged ceremony bytes with the real free modules
 * and typechecks/runs them BEFORE the ceremony — because the staged files live
 * at `fleet/nativeization/staging/harkness-native/` while their imports are
 * written for their FINAL home `conformance/harkness/`, so nothing else in the
 * repository ever exercises them at the depth they will actually resolve from.
 * This suite is the only thing standing between "the bytes look right" and
 * "the bytes run where Sarthak's signature will put them".
 * ^decision ^staging ^ceremony>}
 *
 * {<The staged runner carries the basename `native-execution.test.ts.staged`
 * and is renamed to `native-execution.test.ts` only by the composition here
 * and by the ceremony itself. A real `.test.ts` at staging depth would be
 * discovered by every repo-wide `bun test` and fail on unresolvable imports —
 * red on main from the moment the staging directory is committed (which the
 * controller's changed-path equality requires), and red inside the R1
 * sitting's own `full-bun` gate rerun. The rename is therefore load-bearing,
 * and this suite proves the mapping rather than assuming it.
 * ^decision ^hazard ^why>}
 *
 * {<Composition mechanism: a temp root gets `conformance/harkness/<the two
 * ceremony files, under their FINAL names>` plus a symlink `packages -> <repo>
 * /packages`, so `../../packages/...` resolves to the REAL free modules — not
 * to copies that could drift. The suite then typechecks the pair and runs the
 * assembled runner in a subprocess, which is the same command CI will run once
 * the ceremony lands. ^invariant ^assembly>}
 *
 * {<Residual, named rather than hidden: the assembled inner run does not load
 * the repo's `test-preload.ts` spawn-seam wrapper that post-ceremony CI
 * applies. The free suites exercise that wrapper daily, so the gap is narrow —
 * it is composition fidelity that is proven here, not preload equivalence.
 * ^constraint ^residual>}
 */
import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "../../..");
const STAGING = join(REPO, "fleet/nativeization/staging/harkness-native");

/**
 * The exact two byte-sets the R1 ceremony lands: where they wait, and the
 * name each takes at its final path.
 */
const CEREMONY_FILES: readonly { readonly staged: string; readonly final: string }[] = Object.freeze([
  { staged: "native-execution.ts", final: "native-execution.ts" },
  { staged: "native-execution.test.ts.staged", final: "native-execution.test.ts" },
]);

/** Where the ceremony puts them — the depth their relative imports assume. */
const FINAL_DIR = "conformance/harkness";

function assemble(): { root: string; statement: string; runner: string; cleanup: () => void } {
  const root = mkdtempSync(join(tmpdir(), "r1-staging-assembly-"));
  mkdirSync(join(root, FINAL_DIR), { recursive: true });
  for (const file of CEREMONY_FILES) {
    copyFileSync(join(STAGING, file.staged), join(root, FINAL_DIR, file.final));
  }
  // The real free modules, by reference — never a copy that could drift.
  symlinkSync(join(REPO, "packages"), join(root, "packages"), "dir");
  symlinkSync(join(REPO, "conformance", "fixtures-m3.ts"), join(root, "conformance", "fixtures-m3.ts"));
  symlinkSync(join(REPO, "conformance", "fixtures"), join(root, "conformance", "fixtures"), "dir");
  symlinkSync(join(REPO, "node_modules"), join(root, "node_modules"), "dir");
  return {
    root,
    statement: join(root, FINAL_DIR, "native-execution.ts"),
    runner: join(root, FINAL_DIR, "native-execution.test.ts"),
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}

describe("the staged ceremony bytes exist under their staged names", () => {
  test("both files are present in the staging directory", () => {
    for (const file of CEREMONY_FILES) {
      expect(existsSync(join(STAGING, file.staged))).toBe(true);
    }
  });

  test("no discoverable *.test.ts sits in the staging directory (it would redden every bun test)", () => {
    for (const file of CEREMONY_FILES) {
      expect(file.staged.endsWith(".test.ts")).toBe(false);
    }
    expect(existsSync(join(STAGING, "native-execution.test.ts"))).toBe(false);
  });

  test("every statement import resolves through the final-home depth", () => {
    const source = readFileSync(join(STAGING, "native-execution.ts"), "utf8");
    const imports = [...source.matchAll(/from "([^"]+)"/g)].map((m) => m[1]!);
    expect(imports.length).toBeGreaterThan(0);
    for (const specifier of imports) {
      expect(specifier.startsWith("../../packages/")).toBe(true);
    }
  });

  test("the runner imports the statement by its final sibling name", () => {
    const runner = readFileSync(join(STAGING, "native-execution.test.ts.staged"), "utf8");
    expect(runner).toContain('from "./native-execution.ts"');
  });
});

describe("assembled at its FINAL path, the ceremony pair typechecks and runs green", () => {
  test("tsc reports no diagnostics over the assembled pair", () => {
    const { root, statement, runner, cleanup } = assemble();
    try {
      const tsc = spawnSync(
        "bunx",
        [
          "tsc", "--noEmit", "--strict", "--target", "es2022", "--module", "preserve",
          "--moduleResolution", "bundler", "--allowImportingTsExtensions", "--skipLibCheck",
          "--types", "bun", statement, runner,
        ],
        { cwd: root, encoding: "utf8", timeout: 300_000 },
      );
      expect(`${tsc.stdout ?? ""}${tsc.stderr ?? ""}`.trim()).toBe("");
      expect(tsc.status).toBe(0);
    } finally {
      cleanup();
    }
  });

  test("bun test over the assembled runner passes with zero failures", () => {
    const { root, runner, cleanup } = assemble();
    try {
      const run = spawnSync("bun", ["test", runner], { cwd: root, encoding: "utf8", timeout: 300_000 });
      const output = `${run.stdout ?? ""}\n${run.stderr ?? ""}`;
      expect(output).toContain(" 0 fail");
      expect(run.status).toBe(0);
    } finally {
      cleanup();
    }
  });

  test("the assembly is not vacuous: a mutated statement makes the assembled run FAIL", () => {
    const { root, statement, runner, cleanup } = assemble();
    try {
      const mutated = readFileSync(statement, "utf8").replace(
        'export const SEPARATION_CHANNEL_ID: BatteryChannelId = "proc";',
        'export const SEPARATION_CHANNEL_ID: BatteryChannelId = "fs";',
      );
      expect(mutated).toContain('SEPARATION_CHANNEL_ID: BatteryChannelId = "fs"');
      writeFileSync(statement, mutated, "utf8");
      const run = spawnSync("bun", ["test", runner], { cwd: root, encoding: "utf8", timeout: 300_000 });
      expect(run.status).not.toBe(0);
    } finally {
      cleanup();
    }
  });
});
