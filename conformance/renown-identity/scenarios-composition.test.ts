/**
 * Red-phase suite for conformance/renown-identity/scenarios.test.ts —
 * subtask 2: scenarios 6–7 (expansion through the real router; the live
 * calibrate join) plus the wave demo artifacts this fan-in task owns.
 * Contract: specs/contracts/r2-interfaces.md §6.2.2.6–.7 (delegation works
 * end-to-end; itemized expansion with the 0.35 edge excluded at 0.8; `renown
 * entities report --json` piped into `renown report calibration --segments`
 * segments by identity class — the cross-stream composition proof), §6.3
 * (checkpoints/r2-demo.sh + conformance/node-smoke-r2.mjs). Cross-stream
 * fan-in edges: #6, #16, #19 (architecture.md §2.5).
 *
 * Subtask 2 of 2: 5 tests must pass (12 for the task).
 */
import { describe, test, expect } from "bun:test";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROUTER = fileURLToPath(new URL("../../packages/renown-index/src/cli.ts", import.meta.url));
const ENTITY_CORPUS = fileURLToPath(new URL("../fixtures/renown-identity/entity-corpus/", import.meta.url));
const VOCAB = fileURLToPath(new URL("../fixtures/renown-identity/drift-vocabulary.json", import.meta.url));
const DEMO = fileURLToPath(new URL("../../checkpoints/r2-demo.sh", import.meta.url));
const SMOKE = fileURLToPath(new URL("../node-smoke-r2.mjs", import.meta.url));

function git(cwd: string, ...args: string[]): string {
  const out = spawnSync(
    "git",
    ["-c", "user.name=r2", "-c", "user.email=r2@example.invalid", "-c", "commit.gpgsign=false", ...args],
    { cwd, encoding: "utf8" },
  );
  if (out.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${out.stderr}`);
  return out.stdout;
}

function run(args: readonly string[], home: string) {
  const out = spawnSync(process.execPath, [ROUTER, ...args], {
    encoding: "utf8",
    env: { ...process.env, SOVERAIN_HOME: home },
  });
  return { code: out.status, stdout: out.stdout ?? "", stderr: out.stderr ?? "" };
}

function index(root: string, home: string, db: string): void {
  const out = run(["index", root, "--db", db], home);
  if (out.code !== 0 && out.code !== 1) throw new Error(`index failed: ${out.stderr}`);
}

describe("scenario 6 — expansion through the real router (§6.2.2.6)", () => {
  function expandSession() {
    const root = mkdtempSync(join(tmpdir(), "ri-comp-expand-"));
    cpSync(ENTITY_CORPUS, root, { recursive: true });
    writeFileSync(join(root, "docs", "extra-us.md"), "{<The successor company update. ^e_acme-corp-us>}\n");
    const home = mkdtempSync(join(tmpdir(), "ri-comp-expand-home-"));
    const db = join(home, "comp.db");
    index(root, home, db);
    return { root, home, db };
  }

  test("query --expand-same-as 0.8 delegates end-to-end and excludes the 0.35 edge", () => {
    const { root, home, db } = expandSession();
    const out = run(["query", "--expand-same-as", "0.8", "--written", "^e_acme-corp", "--root", root, "--db", db, "--json"], home);
    expect(out.code).toBe(0);
    const envelope = JSON.parse(out.stdout.trim()) as {
      schema: string;
      base: { matches: readonly { span: { path: string } }[] };
      identity: { expansions: readonly { to: string; likelihood: string }[] };
    };
    expect(envelope.schema).toBe("renown-identity-query/1");
    expect(envelope.identity.expansions.map((e) => e.to)).toEqual(["e_acme-corp-us"]);
    expect(envelope.base.matches.some((m) => m.span.path === "docs/extra-us.md")).toBe(true);
  });

  test("at 0.3 both judgments clear, each itemized separately — never pooled", () => {
    const { root, home, db } = expandSession();
    const out = run(["query", "--expand-same-as", "0.3", "--written", "^e_acme-corp", "--root", root, "--db", db, "--json"], home);
    expect(out.code).toBe(0);
    const envelope = JSON.parse(out.stdout.trim()) as { identity: { expansions: readonly { to: string; likelihood: string }[] } };
    expect(envelope.identity.expansions.map((e) => `${e.to}@${e.likelihood}`).sort()).toEqual([
      "e_acme-corp-eu@0.35",
      "e_acme-corp-us@0.85",
    ]);
  });
});

describe("scenario 7 — the live calibrate join (§6.2.2.7)", () => {
  test("entities report --json feeds report calibration --segments: identity-class segmentation", () => {
    const root = mkdtempSync(join(tmpdir(), "ri-comp-join-"));
    git(root, "init", "-b", "main");
    mkdirSync(join(root, "entities"), { recursive: true });
    mkdirSync(join(root, "docs"), { recursive: true });
    const vocabulary = JSON.parse(readFileSync(VOCAB, "utf8")) as { dimensions: Record<string, unknown>; tags: Record<string, unknown> };
    writeFileSync(
      join(root, "renown-registry.json"),
      JSON.stringify({
        schemaVersion: "renown/registry@2",
        dimensions: {
          ...vocabulary.dimensions,
          confidence: {
            scale: "probability",
            encoding: "unit",
            integersOnly: false,
            domain: { lo: "0", hi: "1", loClosed: true, hiClosed: true },
            pool: "none",
          },
          outcome: { scale: "nominal-numeric", integersOnly: true, pool: "none" },
        },
        tags: {
          ...vocabulary.tags,
          confidence: { dimension: "confidence" },
          outcome: { dimension: "outcome", modifierKinds: ["scalar", "set"] },
        },
        propositions: {
          "prop_alpha-ships": { card: "entities/prop_alpha-ships.rn" },
          "prop_beta-lands": {},
        },
      }),
    );
    writeFileSync(
      join(root, "entities", "prop_alpha-ships.rn"),
      "# prop_alpha-ships\n\n{<Alpha ships during the fiscal year. ^def-v1(active)>}\n",
    );
    writeFileSync(join(root, "docs", "forecast-early.rn"), "{<Alpha will ship on time. ^prop_alpha-ships,confidence[0.8](judge(model-x))>}\n");
    git(root, "add", "-A");
    git(root, "commit", "-m", "card v1 + early forecast");
    writeFileSync(
      join(root, "entities", "prop_alpha-ships.rn"),
      "# prop_alpha-ships\n\n{<Alpha ships the flagship unit during the fiscal year. ^def-v2(active)>}\n\n{<Alpha ships during the fiscal year. ^def-v1(superseded_by(def-v2),edit(narrow),drift(scope-narrowed[0.8](judge(model-x_2026-08))))>}\n",
    );
    git(root, "add", "-A");
    git(root, "commit", "-m", "narrow to v2");
    writeFileSync(join(root, "docs", "forecast-late.rn"), "{<Alpha reassessed. ^prop_alpha-ships,confidence[0.6](judge(model-x))>}\n");
    writeFileSync(join(root, "docs", "outcomes.rn"), "{<Alpha shipped. ^prop_alpha-ships,outcome1(basis(press-release))>}\n");
    writeFileSync(
      join(root, "docs", "beta.rn"),
      "{<Beta lands. ^prop_beta-lands,confidence[0.3](judge(model-x))>}\n\n{<Beta slipped. ^prop_beta-lands,outcome0(basis(status-page))>}\n",
    );
    git(root, "add", "-A");
    git(root, "commit", "-m", "late forecast + outcomes");

    const home = mkdtempSync(join(tmpdir(), "ri-comp-join-home-"));
    const db = join(home, "join.db");
    index(root, home, db);

    const report = run(["entities", "report", "--root", root, "--db", db, "--json"], home);
    expect(report.code).toBe(0);
    const segmentsFile = join(home, "segments.json");
    writeFileSync(segmentsFile, report.stdout);

    const out = mkdtempSync(join(tmpdir(), "ri-comp-dataset-"));
    const exported = run(["export", "--out", out, "--root", root, "--db", db, "--json"], home);
    expect(exported.code).toBe(0);

    const calibrated = run(
      ["report", "calibration", "--dimension", "confidence", "--outcome", "outcome", "--dataset", out, "--root", root, "--segments", segmentsFile, "--json"],
      home,
    );
    expect(calibrated.code === 0 || calibrated.code === 1).toBe(true);
    const envelope = JSON.parse(calibrated.stdout.trim()) as {
      ok: boolean;
      schema: string;
      report: string;
      segmentation: string;
      segments: readonly { handle: string; class: string | null; samples: number; brier: number | null }[];
    };
    expect(envelope.schema).toBe("renown-report/1");
    expect(envelope.report).toBe("calibration");
    expect(envelope.segmentation).toBe("identity-class");
    const v1 = envelope.segments.find((s) => s.handle === "prop_alpha-ships" && s.class === "def-v1")!;
    expect(v1.samples).toBe(1);
    expect(v1.brier).toBeCloseTo(0.04, 10);
    const v2 = envelope.segments.find((s) => s.handle === "prop_alpha-ships" && s.class === "def-v2")!;
    expect(v2.samples).toBe(1);
    expect(v2.brier).toBeCloseTo(0.16, 10);
    // The unbound segment carries null handle/class (samples whose occurrence has no class).
    const unbound = envelope.segments.find((s) => s.class === null);
    expect(unbound).toBeDefined();
    expect(unbound!.samples).toBe(1);
    expect(unbound!.brier).toBeCloseTo(0.09, 10);
  });
});

describe("the demo artifacts owned by this fan-in task (§6.3)", () => {
  test("checkpoints/r2-demo.sh exists, is executable, and exercises the whole wave", () => {
    expect(existsSync(DEMO)).toBe(true);
    expect((statSync(DEMO).mode & 0o100) !== 0).toBe(true);
    const text = readFileSync(DEMO, "utf8");
    for (const marker of [
      "entities scaffold",
      "entities audit",
      "renown algebra",
      "scope(",
      "--expand-same-as",
      "calibrate",
      "renown pool",
      "report calibration",
      "--segments",
      "similar",
      "--near-atoms",
      "node-smoke-r2",
    ]) {
      expect(text).toContain(marker);
    }
  });

  test("conformance/node-smoke-r2.mjs builds all four packages and imports their dist roots", () => {
    expect(existsSync(SMOKE)).toBe(true);
    const text = readFileSync(SMOKE, "utf8");
    expect(text).toContain("tsc -b");
    for (const pkg of ["renown-algebra", "renown-identity", "renown-calibrate", "renown-embed"]) {
      expect(text).toContain(pkg);
    }
    expect(text).toContain("dist/");
  });
});
