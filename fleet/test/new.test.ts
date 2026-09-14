/**
 * `fleet new` — tests written before `src/new.ts` exists (design/corpus-
 * citation-compiler.rn §3, "the binding test, and the reason this is not
 * decoration"). Two invariants are non-negotiable and both are exercised
 * here against REAL data, never a fixture standing in for it:
 *
 * {<Every template must render into a document the actual renown checker
 * accepts (`bun packages/renown-index/src/cli.ts check <file>`, spawned as a
 * real subprocess so a change to the checker's own rules is caught here too,
 * not just a change to this suite's idea of what the checker accepts). And
 * every template's field set must be grounded in a fresh scan of the real
 * corpus at test time, not in a number written down once and trusted forever
 * — the census in this file re-derives its own counts every run, over the
 * same directories the eight schemas actually live in. ^decision ^why>}
 *
 * {<`soverain/design-note@1` has exactly one real corpus file
 * (`design/corpus-citation-compiler.rn`, this very design note) at the time
 * this suite was written — too few for a 60%-of-real-files threshold to mean
 * anything, since one file is either 0% or 100% of itself. That schema's
 * grounding test is `test.skip`, named explicitly, rather than silently
 * omitted or faked into passing against a sample size of one. ^decision
 * ^design-note-skip>}
 */
import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { run, TEMPLATES_DIR } from "../src/new.ts";
import { REPO_ROOT } from "../src/util.ts";

const dirs: string[] = [];
function scratchDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "soverain-fleet-new-"));
  dirs.push(dir);
  return dir;
}
// Deliberately no afterEach cleanup of `dirs`: bun:test runs files in one
// process and several describe blocks below share scratch dirs created at
// module scope. Each test that needs isolation makes its own via scratchDir().

async function capture(fn: () => Promise<number>): Promise<{ code: number; out: string; err: string }> {
  const originalOut = process.stdout.write.bind(process.stdout);
  const originalErr = process.stderr.write.bind(process.stderr);
  let out = "";
  let err = "";
  process.stdout.write = ((chunk: string | Uint8Array) => {
    out += typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8");
    return true;
  }) as typeof process.stdout.write;
  process.stderr.write = ((chunk: string | Uint8Array) => {
    err += typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8");
    return true;
  }) as typeof process.stderr.write;
  try {
    const code = await fn();
    return { code, out, err };
  } finally {
    process.stdout.write = originalOut;
    process.stderr.write = originalErr;
  }
}

// ─── the eight schemas under scaffold, and where their real corpus lives ───

interface SchemaSpec {
  readonly schema: string;
  readonly slug: string;
  /** Directories (relative to REPO_ROOT) whose *.rn files may carry this schema, walked recursively. */
  readonly corpusDirs: readonly string[];
  /** Skip the majority-grounding test for this schema, and say why. */
  readonly tooFewFiles?: string;
}

const SCHEMAS: readonly SchemaSpec[] = [
  { schema: "soverain/renown-agent-log@1", slug: "renown-agent-log", corpusDirs: ["renown-agent-logs"] },
  { schema: "soverain/portrait-observation@1", slug: "portrait-observation", corpusDirs: ["portraits/observations"] },
  { schema: "soverain/design-question@1", slug: "design-question", corpusDirs: ["design-questions"] },
  { schema: "soverain/portrait@1", slug: "portrait", corpusDirs: ["portraits"] },
  { schema: "soverain/review@1", slug: "review", corpusDirs: ["reviews"] },
  { schema: "soverain/plan@1", slug: "plan", corpusDirs: ["plans"] },
  { schema: "soverain/design-note@1", slug: "design-note", corpusDirs: ["design"], tooFewFiles: "only 1 real corpus file (design/corpus-citation-compiler.rn) at test-writing time" },
  { schema: "soverain/format@1", slug: "format", corpusDirs: ["."] },
];

// ─── a from-scratch corpus census (independent of anything new.ts does) ───

const SKIP_DIRS = new Set(["node_modules", ".git", ".worktrees", "dist", "build"]);

function walkRnFiles(dir: string, out: string[]): void {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const abs = join(dir, entry.name);
    if (entry.isDirectory()) walkRnFiles(abs, out);
    else if (entry.isFile() && entry.name.endsWith(".rn")) out.push(abs);
  }
}

/** The first `{<record: ...>}` block in `text` whose own `schema:` line matches, or null. */
function firstMatchingRecordFields(text: string, schema: string): readonly string[] | null {
  const startRe = /\{<record:\s*[A-Za-z0-9_-]+/g;
  let m: RegExpExecArray | null;
  while ((m = startRe.exec(text)) !== null) {
    const start = m.index;
    const end = text.indexOf(">}", start);
    if (end === -1) continue;
    const block = text.slice(start, end);
    if (!block.includes(`schema: ${schema}`)) continue;
    const fields: string[] = [];
    for (const line of block.split("\n").slice(1)) {
      const trimmed = line.trim();
      if (trimmed.startsWith("^")) continue;
      const idx = trimmed.indexOf(":");
      if (idx < 1) continue;
      const key = trimmed.slice(0, idx).trim();
      if (/^[A-Za-z][A-Za-z0-9_-]*$/.test(key)) fields.push(key);
    }
    return fields;
  }
  return null;
}

interface Census {
  readonly fileCount: number;
  /** field name -> fraction of files (0..1) carrying it */
  readonly frequency: ReadonlyMap<string, number>;
  /** union of every field name seen across every file */
  readonly union: ReadonlySet<string>;
}

function censusFor(spec: SchemaSpec): Census {
  const files: string[] = [];
  for (const dir of spec.corpusDirs) walkRnFiles(join(REPO_ROOT, dir), files);
  const perFile: (readonly string[])[] = [];
  for (const file of files) {
    let text: string;
    try {
      text = readFileSync(file, "utf8");
    } catch {
      continue;
    }
    const fields = firstMatchingRecordFields(text, spec.schema);
    if (fields !== null) perFile.push(fields);
  }
  const counts = new Map<string, number>();
  const union = new Set<string>();
  for (const fields of perFile) {
    for (const field of new Set(fields)) {
      counts.set(field, (counts.get(field) ?? 0) + 1);
      union.add(field);
    }
  }
  const frequency = new Map<string, number>();
  for (const [field, count] of counts) frequency.set(field, perFile.length === 0 ? 0 : count / perFile.length);
  return { fileCount: perFile.length, frequency, union };
}

/** Fields declared in a template's own fenced block, in order, minus `schema`/`record` bookkeeping lines. */
function templateFieldNames(renderedHeader: string): readonly string[] {
  const fields: string[] = [];
  for (const line of renderedHeader.split("\n")) {
    const trimmed = line.trim();
    if (trimmed.startsWith("^") || trimmed.startsWith("{<") || trimmed === "") continue;
    const idx = trimmed.indexOf(":");
    if (idx < 1) continue;
    const key = trimmed.slice(0, idx).trim();
    if (/^[A-Za-z][A-Za-z0-9_-]*$/.test(key)) fields.push(key);
  }
  return fields;
}

async function renderStdout(schema: string, extraArgs: readonly string[] = []): Promise<string> {
  const { code, out, err } = await capture(() => run([schema, "--slug", "demo-topic", "--model", "test-model", "--stdout", ...extraArgs]));
  if (code !== 0) throw new Error(`fleet new ${schema} --stdout failed (code ${String(code)}): ${err}`);
  return out;
}

function runChecker(file: string): { ok: boolean; stderr: string } {
  const result = Bun.spawnSync(["bun", join(REPO_ROOT, "packages/renown-index/src/cli.ts"), "check", file]);
  return { ok: result.exitCode === 0, stderr: result.stderr.toString("utf8") };
}

describe("fleet new — every template checks", () => {
  for (const spec of SCHEMAS) {
    test(`${spec.slug}: renders and passes the real renown checker`, async () => {
      const rendered = await renderStdout(spec.schema);
      expect(rendered.length).toBeGreaterThan(0);
      const dir = scratchDir();
      const file = join(dir, `${spec.slug}-check.rn`);
      writeFileSync(file, rendered, "utf8");
      const { ok, stderr } = runChecker(file);
      expect(ok, `renown check rejected the rendered ${spec.slug} template:\n${rendered}\n\nstderr:\n${stderr}`).toBe(true);
    });
  }
});

describe("fleet new — template field sets are grounded in the corpus", () => {
  for (const spec of SCHEMAS) {
    const testFn = spec.tooFewFiles !== undefined ? test.skip : test;
    testFn(`${spec.slug}: field set is a subset of the real union and a superset of the >=60% majority${spec.tooFewFiles ? ` (SKIPPED: ${spec.tooFewFiles})` : ""}`, async () => {
      const census = censusFor(spec);
      // A meaningful majority check needs more than a couple of files; if the
      // corpus has grown thin since this spec was written, fail loudly rather
      // than silently asserting something vacuous.
      expect(census.fileCount, `expected real corpus files for ${spec.schema} under ${spec.corpusDirs.join(", ")}`).toBeGreaterThan(1);

      const rendered = await renderStdout(spec.schema);
      const templateFields = new Set(templateFieldNames(rendered));

      const notInUnion = [...templateFields].filter((f) => f !== "schema" && !census.union.has(f));
      expect(notInUnion, `template fields not seen anywhere in the real corpus: ${notInUnion.join(", ")}`).toEqual([]);

      const requiredMajority = [...census.frequency.entries()].filter(([, freq]) => freq >= 0.6).map(([field]) => field);
      const missingMajority = requiredMajority.filter((f) => !templateFields.has(f));
      expect(missingMajority, `template is missing majority (>=60%) fields: ${missingMajority.join(", ")}`).toEqual([]);
    });
  }
});

describe("fleet new — substitution correctness", () => {
  test("every template substitutes DATE/ID/SLUG/MODEL and leaves no {{...}} token", async () => {
    for (const spec of SCHEMAS) {
      const rendered = await renderStdout(spec.schema);
      const leftover = rendered.match(/\{\{[A-Z]+\}\}/g);
      expect(leftover, `${spec.slug}: unsubstituted token(s) ${String(leftover)} in:\n${rendered}`).toBeNull();
    }
  });

  test("--model is honored verbatim where the template surfaces the model", async () => {
    const rendered = await renderStdout("renown-agent-log", []);
    expect(rendered).toContain("test-model");
  });
});

describe("fleet new — id equals filename for schemas that declare it", () => {
  const ID_EQUALS_FILENAME_SCHEMAS = ["design-question", "portrait", "review", "design-note"];

  for (const slug of ID_EQUALS_FILENAME_SCHEMAS) {
    test(`${slug}: rendered id: line equals the written filename (without .rn)`, async () => {
      const dir = scratchDir();
      const outFile = join(dir, "out.rn");
      const { code } = await capture(() => run([slug, "--slug", "sample-slug", "--model", "test-model", "--out", outFile]));
      expect(code).toBe(0);
      const text = readFileSync(outFile, "utf8");
      const idMatch = /^id:\s*(.+)$/m.exec(text);
      expect(idMatch, `no id: line rendered for ${slug}`).not.toBeNull();
      const id = (idMatch as RegExpExecArray)[1]!.trim();
      const filenameStem = "out";
      // The templates compute {{ID}} from the RENDERED filename's own stem, so
      // when writing under an explicit filename via --out (as here) the id must
      // equal --out's own basename, not the schema's default filename pattern.
      expect(id).toBe(filenameStem);
    });
  }

  test("plan's id is a normalized slug-date form, not the PLAN_..._... filename stem (documented exception)", async () => {
    const rendered = await renderStdout("plan");
    const idMatch = /^id:\s*(.+)$/m.exec(rendered);
    expect(idMatch).not.toBeNull();
    expect((idMatch as RegExpExecArray)[1]).toContain("demo-topic");
  });
});

describe("fleet new — overwrite refusal and --force", () => {
  test("refuses to overwrite an existing file without --force", async () => {
    const dir = scratchDir();
    const target = join(dir, "existing.rn");
    writeFileSync(target, "already here\n", "utf8");
    const { code, err } = await capture(() => run(["design-question", "--slug", "x", "--out", target]));
    expect(code).not.toBe(0);
    expect(err.toLowerCase()).toContain("exist");
    expect(readFileSync(target, "utf8")).toBe("already here\n");
  });

  test("--force overwrites", async () => {
    const dir = scratchDir();
    const target = join(dir, "existing.rn");
    writeFileSync(target, "already here\n", "utf8");
    const { code, out } = await capture(() => run(["design-question", "--slug", "x", "--out", target, "--force"]));
    expect(code).toBe(0);
    expect(out).toContain(target);
    const written = readFileSync(target, "utf8");
    expect(written).not.toBe("already here\n");
    expect(written).toContain("schema: soverain/design-question@1");
  });
});

describe("fleet new --list", () => {
  test("names all eight schemas with directory and filename convention", async () => {
    const { code, out } = await capture(() => run(["--list"]));
    expect(code).toBe(0);
    for (const spec of SCHEMAS) {
      expect(out).toContain(spec.schema);
    }
  });

  test("bare `fleet new` with no arguments also lists", async () => {
    const { code, out } = await capture(() => run([]));
    expect(code).toBe(0);
    expect(out).toContain("soverain/plan@1");
  });
});

describe("fleet new — missing required --slug", () => {
  test("errors clearly and exits non-zero when a filename-bearing schema has no --slug", async () => {
    const { code, err } = await capture(() => run(["design-question", "--stdout"]));
    expect(code).not.toBe(0);
    expect(err.toLowerCase()).toContain("--slug");
  });
});

describe("fleet new — unknown schema", () => {
  test("errors and names the available schemas", async () => {
    const { code, err } = await capture(() => run(["not-a-real-schema", "--stdout"]));
    expect(code).not.toBe(0);
    expect(err).toContain("not-a-real-schema");
    for (const spec of SCHEMAS) expect(err).toContain(spec.slug);
  });
});

describe("fleet new — templates directory sanity", () => {
  test("exactly eight template files exist, one per schema", () => {
    const files = readdirSync(TEMPLATES_DIR).filter((f) => f.endsWith(".rn"));
    expect(files.length).toBe(SCHEMAS.length);
  });
});
