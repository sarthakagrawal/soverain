/**
 * Red-phase suite for packages/writ-core/src/cli.ts (dev CLI `writ`)
 * Contract: specs/contracts/m4-interfaces.rn §6 (init | desk create | desk
 * snapshot | commit verbs, --json shapes, default guidance, exit codes 0/1/2,
 * not exported from index) and §0 via src/index.ts: this task writes
 * writ-core's flat guarded index `[ADR-0006]` with no authority vocabulary
 * (architecture.rn §2.3 M4 table). Root `writ` script is pre-committed —
 * this task stages no manifest (architecture.rn §4 addendum 7).
 *
 * Single subtask: 10 tests must pass.
 */
import { describe, test, expect } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const CLI = fileURLToPath(new URL("../src/cli.ts", import.meta.url));

function writ(args: readonly string[], cwd?: string) {
  const out = spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8", cwd: cwd ?? tmpdir() });
  return { code: out.status, stdout: out.stdout ?? "", stderr: out.stderr ?? "" };
}

const rawGit = (cwd: string, ...args: string[]) => spawnSync("git", args, { cwd, encoding: "utf8" });

function seededRepo(prefix: string, files: Readonly<Record<string, string>>): string {
  const holder = mkdtempSync(join(tmpdir(), `writ-cli-${prefix}-`));
  const root = join(holder, prefix);
  mkdirSync(root);
  rawGit(holder, "init", "-b", "main", root);
  for (const [path, contents] of Object.entries(files)) {
    mkdirSync(join(root, path, ".."), { recursive: true });
    writeFileSync(join(root, path), contents);
  }
  rawGit(root, "add", "-A");
  rawGit(root, "-c", "user.name=t", "-c", "user.email=t@t.invalid", "-c", "commit.gpgsign=false", "commit", "-m", "seed");
  return root;
}

describe("writ init (§6)", () => {
  test("initializes a library and is idempotent over an existing repo", () => {
    const root = mkdtempSync(join(tmpdir(), "writ-cli-init-"));
    const first = writ(["init", root, "--json"]);
    expect(first.code).toBe(0);
    expect(existsSync(join(root, ".git"))).toBe(true);
    const again = writ(["init", root, "--json"]);
    expect(again.code).toBe(0);
  });
});

describe("writ desk create (§6)", () => {
  test("upserts the store, regenerates the module, and commits both under a track message", () => {
    const root = seededRepo("create", { "README.md": "# top\n", "docs/README.md": "# docs\n" });
    const out = writ(["desk", "create", "readmes", "--pattern", "**/README.md", "--root", root, "--json"]);
    expect(out.code).toBe(0);
    expect(existsSync(join(root, "writ", "desks.json"))).toBe(true);
    expect(existsSync(join(root, "writ", "desks.ts"))).toBe(true);
    const subject = rawGit(root, "log", "-1", "--format=%s").stdout.trim();
    expect(subject.startsWith("writ(track): ")).toBe(true);
    const named = rawGit(root, "show", "--name-only", "--format=", "HEAD").stdout.trim().split("\n").sort();
    expect(named).toEqual(["writ/desks.json", "writ/desks.ts"]);
  });

  test("the default guidance is 'Files of desk <name>.'", () => {
    const root = seededRepo("guidance", { "README.md": "# top\n" });
    const out = writ(["desk", "create", "readmes", "--pattern", "**/README.md", "--root", root, "--json"]);
    expect(out.code).toBe(0);
    const store = JSON.parse(
      spawnSync("cat", [join(root, "writ", "desks.json")], { encoding: "utf8" }).stdout,
    ) as { desks: readonly { name: string; guidance: string }[] };
    expect(store.desks[0]!.guidance).toBe("Files of desk readmes.");
  });

  test("accepts an explicit --rule json alternative", () => {
    const root = seededRepo("rule", { "specs/spec.md": "# spec\n" });
    const rule = JSON.stringify({ op: "glob", field: "resource", pattern: "specs/**" });
    const out = writ(["desk", "create", "specs", "--rule", rule, "--guidance", "Spec files.", "--root", root, "--json"]);
    expect(out.code).toBe(0);
    expect(existsSync(join(root, "writ", "desks.json"))).toBe(true);
  });
});

describe("writ desk snapshot (§6)", () => {
  test("prints the DeskSnapshot record verbatim as json", () => {
    const root = seededRepo("snap", { "README.md": "# top\n", "docs/README.md": "# docs\n" });
    writ(["desk", "create", "readmes", "--pattern", "**/README.md", "--root", root]);
    const out = writ(["desk", "snapshot", "readmes", "--root", root, "--json"]);
    expect(out.code).toBe(0);
    const snapshot = JSON.parse(out.stdout.trim()) as {
      schemaVersion: string;
      desk: string;
      digest: string;
      members: readonly { path: string }[];
    };
    expect(snapshot.schemaVersion).toBe("writ/snapshot@1");
    expect(snapshot.desk).toBe("readmes");
    expect(snapshot.digest).toMatch(/^[0-9a-f]{64}$/);
    expect(snapshot.members.map((m) => m.path)).toContain("README.md");
  });
});

describe("writ commit (§6)", () => {
  test("plans and applies a cross-repo desk commit, reporting the ApplyReport", () => {
    const control = seededRepo("control", { "README.md": "# control\n" });
    const a = seededRepo("aa", { "README.md": "# a\n" });
    const b = seededRepo("bb", { "README.md": "# b\n" });
    writ(["desk", "create", "readmes", "--pattern", "**/README.md", "--root", control]);
    const out = writ(["commit", "--desk", "readmes", "--repos", `${a},${b}`, "-m", "land readmes", "--json"], control);
    expect(out.code).toBe(0);
    const report = JSON.parse(out.stdout.trim()) as {
      writId: string;
      complete: boolean;
      results: readonly { status: string }[];
    };
    expect(report.complete).toBe(true);
    expect(report.writId).toMatch(/^[0-9a-f]{64}$/);
    expect(report.results.every((r) => r.status === "committed")).toBe(true);
    for (const root of [a, b]) {
      expect(rawGit(root, "log", "-1", "--format=%s").stdout.trim()).toBe("writ(desk-commit): land readmes");
    }
  });

  test("a dirty repo makes the commit a reported failure: exit 1, nothing lands", () => {
    const control = seededRepo("control", { "README.md": "# control\n" });
    const a = seededRepo("aa", { "README.md": "# a\n" });
    const b = seededRepo("bb", { "README.md": "# b\n" });
    writ(["desk", "create", "readmes", "--pattern", "**/README.md", "--root", control]);
    const headA = rawGit(a, "rev-parse", "HEAD").stdout.trim();
    writeFileSync(join(b, "README.md"), "# dirtied\n");
    const out = writ(["commit", "--desk", "readmes", "--repos", `${a},${b}`, "-m", "land", "--json"], control);
    expect(out.code).toBe(1);
    expect(out.stdout.trim().length).toBeGreaterThan(0); // the failure is reported, not silent
    expect(rawGit(a, "rev-parse", "HEAD").stdout.trim()).toBe(headA);
  });
});

describe("usage and exit codes (§6)", () => {
  test("unknown verbs and missing required flags exit 2", () => {
    expect(writ(["frobnicate"]).code).toBe(2);
    expect(writ([]).code).toBe(2);
    expect(writ(["desk", "create", "x", "--root", tmpdir()]).code).toBe(2); // neither pattern nor rule
  });
});

describe("src/index.ts — the guarded flat surface with no authority vocabulary (§0, [ADR-0006])", () => {
  test("re-exports the §1–§5 surface flat and keeps the cli out", async () => {
    const index = (await import("../src/index.ts")) as Record<string, unknown>;
    for (const name of [
      "systemGitRunner",
      "openLibrary",
      "initLibrary",
      "libraryState",
      "parseTrackRules",
      "planTracking",
      "applyTracking",
      "renderMessage",
      "parseMessage",
      "desk",
      "deskDefinitionDigest",
      "snapshotDesk",
      "fileAtom",
      "DESK_STORE_PATH",
      "DESKS_MODULE_PATH",
      "readDeskStore",
      "writeDeskStore",
      "upsertDesk",
      "generateDesksModule",
      "planDeskCommit",
      "applyDeskCommit",
    ]) {
      expect(index[name]).toBeDefined();
    }
    expect(index["cli"]).toBeUndefined();
  });

  test("no allows/ground/grant/scope-typed export exists anywhere on the root (§0)", async () => {
    const index = (await import("../src/index.ts")) as Record<string, unknown>;
    for (const name of Object.keys(index)) {
      const lowered = name.toLowerCase();
      for (const forbidden of ["allows", "ground", "grant", "permit", "scope"]) {
        if (lowered.includes(forbidden)) throw new Error(`authority-vocabulary export on writ-core root: ${name}`);
      }
    }
    expect(index["allows"]).toBeUndefined();
    expect(index["ground"]).toBeUndefined();
  });
});
