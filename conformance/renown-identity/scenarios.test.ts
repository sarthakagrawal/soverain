/**
 * Red-phase suite for conformance/renown-identity/scenarios.test.ts —
 * subtask 1: the §6.2.2 end-to-end identity scenarios 1–5, each in a temp
 * git repo built programmatically commit by commit (never the host repo;
 * test-preload strips GIT_*), driven through the real router.
 * Contract: specs/contracts/r2-interfaces.md §6.2.2 scenarios 1–5, §2.2 (the
 * freeze rule and its two exemptions), §2.3 (history bindings), §2.4–§2.5
 * (recorded judge, append/insert write discipline, audit honesty).
 * Fixtures: entity-corpus, receipts, judge/*.json [ADR-0008] — the judge
 * fixtures are keyed on card constants shared byte-for-byte with this suite.
 *
 * Subtask 1 of 2: 7 tests must pass (12 for the task).
 */
import { describe, test, expect } from "bun:test";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROUTER = fileURLToPath(new URL("../../packages/renown-index/src/cli.ts", import.meta.url));
const ENTITY_CORPUS = fileURLToPath(new URL("../fixtures/renown-identity/entity-corpus/", import.meta.url));
const RECEIPTS = fileURLToPath(new URL("../fixtures/renown-identity/receipts/", import.meta.url));
const JUDGE_FIXTURES = fileURLToPath(new URL("../fixtures/renown-identity/judge/", import.meta.url));
const VOCAB = fileURLToPath(new URL("../fixtures/renown-identity/drift-vocabulary.json", import.meta.url));

/** Byte-shared with the committed judge fixtures (see judge/d3c04fcc….json). */
const CARD_GAUGE_V1 = "# e_gauge\n\n{<Gauge, the pressure instrument line. ^def-v1(active)>}\n";
const CARD_GAUGE_MID_EDIT = `# e_gauge

Current definition:

{<Gauge, the pressure instrument line for submarine hulls only. ^def-v2(active)>}

History:

{<Gauge, the pressure instrument line. ^def-v1(superseded_by(def-v2),edit(narrow))>}
`;
const CARD_GAUGE_CLARIFIED =
  "# e_gauge\n\n{<Gauge, the pressure-instrument product line. ^def-v2(active)>}\n\n{<Gauge, the pressure instrument line. ^def-v1(superseded_by(def-v2),edit(clarify))>}\n";

function registryFor(entities: Record<string, { card: string }>): string {
  const vocabulary = JSON.parse(readFileSync(VOCAB, "utf8")) as Record<string, unknown>;
  return JSON.stringify({ ...vocabulary, entities });
}

function git(cwd: string, ...args: string[]): string {
  const out = spawnSync(
    "git",
    ["-c", "user.name=r2", "-c", "user.email=r2@example.invalid", "-c", "commit.gpgsign=false", ...args],
    { cwd, encoding: "utf8" },
  );
  if (out.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${out.stderr}`);
  return out.stdout;
}

function repo(): { root: string; home: string; db: string } {
  const root = mkdtempSync(join(tmpdir(), "ri-scenario-"));
  git(root, "init", "-b", "main");
  mkdirSync(join(root, "entities"), { recursive: true });
  mkdirSync(join(root, "docs"), { recursive: true });
  const home = mkdtempSync(join(tmpdir(), "ri-scenario-home-"));
  return { root, home, db: join(home, "scenario.db") };
}

function commit(root: string, message: string): void {
  git(root, "add", "-A");
  git(root, "commit", "-m", message);
}

function run(args: readonly string[], home: string, cwd?: string) {
  const out = spawnSync(process.execPath, [ROUTER, ...args], {
    encoding: "utf8",
    cwd,
    env: { ...process.env, SOVERAIN_HOME: home },
  });
  return { code: out.status, stdout: out.stdout ?? "", stderr: out.stderr ?? "" };
}

function index(root: string, home: string, db: string): void {
  const out = run(["index", root, "--db", db], home);
  if (out.code !== 0 && out.code !== 1) throw new Error(`index failed: ${out.stderr}`);
}

interface ReportEnvelope {
  bindingBasis: string;
  handles: readonly {
    handle: string;
    occurrences: readonly { ragId: string; document: string; binding: string | null; basis: string | null; class: string | null; reason: string | null }[];
  }[];
}

interface AuditEnvelope {
  receipts: { records: number; malformed: number; files: number } | null;
  informedUseRate: number | null;
  rawUses: { count: number; judged: number; backlog: readonly { ragId: string }[] };
  frozenHandleViolations: number;
  findings: readonly { kind: string; severity: string; handle: string; path: string }[];
}

describe("scenario 1 — clarify merge (§6.2.2.1)", () => {
  test("a clarify edit keeps one identity class; each use binds its introduction-time version", () => {
    const { root, home, db } = repo();
    writeFileSync(join(root, "renown-registry.json"), registryFor({ e_gauge: { card: "entities/e_gauge.rn" } }));
    writeFileSync(join(root, "entities", "e_gauge.rn"), CARD_GAUGE_V1);
    commit(root, "card v1");
    writeFileSync(join(root, "docs", "use1.md"), "{<An early gauge use. ^e_gauge>}\n");
    commit(root, "use1");
    writeFileSync(join(root, "entities", "e_gauge.rn"), CARD_GAUGE_CLARIFIED);
    commit(root, "clarify to v2");
    writeFileSync(join(root, "docs", "use2.md"), "{<A later gauge use. ^e_gauge>}\n");
    commit(root, "use2");
    index(root, home, db);

    const report = run(["entities", "report", "--root", root, "--db", db, "--json"], home);
    expect(report.code).toBe(0);
    const envelope = JSON.parse(report.stdout.trim()) as ReportEnvelope & { schema: string };
    expect(envelope.bindingBasis).toBe("git");
    const gauge = envelope.handles.find((h) => h.handle === "e_gauge")!;
    const early = gauge.occurrences.find((o) => o.document === "docs/use1.md")!;
    expect(early.binding).toBe("def-v1");
    expect(early.basis).toBe("history");
    expect(early.class).toBe("def-v1");
    const late = gauge.occurrences.find((o) => o.document === "docs/use2.md")!;
    expect(late.binding).toBe("def-v2");
    expect(late.class).toBe("def-v1"); // clarify: classes merge under the earliest label

    const filtered = run(["query", "--identity-class", "def-v1", "--written", "^e_gauge", "--root", root, "--db", db, "--json"], home);
    expect(filtered.code).toBe(0);
    const parsed = JSON.parse(filtered.stdout.trim()) as { base: { matches: readonly unknown[] }; identity: { classFilter: { excludedUnbound: number } } };
    expect(parsed.base.matches.length).toBe(2);
    expect(parsed.identity.classFilter.excludedUnbound).toBe(0);
  });
});

describe("scenarios 2 + 5 — narrow requires drift; the judge completes the edit (§6.2.2.2, .5)", () => {
  test("a narrow edit without drift(…) fails the lint with missing-drift", () => {
    const { root, home, db } = repo();
    writeFileSync(join(root, "renown-registry.json"), registryFor({ e_gauge: { card: "entities/e_gauge.rn" } }));
    writeFileSync(join(root, "entities", "e_gauge.rn"), CARD_GAUGE_V1);
    commit(root, "card v1");
    writeFileSync(join(root, "docs", "use1.md"), "{<An early gauge use. ^e_gauge>}\n");
    commit(root, "use1");
    writeFileSync(join(root, "entities", "e_gauge.rn"), CARD_GAUGE_MID_EDIT);
    commit(root, "narrow to v2 without drift");
    index(root, home, db);
    const audit = run(["entities", "audit", "--root", root, "--db", db, "--json"], home);
    expect(audit.code).toBe(1);
    const parsed = JSON.parse(audit.stdout.trim()) as AuditEnvelope;
    expect(parsed.findings.some((f) => f.kind === "missing-drift" && f.handle === "e_gauge")).toBe(true);
  });

  test("the recorded edit-drift judgment applies under --write; classes then separate and filter", () => {
    const { root, home, db } = repo();
    writeFileSync(join(root, "renown-registry.json"), registryFor({ e_gauge: { card: "entities/e_gauge.rn" } }));
    writeFileSync(join(root, "entities", "e_gauge.rn"), CARD_GAUGE_V1);
    commit(root, "card v1");
    writeFileSync(join(root, "docs", "use1.md"), "{<An early gauge use. ^e_gauge>}\n");
    commit(root, "use1");
    writeFileSync(join(root, "entities", "e_gauge.rn"), CARD_GAUGE_MID_EDIT);
    commit(root, "narrow to v2");
    writeFileSync(join(root, "docs", "use2.md"), "{<A later gauge use. ^e_gauge>}\n");
    commit(root, "use2");
    index(root, home, db);

    const judged = run(
      ["judge", "e_gauge", "--kind", "edit-drift", "--provider", "recorded", "--fixtures", JUDGE_FIXTURES, "--root", root, "--db", db, "--write", "--json"],
      home,
    );
    expect(judged.code).toBe(0);
    const envelope = JSON.parse(judged.stdout.trim()) as { accepted: boolean; written: boolean };
    expect(envelope.accepted).toBe(true);
    expect(envelope.written).toBe(true);
    const card = readFileSync(join(root, "entities", "e_gauge.rn"), "utf8");
    expect(card).toContain("scope-narrowed[0.8]");
    // The lint demand is now satisfied.
    index(root, home, db);
    const audit = run(["entities", "audit", "--root", root, "--db", db, "--json"], home);
    const parsed = JSON.parse(audit.stdout.trim()) as AuditEnvelope;
    expect(parsed.findings.some((f) => f.kind === "missing-drift")).toBe(false);
    // Classes separated: def-v1 holds the early use, def-v2 the late one.
    const v1 = run(["query", "--identity-class", "def-v1", "--written", "^e_gauge", "--root", root, "--db", db, "--json"], home);
    const v1Parsed = JSON.parse(v1.stdout.trim()) as { base: { matches: readonly { span: { path: string } }[] } };
    expect(v1Parsed.base.matches.map((m) => m.span.path)).toEqual(["docs/use1.md"]);
    const v2 = run(["query", "--identity-class", "def-v2", "--written", "^e_gauge", "--root", root, "--db", db, "--json"], home);
    const v2Parsed = JSON.parse(v2.stdout.trim()) as { base: { matches: readonly { span: { path: string } }[] } };
    expect(v2Parsed.base.matches.map((m) => m.span.path)).toEqual(["docs/use2.md"]);
  });

  test("the out-of-vocabulary response is rejected: RI007, exit 1, card untouched", () => {
    const { root, home } = repo();
    writeFileSync(join(root, "renown-registry.json"), registryFor({ e_dial: { card: "entities/e_dial.rn" } }));
    const dialCard = `# e_dial

Current definition:

{<Dial, any circular indicator face, analog or digital. ^def-v2(active)>}

History:

{<Dial, the analog indicator face. ^def-v1(superseded_by(def-v2),edit(widen))>}
`;
    writeFileSync(join(root, "entities", "e_dial.rn"), dialCard);
    commit(root, "dial mid-edit");
    const out = run(
      ["judge", "e_dial", "--kind", "edit-drift", "--provider", "recorded", "--fixtures", JUDGE_FIXTURES, "--root", root, "--json"],
      home,
    );
    expect(out.code).toBe(1);
    const envelope = JSON.parse(out.stdout.trim()) as { accepted: boolean; rejections: readonly unknown[] };
    expect(envelope.accepted).toBe(false);
    expect(JSON.stringify(envelope.rejections)).toContain("RI007");
    expect(readFileSync(join(root, "entities", "e_dial.rn"), "utf8")).toBe(dialCard);
  });
});

describe("scenario 3 — split freeze (§6.2.2.3)", () => {
  const CARD_PIPE_V1 = "# e_pipe\n\n{<Pipe, the combined conduit registry. ^def-v1(active)>}\n";
  const CARD_PIPE_FROZEN =
    "# e_pipe\n\n{<Pipe, the combined conduit registry before the split. ^def-v1(edit(split),drift(referent-split[0.9](judge(model-x_2026-08))))>}\n\nJudgments:\n\n{<Successors. ^split-into(e_pipe-a,e_pipe-b,effective(def-v1))>}\n";

  function pipeRepo() {
    const { root, home, db } = repo();
    writeFileSync(
      join(root, "renown-registry.json"),
      registryFor({
        e_pipe: { card: "entities/e_pipe.rn" },
        "e_pipe-a": { card: "entities/e_pipe-a.rn" },
        "e_pipe-b": { card: "entities/e_pipe-b.rn" },
      }),
    );
    writeFileSync(join(root, "entities", "e_pipe.rn"), CARD_PIPE_V1);
    commit(root, "pipe v1");
    writeFileSync(join(root, "docs", "pre.md"), "{<A pre-freeze pipe use. ^e_pipe>}\n");
    commit(root, "pre-freeze use");
    writeFileSync(join(root, "entities", "e_pipe.rn"), CARD_PIPE_FROZEN);
    writeFileSync(join(root, "entities", "e_pipe-a.rn"), "# e_pipe-a\n\n{<Pipe A, the upstream successor. ^def-v1(active)>}\n");
    writeFileSync(join(root, "entities", "e_pipe-b.rn"), "# e_pipe-b\n\n{<Pipe B, the downstream successor. ^def-v1(active)>}\n");
    commit(root, "freeze via split-into");
    writeFileSync(join(root, "docs", "post.md"), "{<A post-freeze pipe use. ^e_pipe>}\n");
    writeFileSync(join(root, "docs", "pinned.md"), "{<A pinned post-freeze pipe use. ^e_pipe(def-v1)>}\n");
    commit(root, "post-freeze uses");
    return { root, home, db };
  }

  test("with git: introduction-commit ancestry exempts exactly the pre-freeze use", () => {
    const { root, home, db } = pipeRepo();
    index(root, home, db);
    const audit = run(["entities", "audit", "--root", root, "--db", db, "--json"], home);
    expect(audit.code).toBe(1);
    const parsed = JSON.parse(audit.stdout.trim()) as AuditEnvelope;
    const violations = parsed.findings.filter((f) => f.kind === "frozen-handle-use");
    expect(parsed.frozenHandleViolations).toBe(2);
    expect(violations.map((v) => v.path).sort()).toEqual(["docs/pinned.md", "docs/post.md"]);
  });

  test("in a no-git copy only the explicitly pinned use survives the quarantine", () => {
    const { root, home } = pipeRepo();
    const copy = mkdtempSync(join(tmpdir(), "ri-scenario-nogit-"));
    cpSync(root, copy, { recursive: true });
    rmSync(join(copy, ".git"), { recursive: true, force: true });
    const copyHome = mkdtempSync(join(tmpdir(), "ri-scenario-nogit-home-"));
    const copyDb = join(copyHome, "scenario.db");
    index(copy, copyHome, copyDb);
    const audit = run(["entities", "audit", "--root", copy, "--db", copyDb, "--json"], copyHome);
    expect(audit.code).toBe(1);
    const parsed = JSON.parse(audit.stdout.trim()) as AuditEnvelope;
    const violations = parsed.findings.filter((f) => f.kind === "frozen-handle-use");
    expect(parsed.frozenHandleViolations).toBe(2);
    expect(violations.map((v) => v.path).sort()).toEqual(["docs/post.md", "docs/pre.md"]);
    expect(violations.some((v) => v.path === "docs/pinned.md")).toBe(false);
  });
});

describe("scenario 4 — raw-use quarantine (§6.2.2.4)", () => {
  test("audit measures the receipts honestly and a recorded binds judgment clears one backlog entry", () => {
    const root = mkdtempSync(join(tmpdir(), "ri-scenario-raw-"));
    cpSync(ENTITY_CORPUS, root, { recursive: true });
    const home = mkdtempSync(join(tmpdir(), "ri-scenario-raw-home-"));
    const db = join(home, "scenario.db");
    index(root, home, db);
    // Honest pre-R3 state first: no receipts directory at all.
    const bare = JSON.parse(run(["entities", "audit", "--root", root, "--db", db, "--json"], home).stdout.trim()) as AuditEnvelope & { note?: string };
    expect(bare.receipts).toBeNull();
    expect(bare.informedUseRate).toBeNull();
    expect(bare.note).toBe("no receipts recorded (write-time service not yet in use)");
    // With the fixture receipts: rate computed, malformed line counted, never fatal.
    mkdirSync(join(root, ".renown", "receipts"), { recursive: true });
    cpSync(join(RECEIPTS, "valid.jsonl"), join(root, ".renown", "receipts", "valid.jsonl"));
    cpSync(join(RECEIPTS, "mixed.jsonl"), join(root, ".renown", "receipts", "mixed.jsonl"));
    const with_ = JSON.parse(run(["entities", "audit", "--root", root, "--db", db, "--json"], home).stdout.trim()) as AuditEnvelope;
    expect(with_.receipts).toEqual({ records: 3, malformed: 1, files: 2 });
    expect(with_.informedUseRate).toBe(0.5);
    expect(with_.rawUses).toMatchObject({ count: 3, judged: 1 });
    // The recorded raw-use-binds run clears docs/notes.md#b144-155 from the backlog.
    const contextsFile = join(home, "contexts.json");
    writeFileSync(
      contextsFile,
      JSON.stringify([
        { document: "docs/notes.md", excerpt: "The pinned assessment of the original conglomerate.", occurrenceId: "docs/notes.md#b144-155" },
      ]),
    );
    const judged = run(
      ["judge", "e_acme-corp", "--kind", "raw-use-binds", "--contexts", contextsFile, "--provider", "recorded", "--fixtures", JUDGE_FIXTURES, "--root", root, "--db", db, "--write", "--json"],
      home,
    );
    expect(judged.code).toBe(0);
    index(root, home, db);
    const after = JSON.parse(run(["entities", "audit", "--root", root, "--db", db, "--json"], home).stdout.trim()) as AuditEnvelope;
    expect(after.rawUses.judged).toBe(2);
    expect(after.rawUses.backlog.map((b) => b.ragId)).toEqual(["docs/field-log.md#b165-176"]);
  });
});
