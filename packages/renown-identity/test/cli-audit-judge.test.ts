/**
 * Red-phase suite for packages/renown-identity/src/cli.ts — subtask 2:
 * `renown entities audit` (§2.5, §2.7 receipts read-side) and `renown judge`.
 * Contract: specs/contracts/r2-interfaces.md §2.5 (audit's FROZEN
 * renown-entities-audit/1 envelope; honest residual — receipts: null,
 * informedUseRate: null, and the pinned note when .renown/receipts/ is
 * absent, never 0-by-default; malformed receipt lines counted, skipped,
 * never fatal; span-preferred join with joinGrain reported; backlog cleared
 * by binds judgments; exit 1 iff error findings or frozen-handle
 * violations), §2.7 (record shape), §2.4.5 (judge --write appends to the
 * card only, append-only verified by byte prefix). Fixtures: entity-corpus,
 * receipts/*.jsonl, judge/*.json [ADR-0008].
 *
 * Subtask 2 of 2: 5 tests must pass (11 for the task).
 */
import { describe, test, expect } from "bun:test";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const CLI = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
const ROUTER = fileURLToPath(new URL("../../renown-index/src/cli.ts", import.meta.url));
const CORPUS = fileURLToPath(new URL("../../../conformance/fixtures/renown-identity/entity-corpus/", import.meta.url));
const RECEIPTS = fileURLToPath(new URL("../../../conformance/fixtures/renown-identity/receipts/", import.meta.url));
const JUDGE_FIXTURES = fileURLToPath(new URL("../../../conformance/fixtures/renown-identity/judge/", import.meta.url));

const scratch = mkdtempSync(join(tmpdir(), "ri-audit-driver-"));
const DRIVER = join(scratch, "driver.ts");
writeFileSync(
  DRIVER,
  `const m = await import(${JSON.stringify(CLI)});\nprocess.exit(await m.runCli(process.argv.slice(2), process.env));\n`,
);

function run(args: readonly string[], home: string) {
  const out = spawnSync(process.execPath, [DRIVER, ...args], {
    encoding: "utf8",
    env: { ...process.env, SOVERAIN_HOME: home },
  });
  return { code: out.status, stdout: out.stdout ?? "", stderr: out.stderr ?? "" };
}

function corpusSession(withReceipts: boolean) {
  const root = mkdtempSync(join(tmpdir(), "ri-audit-corpus-"));
  cpSync(CORPUS, root, { recursive: true });
  if (withReceipts) {
    mkdirSync(join(root, ".renown", "receipts"), { recursive: true });
    cpSync(join(RECEIPTS, "valid.jsonl"), join(root, ".renown", "receipts", "valid.jsonl"));
    cpSync(join(RECEIPTS, "mixed.jsonl"), join(root, ".renown", "receipts", "mixed.jsonl"));
  }
  const home = mkdtempSync(join(tmpdir(), "ri-audit-home-"));
  const db = join(home, "identity.db");
  const indexed = spawnSync(process.execPath, [ROUTER, "index", root, "--db", db], {
    encoding: "utf8",
    env: { ...process.env, SOVERAIN_HOME: home },
  });
  if (indexed.status !== 0 && indexed.status !== 1) throw new Error(`index failed: ${indexed.stderr}`);
  return { root, home, db };
}

interface AuditEnvelope {
  ok: boolean;
  schema: string;
  receipts: { records: number; malformed: number; files: number } | null;
  informedUseRate: number | null;
  note?: string;
  rawUses: { count: number; judged: number; backlog: readonly { ragId: string; document: string; handle: string }[] };
  unclassifiedEdits: number;
  frozenHandleViolations: number;
  findings: readonly { kind: string; severity: string }[];
}

describe("entities audit (§2.5, §2.7)", () => {
  test("without receipts the audit is honestly null: no fabricated rate, the pinned note, full raw backlog", () => {
    const { root, home, db } = corpusSession(false);
    const out = run(["entities", "audit", "--root", root, "--db", db, "--json"], home);
    expect(out.code).toBe(1); // frozen-handle-use + handle-without-card are error findings
    const audit = JSON.parse(out.stdout.trim()) as AuditEnvelope;
    expect(audit.schema).toBe("renown-entities-audit/1");
    expect(audit.receipts).toBeNull();
    expect(audit.informedUseRate).toBeNull();
    expect(audit.note).toBe("no receipts recorded (write-time service not yet in use)");
    expect(audit.rawUses.count).toBe(6);
    expect(audit.rawUses.judged).toBe(1); // the card's binds judgment names docs/field-log.md#b122-133
    expect(audit.rawUses.backlog.length).toBe(5);
    expect(audit.rawUses.backlog.some((b) => b.ragId === "docs/field-log.md#b122-133")).toBe(false);
    expect(audit.frozenHandleViolations).toBe(1); // the unpinned e_river-lab use in a no-git corpus
    expect(audit.unclassifiedEdits).toBe(0);
  });

  test("with the fixture receipts: counts, the 0.5 informed rate, malformed skipped, joinGrain reported", () => {
    const { root, home, db } = corpusSession(true);
    const out = run(["entities", "audit", "--root", root, "--db", db, "--json"], home);
    expect(out.code).toBe(1);
    const audit = JSON.parse(out.stdout.trim()) as AuditEnvelope;
    expect(audit.receipts).toEqual({ records: 3, malformed: 1, files: 2 });
    expect(audit.informedUseRate).toBe(0.5); // 3 informed of 6 handle uses
    expect(audit.note ?? null).toBeNull();
    expect(audit.rawUses.count).toBe(3);
    expect(audit.rawUses.judged).toBe(1);
    expect(audit.rawUses.backlog.map((b) => b.ragId).sort()).toEqual([
      "docs/field-log.md#b165-176",
      "docs/notes.md#b144-155",
    ]);
    // The audit says which join grain it used: span where the receipt has one,
    // document for the span-less prop receipt.
    expect(out.stdout).toContain('"joinGrain":"span"');
    expect(out.stdout).toContain('"joinGrain":"document"');
  });

  test("the exit-code law: a lint-clean corpus audits at exit 0 with zero findings", () => {
    const root = mkdtempSync(join(tmpdir(), "ri-audit-clean-"));
    mkdirSync(join(root, "entities"), { recursive: true });
    writeFileSync(
      join(root, "renown-registry.json"),
      JSON.stringify({
        schemaVersion: "renown/registry@2",
        dimensions: {},
        tags: {},
        entities: { e_clean: { card: "entities/e_clean.rn" } },
      }),
    );
    writeFileSync(join(root, "entities", "e_clean.rn"), "# e_clean\n\n{<A clean definition. ^def-v1(active)>}\n");
    const home = mkdtempSync(join(tmpdir(), "ri-audit-clean-home-"));
    const db = join(home, "identity.db");
    const indexed = spawnSync(process.execPath, [ROUTER, "index", root, "--db", db], {
      encoding: "utf8",
      env: { ...process.env, SOVERAIN_HOME: home },
    });
    expect(indexed.status).toBe(0);
    const out = run(["entities", "audit", "--root", root, "--db", db, "--json"], home);
    expect(out.code).toBe(0);
    const audit = JSON.parse(out.stdout.trim()) as AuditEnvelope;
    expect(audit.findings.filter((f) => f.severity === "error")).toEqual([]);
    expect(audit.frozenHandleViolations).toBe(0);
  });
});

describe("renown judge (§2.4, §2.5)", () => {
  test("a recorded raw-use-binds run proposes annotations; --write appends to the card only and clears backlog", () => {
    const { root, home, db } = corpusSession(true);
    const contextsFile = join(scratch, "contexts.json");
    writeFileSync(
      contextsFile,
      JSON.stringify([
        {
          document: "docs/notes.md",
          excerpt: "The pinned assessment of the original conglomerate.",
          occurrenceId: "docs/notes.md#b144-155",
        },
      ]),
    );
    const cardPath = join(root, "entities", "e_acme-corp.rn");
    const before = readFileSync(cardPath, "utf8");
    const dry = run(
      ["judge", "e_acme-corp", "--kind", "raw-use-binds", "--contexts", contextsFile, "--provider", "recorded", "--fixtures", JUDGE_FIXTURES, "--root", root, "--db", db, "--json"],
      home,
    );
    expect(dry.code).toBe(0);
    const dryEnvelope = JSON.parse(dry.stdout.trim()) as {
      ok: boolean;
      schema: string;
      handle: string;
      kind: string;
      provider: string;
      accepted: boolean;
      annotations: readonly string[];
      rejections: readonly unknown[];
      written: boolean;
    };
    expect(dryEnvelope.schema).toBe("renown-judge/1");
    expect(dryEnvelope.provider).toBe("recorded");
    expect(dryEnvelope.accepted).toBe(true);
    expect(dryEnvelope.written).toBe(false);
    expect(dryEnvelope.annotations.join("")).toContain("binds[0.9]");
    expect(readFileSync(cardPath, "utf8")).toBe(before);

    const wet = run(
      ["judge", "e_acme-corp", "--kind", "raw-use-binds", "--contexts", contextsFile, "--provider", "recorded", "--fixtures", JUDGE_FIXTURES, "--root", root, "--db", db, "--write", "--json"],
      home,
    );
    expect(wet.code).toBe(0);
    expect((JSON.parse(wet.stdout.trim()) as { written: boolean }).written).toBe(true);
    const after = readFileSync(cardPath, "utf8");
    expect(after.startsWith(before)).toBe(true); // append-only, byte-prefix preserved
    expect(after).toContain("docs/notes.md#b144-155");
    // Re-index and re-audit: the judged raw use leaves the backlog.
    const reindexed = spawnSync(process.execPath, [ROUTER, "index", root, "--db", db], {
      encoding: "utf8",
      env: { ...process.env, SOVERAIN_HOME: home },
    });
    expect(reindexed.status === 0 || reindexed.status === 1).toBe(true);
    const audit = run(["entities", "audit", "--root", root, "--db", db, "--json"], home);
    const parsed = JSON.parse(audit.stdout.trim()) as AuditEnvelope;
    expect(parsed.rawUses.judged).toBe(2);
    expect(parsed.rawUses.backlog.map((b) => b.ragId)).toEqual(["docs/field-log.md#b165-176"]);
  });

  test("rejected output is RI007 at exit 1 with the card untouched", () => {
    const root = mkdtempSync(join(tmpdir(), "ri-judge-dial-"));
    mkdirSync(join(root, "entities"), { recursive: true });
    const vocabulary = JSON.parse(
      readFileSync(fileURLToPath(new URL("../../../conformance/fixtures/renown-identity/drift-vocabulary.json", import.meta.url)), "utf8"),
    ) as Record<string, unknown>;
    writeFileSync(
      join(root, "renown-registry.json"),
      JSON.stringify({ ...vocabulary, entities: { e_dial: { card: "entities/e_dial.rn" } } }),
    );
    const dialCard = `# e_dial

Current definition:

{<Dial, any circular indicator face, analog or digital. ^def-v2(active)>}

History:

{<Dial, the analog indicator face. ^def-v1(superseded_by(def-v2),edit(widen))>}
`;
    writeFileSync(join(root, "entities", "e_dial.rn"), dialCard);
    const home = mkdtempSync(join(tmpdir(), "ri-judge-dial-home-"));
    const out = run(
      ["judge", "e_dial", "--kind", "edit-drift", "--provider", "recorded", "--fixtures", JUDGE_FIXTURES, "--root", root, "--json"],
      home,
    );
    expect(out.code).toBe(1);
    const envelope = JSON.parse(out.stdout.trim()) as { accepted: boolean; rejections: readonly unknown[]; written: boolean };
    expect(envelope.accepted).toBe(false);
    expect(envelope.rejections.length).toBeGreaterThan(0);
    expect(JSON.stringify(envelope.rejections)).toContain("RI007");
    expect(readFileSync(join(root, "entities", "e_dial.rn"), "utf8")).toBe(dialCard);
  });
});
