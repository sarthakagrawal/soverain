/**
 * Red-phase suite for packages/renown-index/src/export.ts — the
 * `renown-dataset/1` exporter (extensions-proposal §3.1).
 * Contract: specs/contracts/r1-interfaces.rn §2.5 — the FROZEN dataset schema
 * (four tables + manifest, JSONL rows with explicit nulls), `full_pairs` ≡
 * full(v) with repeats as distinct provenance rows, failed documents excluded
 * and listed, pinned deterministic orderings, byte-deterministic JSONL,
 * the FROZEN `renown-export/1` CLI envelope, RX009/RX010, and the §0.5
 * single-writer index.ts/errors.ts additions. Normative: renown-spec-1.0.md
 * §10.2 G2/G3 (full-pair exactness), §9.8 (fail-closed), §6.7.
 *
 * Single subtask: 12 tests must pass.
 */
import { describe, test, expect } from "bun:test";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { openDatabase } from "@soverain/soverain-sqlite";
import * as FIX from "../../../conformance/fixtures-m2.ts";
import { openIndex } from "../src/schema.ts";
import { indexCorpus } from "../src/indexer.ts";
import * as M from "../src/export.ts";

const CLI = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
const INDEX_TS = fileURLToPath(new URL("../src/index.ts", import.meta.url));
const ERRORS_TS = fileURLToPath(new URL("../src/errors.ts", import.meta.url));

const fixtureText = (name: string): string =>
  readFileSync(fileURLToPath((FIX as Record<string, unknown>)[name] as URL), "utf8");
const sha256 = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex");

type Row = Record<string, unknown>;

interface Session {
  readonly corpus: string;
  readonly home: string;
  readonly env: Readonly<Record<string, string>>;
  readonly handle: ReturnType<typeof openIndex>;
  exportTo(options?: Partial<{ out: string; formats: readonly string[] }>): {
    readonly out: string;
    readonly outcome: unknown;
  };
}

function session(kind: "worked-only" | "full" | "with-violations"): Session {
  const home = mkdtempSync(join(tmpdir(), "r1-exp-home-"));
  const corpus = mkdtempSync(join(tmpdir(), "r1-exp-corpus-"));
  const env = { SOVERAIN_HOME: home };
  writeFileSync(join(corpus, "worked-example.rn"), fixtureText("QUERY_WORKED_EXAMPLE"));
  if (kind !== "worked-only") {
    writeFileSync(join(corpus, "modifiers.rn"), fixtureText("QUERY_MODIFIERS"));
    writeFileSync(join(corpus, "renown-registry.json"), fixtureText("QUERY_CORPUS_REGISTRY"));
  }
  if (kind === "with-violations") {
    writeFileSync(join(corpus, "violations.rn"), fixtureText("QUERY_VIOLATIONS"));
  }
  const handle = openIndex({ env });
  const indexed = indexCorpus(handle, corpus, env);
  if (!indexed.ok) throw new Error(`corpus does not index: ${JSON.stringify(indexed.errors)}`);
  return {
    corpus,
    home,
    env,
    handle,
    exportTo(options) {
      const out = options?.out ?? mkdtempSync(join(tmpdir(), "r1-exp-out-"));
      const exportDataset = M.exportDataset as unknown as (...args: readonly unknown[]) => unknown;
      const outcome = exportDataset(handle, corpus, {
        out,
        formats: options?.formats ?? (["sqlite", "jsonl"] as const),
      });
      return { out, outcome };
    },
  };
}

const jsonl = (dir: string, name: string): readonly Row[] =>
  readFileSync(join(dir, name), "utf8")
    .split("\n")
    .filter((line) => line.length > 0)
    .map((line) => JSON.parse(line) as Row);

function expectOk(outcome: unknown): void {
  const held = outcome as { ok: boolean };
  if (!held.ok) throw new Error(`expected ok export: ${JSON.stringify(outcome)}`);
}

describe("exportDataset — the dataset (§2.5)", () => {
  test("writes dataset.db, the four JSONL files, and manifest.json", () => {
    const s = session("worked-only");
    const { out, outcome } = s.exportTo();
    expectOk(outcome);
    for (const name of [
      "dataset.db",
      "documents.jsonl",
      "sequences.jsonl",
      "occurrences.jsonl",
      "full_pairs.jsonl",
      "manifest.json",
    ]) {
      expect(existsSync(join(out, name))).toBe(true);
    }
    s.handle.close();
  });

  test("documents: doc_id = path = corpus-relative, content_hash = sha256 of the source bytes", () => {
    const s = session("full");
    const { out, outcome } = s.exportTo();
    expectOk(outcome);
    const documents = jsonl(out, "documents.jsonl");
    expect(documents.map((d) => d.doc_id)).toEqual(["modifiers.rn", "worked-example.rn"]);
    for (const document of documents) {
      expect(document.path).toBe(document.doc_id);
    }
    const worked = documents.find((d) => d.doc_id === "worked-example.rn")!;
    expect(worked.profile).toBe("markdown");
    expect(worked.content_hash).toBe(sha256(fixtureText("QUERY_WORKED_EXAMPLE")));
    s.handle.close();
  });

  test("sequences: the root row carries NULL bytes and parent; ordering is (doc_id, byte_lo NULLS FIRST, seq_id)", () => {
    const s = session("worked-only");
    const { out, outcome } = s.exportTo();
    expectOk(outcome);
    const sequences = jsonl(out, "sequences.jsonl");
    expect(sequences.length).toBe(5);
    const root = sequences[0]!;
    expect(root.seq_id).toBe("worked-example.rn#doc");
    expect(root.byte_lo).toBeNull();
    expect(root.byte_hi).toBeNull();
    expect(root.parent_seq).toBeNull();
    let previous = -1;
    for (const row of sequences.slice(1)) {
      expect(row.parent_seq).not.toBeNull();
      expect(typeof row.text_hash).toBe("string");
      expect(row.byte_lo as number).toBeGreaterThanOrEqual(previous);
      previous = row.byte_lo as number;
    }
    s.handle.close();
  });

  test("occurrences: exactly one of seq_id/carrier_occ per row, depth counts carriers, spans are host bytes", () => {
    const s = session("worked-only");
    const { out, outcome } = s.exportTo();
    expectOk(outcome);
    const occurrences = jsonl(out, "occurrences.jsonl");
    expect(occurrences.map((o) => o.name)).toEqual(["punchline", "deadpan", "confidence", "deadpan", "posh"]);
    for (const occurrence of occurrences) {
      const level0 = occurrence.seq_id !== null;
      const meta = occurrence.carrier_occ !== null;
      expect(level0 !== meta).toBe(true);
      expect(occurrence.depth).toBe(level0 ? 0 : 1);
      expect(occurrence.source_hi as number).toBeGreaterThan(occurrence.source_lo as number);
    }
    const confidence = occurrences[2]!;
    expect(confidence.carrier_occ).toBe(occurrences[1]!.occ_id);
    const sourceLos = occurrences.map((o) => o.source_lo as number);
    expect([...sourceLos].sort((a, b) => a - b)).toEqual(sourceLos);
    s.handle.close();
  });

  test("occurrences preserve every exact 1.1 spelling as a distinct exported identity", () => {
    const home = mkdtempSync(join(tmpdir(), "r11-exp-home-"));
    const corpus = mkdtempSync(join(tmpdir(), "r11-exp-corpus-"));
    const env = { SOVERAIN_HOME: home };
    writeFileSync(
      join(corpus, "case-aware.rn"),
      "#!renown/1.1\n{<future ^Sarthak ^sarthak ^SARTHAK ^SarThak>}\n",
    );
    const handle = openIndex({ env });
    const indexed = indexCorpus(handle, corpus, env);
    if (!indexed.ok) throw new Error(`corpus does not index: ${JSON.stringify(indexed.errors)}`);
    const out = mkdtempSync(join(tmpdir(), "r11-exp-out-"));
    expectOk(M.exportDataset(handle, corpus, { out, formats: ["jsonl"] }));
    const occurrences = jsonl(out, "occurrences.jsonl");
    expect(occurrences.map((row) => row.name)).toEqual(["Sarthak", "sarthak", "SARTHAK", "SarThak"]);
    expect(new Set(occurrences.map((row) => row.occ_id)).size).toBe(4);
    expect(new Set(occurrences.map((row) => `${row.source_lo}:${row.source_hi}`)).size).toBe(4);
    handle.close();
  });

  test("modifier and declaration columns: scalar lo=hi closed, ascending set_json, bare all-NULL, declared dimension/scale", () => {
    const s = session("full");
    const { out, outcome } = s.exportTo();
    expectOk(outcome);
    const occurrences = jsonl(out, "occurrences.jsonl").filter((o) => o.doc_id === "modifiers.rn");
    const byName = (name: string, kind: unknown): Row =>
      occurrences.find((o) => o.name === name && o.modifier_kind === kind)!;
    const scalar = byName("wink", "scalar");
    expect(scalar.lo).toBe(scalar.hi);
    expect(scalar.lo_open).toBe(0);
    expect(scalar.hi_open).toBe(0);
    const set = occurrences.find((o) => o.set_json !== null)!;
    const members = JSON.parse(String(set.set_json)) as readonly string[];
    expect(members).toEqual(["4", "5"]);
    expect(set.lo).toBeNull();
    const bare = occurrences.find((o) => o.name === "wink" && o.modifier_kind === null)!;
    for (const key of ["lo", "hi", "lo_open", "hi_open", "set_json"]) {
      expect(bare[key]).toBeNull();
    }
    const salience = occurrences.find((o) => o.name === "salience")!;
    expect(salience.dimension).toBe("salience");
    expect(salience.scale).toBe("ordinal");
    const undeclared = occurrences.find((o) => o.name === "vintage-1996")!;
    expect(undeclared.dimension).toBeNull();
    expect(undeclared.scale).toBeNull();
    s.handle.close();
  });

  test("full_pairs ≡ full(v): the §6.7 worked example, repeats distinct by provenance, pinned ordering", () => {
    const s = session("worked-only");
    const { out, outcome } = s.exportTo();
    expectOk(outcome);
    const pairs = jsonl(out, "full_pairs.jsonl");
    expect(pairs.length).toBe(8);
    const sequences = jsonl(out, "sequences.jsonl").slice(1);
    const spanOf = new Map(sequences.map((row) => [row.seq_id, row.byte_lo as number]));
    const bySequence = new Map<unknown, Row[]>();
    for (const pair of pairs) {
      const held = bySequence.get(pair.seq_id) ?? [];
      held.push(pair);
      bySequence.set(pair.seq_id, held);
    }
    // Every non-virtual sequence answers; the outer sequence holds the full multiset.
    expect(bySequence.size).toBe(4);
    const outerId = [...spanOf.entries()].find(([, lo]) => lo === 0)![0];
    const outer = bySequence.get(outerId)!;
    const names = outer.map((p) => p.name).sort();
    expect(names).toEqual(["deadpan", "deadpan", "posh", "punchline"]);
    const provenance = new Set(outer.map((p) => p.provenance_occ));
    expect(provenance.size).toBe(4);
    // Pinned ordering: (seq_id, name, provenance_occ), lexicographic.
    const key = (p: Row): string => `${p.seq_id} ${p.name} ${p.provenance_occ}`;
    const keys = pairs.map(key);
    expect([...keys].sort()).toEqual(keys);
    s.handle.close();
  });

  test("manifest: schema, registry digest, parser version, counts, and an ISO generatedAt", () => {
    const s = session("worked-only");
    const { out, outcome } = s.exportTo();
    expectOk(outcome);
    const manifest = JSON.parse(readFileSync(join(out, "manifest.json"), "utf8")) as Row;
    expect(manifest.schema).toBe("renown-dataset/1");
    expect(manifest.parserVersion).toBe("renown-index/m2");
    expect(manifest.corpusRoot).toBe(realpathSync(s.corpus));
    expect(String(manifest.registryDigest)).toMatch(/^[0-9a-f]{64}$/);
    expect(manifest.counts).toEqual({ documents: 1, sequences: 5, occurrences: 5, fullPairs: 8 } as never);
    expect(manifest.failedDocuments).toEqual([] as never);
    expect(new Date(String(manifest.generatedAt)).toString()).not.toBe("Invalid Date");
    s.handle.close();
  });

  test("failed documents are excluded from every table and listed sorted in the manifest", () => {
    const s = session("with-violations");
    const { out, outcome } = s.exportTo();
    expectOk(outcome);
    const manifest = JSON.parse(readFileSync(join(out, "manifest.json"), "utf8")) as Row;
    expect(manifest.failedDocuments).toEqual(["violations.rn"] as never);
    for (const name of ["documents.jsonl", "sequences.jsonl", "occurrences.jsonl", "full_pairs.jsonl"]) {
      expect(jsonl(out, name).some((row) => String(row.doc_id ?? "").includes("violations"))).toBe(false);
    }
    const db = openDatabase(join(out, "dataset.db"), { readonly: true });
    const docs = db.prepare("SELECT doc_id FROM documents ORDER BY doc_id").all();
    expect(docs.map((r) => r.doc_id)).toEqual(["modifiers.rn", "worked-example.rn"]);
    db.close();
    s.handle.close();
  });

  test("exporting twice from the same index state produces byte-identical JSONL files", () => {
    const s = session("full");
    const first = s.exportTo();
    const second = s.exportTo();
    expectOk(first.outcome);
    expectOk(second.outcome);
    for (const name of ["documents.jsonl", "sequences.jsonl", "occurrences.jsonl", "full_pairs.jsonl"]) {
      expect(readFileSync(join(first.out, name), "utf8")).toBe(readFileSync(join(second.out, name), "utf8"));
    }
    s.handle.close();
  });

  test("JSONL rows carry explicit nulls — keys are never omitted", () => {
    const s = session("worked-only");
    const { out, outcome } = s.exportTo();
    expectOk(outcome);
    const rootLine = readFileSync(join(out, "sequences.jsonl"), "utf8").split("\n")[0]!;
    for (const key of ["byte_lo", "byte_hi", "parent_seq"]) {
      expect(rootLine.includes(`"${key}":null`)).toBe(true);
    }
    const occurrenceKeys = [
      "occ_id",
      "doc_id",
      "seq_id",
      "carrier_occ",
      "name",
      "depth",
      "modifier_kind",
      "lo",
      "hi",
      "lo_open",
      "hi_open",
      "set_json",
      "dimension",
      "scale",
      "source_lo",
      "source_hi",
    ];
    for (const row of jsonl(out, "occurrences.jsonl")) {
      for (const key of occurrenceKeys) {
        expect(key in row).toBe(true);
      }
    }
    s.handle.close();
  });

  test("RX009 for an unusable --out and RX010 for an unsupported format, as discriminated outcomes", () => {
    const s = session("worked-only");
    const blocking = join(mkdtempSync(join(tmpdir(), "r1-exp-block-")), "occupied");
    writeFileSync(blocking, "a file where the out directory should go\n");
    const badOut = s.exportTo({ out: blocking }).outcome as { ok: boolean; errors?: readonly { code: string }[] };
    expect(badOut.ok).toBe(false);
    expect(badOut.errors!.some((e) => e.code === "RX009")).toBe(true);
    const badFormat = s.exportTo({ formats: ["parquet"] }).outcome as {
      ok: boolean;
      errors?: readonly { code: string }[];
    };
    expect(badFormat.ok).toBe(false);
    expect(badFormat.errors!.some((e) => e.code === "RX010")).toBe(true);
    s.handle.close();
  });
});

describe("renown export — the CLI and the §0.5 single-writer additions", () => {
  function cliCorpus(withViolations: boolean) {
    const root = mkdtempSync(join(tmpdir(), "r1-expcli-corpus-"));
    const home = mkdtempSync(join(tmpdir(), "r1-expcli-home-"));
    const db = join(home, "explicit.db");
    writeFileSync(join(root, "worked-example.rn"), fixtureText("QUERY_WORKED_EXAMPLE"));
    // author-path fix: without a registry, violations.rn cannot fail (undeclared-never-violates, r1 §1.4) — the exit-1 leg was untestable.
    writeFileSync(join(root, "renown-registry.json"), fixtureText("QUERY_CORPUS_REGISTRY"));
    if (withViolations) writeFileSync(join(root, "violations.rn"), fixtureText("QUERY_VIOLATIONS"));
    spawnSync(process.execPath, [CLI, "index", root, "--db", db], {
      encoding: "utf8",
      env: { ...process.env, SOVERAIN_HOME: home },
    });
    return { root, home, db };
  }

  function run(args: readonly string[], home: string) {
    const out = spawnSync(process.execPath, [CLI, ...args], {
      encoding: "utf8",
      env: { ...process.env, SOVERAIN_HOME: home },
    });
    return { code: out.status, stdout: out.stdout ?? "", stderr: out.stderr ?? "" };
  }

  test("the renown-export/1 envelope, --format selection, exit-1-on-failed-documents, and usage exits", () => {
    const clean = cliCorpus(false);
    const outDir = mkdtempSync(join(tmpdir(), "r1-expcli-out-"));
    const ok = run(["export", "--out", outDir, "--root", clean.root, "--db", clean.db, "--json"], clean.home);
    expect(ok.code).toBe(0);
    const envelope = JSON.parse(ok.stdout.trim()) as Row;
    expect(envelope.ok).toBe(true);
    expect(envelope.schema).toBe("renown-export/1");
    expect(envelope.formats).toEqual(["sqlite", "jsonl"] as never);
    expect((envelope.counts as Row).documents).toBe(1);
    expect(envelope.failedDocuments).toEqual([] as never);

    const jsonlOnly = mkdtempSync(join(tmpdir(), "r1-expcli-jsonl-"));
    const partial = run(
      ["export", "--out", jsonlOnly, "--root", clean.root, "--db", clean.db, "--format", "jsonl", "--json"],
      clean.home,
    );
    expect(partial.code).toBe(0);
    expect(existsSync(join(jsonlOnly, "documents.jsonl"))).toBe(true);
    expect(existsSync(join(jsonlOnly, "dataset.db"))).toBe(false);

    const failing = cliCorpus(true);
    const failDir = mkdtempSync(join(tmpdir(), "r1-expcli-fail-"));
    const failed = run(
      ["export", "--out", failDir, "--root", failing.root, "--db", failing.db, "--json"],
      failing.home,
    );
    expect(failed.code).toBe(1);
    expect((JSON.parse(failed.stdout.trim()) as Row).failedDocuments).toEqual(["violations.rn"] as never);

    expect(run(["export", "--root", clean.root, "--db", clean.db], clean.home).code).toBe(2);
    const unindexed = mkdtempSync(join(tmpdir(), "r1-expcli-raw-"));
    expect(
      run(["export", "--out", mkdtempSync(join(tmpdir(), "r1-x-")), "--root", unindexed, "--db", clean.db], clean.home)
        .code,
    ).toBe(2);
  });

  test("this task's §0.5 writes: index.ts re-exports the export surface, errors.ts adds RX009/RX010", () => {
    const indexSource = readFileSync(INDEX_TS, "utf8");
    expect(indexSource.includes("exportDataset")).toBe(true);
    expect(indexSource.includes("./export.js")).toBe(true);
    const errorsSource = readFileSync(ERRORS_TS, "utf8");
    expect(errorsSource.includes("RX009")).toBe(true);
    expect(errorsSource.includes("RX010")).toBe(true);
  });
});
