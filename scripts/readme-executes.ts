#!/usr/bin/env bun
/**
 * scripts/readme-executes.ts — Track G of
 * plans/PLAN_portrait-one-shot_20260902.rn: does the README's own code
 * execute? README.md's front page promises "Renown compiles faithfully or
 * fails loudly with a location. There is no third outcome" (README.md:430).
 * This script generalizes that promise's spirit to every fenced block on the
 * page and measures it, rather than asserting it.
 *
 * {<Method: parse every fenced block (ordinal, info string, sha256 digest,
 * line). `typescript`/`TypeScript` blocks are typechecked with a REAL
 * `bunx tsc --noEmit`, through a generated tsconfig that maps the README's
 * own bare imports (`harkness`, `writ`, `renown`, `sprint`) onto the real
 * package entry points that exist on this tree, and deliberately leaves
 * `memore`, `sva`, `soverain`, `writ/desks`, and `renown/tags` unmapped —
 * they are per-user codegen namespaces or packages this tree does not ship,
 * so "Cannot find module" is the honest result, not a bug in this tool.
 * `renown` blocks run the real `packages/renown-index/src/cli.ts check`.
 * `bash` blocks are classified (leading command, `sudo` presence) and NEVER
 * executed — some carry `sudo soverain`, and this script has no business
 * running privileged commands from a doc scan. ^decision ^method ^why>}
 *
 * {<Why one `tsc` invocation, not one per block: each block is written to its
 * own `block-<ordinal>.ts` file with a trailing `export {};` forcing module
 * scope, so top-level names that collide across blocks (`Reviewer`,
 * `Builder`, ...) never clash — verified empirically before landing this
 * (any two blocks sharing an identifier are still checked independently).
 * One invocation covering every block is an order of magnitude faster than
 * one cold `bunx tsc` per block, and this script is meant to be run often
 * (every README edit) as well as from `fleet third-outcomes`. Diagnostics
 * are attributed back to a block by its `block-<ordinal>.ts` filename in
 * tsc's own `--pretty false` output. ^decision ^performance ^why>}
 *
 * {<Determinism: this file's output (`readme-executes.report.json`) carries
 * no wall-clock field. Two runs against the same README.md content and the
 * same tree produce byte-identical JSON — `readmeDigest` is how a reader
 * notices the report is stale against a since-edited README, not a
 * timestamp. Per plan §1's provenance rule for generated output. ^invariant
 * ^byte-identical>}
 *
 * {<Hazard, recorded not hidden: the report this script writes is a
 * checked-in snapshot. `fleet third-outcomes`' probe for "README code that
 * does not compile" reads that file rather than re-running this script, per
 * the plan's own Track G text ("read from scripts/readme-executes.report.json").
 * That means the snapshot can go stale the moment README.md changes again;
 * re-run `bun run scripts/readme-executes.ts` after any README edit before
 * trusting the census. A future improvement could have the probe invoke
 * `analyzeReadme` in-process instead of reading a file, trading the
 * plan-specified file contract for freshness. ^hazard ^owed>}
 *
 * Pure core (`parseReadmeBlocks`, `classifyKind`, `extractImportSpecifiers`,
 * `hasSudo`, `leadingCommand`, `buildGeneratedTsconfig`, `buildReport`,
 * `renderReportJson`), IO shell (`typecheckTypescriptBlocks`,
 * `checkRenownBlocks`, `analyzeReadme`, `main`).
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// ─── Repo root (independent of fleet/src/util.ts — scripts/ stands alone,
// same convention as scripts/renown-adoption-scan.ts) ──────────────────────

export const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

// ─── Shapes ─────────────────────────────────────────────────────────────────

export type BlockKind = "bash" | "typescript" | "renown" | "other";
export type BlockStatus = "pass" | "fail" | "not-executed";

export interface ParsedBlock {
  readonly ordinal: number;
  readonly line: number;
  readonly infoString: string;
  readonly kind: BlockKind;
  readonly digest: string;
  readonly content: string;
}

export interface CheckResult {
  readonly status: "pass" | "fail";
  readonly diagnostics: readonly string[];
}

export interface BlockReport {
  readonly ordinal: number;
  readonly line: number;
  readonly infoString: string;
  readonly kind: BlockKind;
  readonly digest: string;
  readonly status: BlockStatus;
  readonly hasSudo?: boolean;
  readonly leadingCommand?: string | null;
  readonly imports?: readonly string[];
  readonly diagnostics?: readonly string[];
}

export interface ReadmeExecutesReport {
  readonly schema: "readme-executes/1";
  readonly readmePath: string;
  readonly readmeDigest: string;
  readonly totalBlocks: number;
  readonly counts: {
    readonly bash: number;
    readonly typescript: number;
    readonly renown: number;
    readonly other: number;
  };
  readonly execution: {
    readonly executed: number;
    readonly notExecuted: number;
    readonly pass: number;
    readonly fail: number;
  };
  readonly blocks: readonly BlockReport[];
}

// ─── sha256 (independent copy — see fleet/src/util.ts's sha256 for the fleet-side twin) ─

export function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

// ─── Pure parsing ───────────────────────────────────────────────────────────

const FENCE_OPEN = /^```(.*)$/;
const FENCE_CLOSE = /^```\s*$/;

/**
 * Fenced-block scanner over Markdown source. A fence is a line that is
 * exactly three backticks at column zero (README.md's own convention,
 * verified against all 50 of its blocks); the line after the backticks is
 * the raw info string, kept verbatim (trailing spaces and all — the README
 * has both `bash` and `bash ` today, and `TypeScript`/`typescript` both
 * occur, which is itself worth recording rather than normalizing away).
 */
export function parseReadmeBlocks(source: string): readonly ParsedBlock[] {
  const lines = source.split("\n");
  const blocks: ParsedBlock[] = [];
  let ordinal = 0;
  let openLine = -1;
  let infoString: string | null = null;
  let buffer: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] as string;
    if (infoString === null) {
      const open = FENCE_OPEN.exec(line);
      if (open) {
        infoString = (open[1] ?? "").replace(/\r$/, "");
        openLine = i + 1; // 1-based
        buffer = [];
      }
      continue;
    }
    if (FENCE_CLOSE.test(line)) {
      ordinal += 1;
      const content = buffer.join("\n");
      blocks.push({
        ordinal,
        line: openLine,
        infoString,
        kind: classifyKind(infoString),
        digest: sha256(content),
        content,
      });
      infoString = null;
      buffer = [];
      continue;
    }
    buffer.push(line);
  }
  return blocks;
}

export function classifyKind(infoString: string): BlockKind {
  const trimmed = infoString.trim().toLowerCase();
  if (trimmed === "bash") return "bash";
  if (trimmed === "typescript") return "typescript";
  if (trimmed === "renown") return "renown";
  return "other";
}

const IMPORT_PATTERN =
  /import\s+(?:type\s+)?[\s\S]*?\bfrom\s+["']([^"']+)["']|import\s+["']([^"']+)["']/g;

export function extractImportSpecifiers(tsSource: string): readonly string[] {
  const specifiers: string[] = [];
  for (const match of tsSource.matchAll(IMPORT_PATTERN)) {
    const specifier = match[1] ?? match[2];
    if (specifier !== undefined) specifiers.push(specifier);
  }
  return specifiers;
}

export function hasSudo(bashSource: string): boolean {
  return /(^|\s)sudo(\s|$)/m.test(bashSource);
}

/** First non-blank, non-comment token on the first non-blank, non-comment line — the "classification" the plan asks for, kept deliberately simple. */
export function leadingCommand(bashSource: string): string | null {
  for (const rawLine of bashSource.split("\n")) {
    const line = rawLine.trim();
    if (line.length === 0 || line.startsWith("#")) continue;
    const token = line.split(/\s+/)[0];
    return token ?? null;
  }
  return null;
}

// ─── The package map: README bare imports this tree can actually resolve ──

/**
 * {<Deliberately partial. `harkness`/`writ`/`renown`/`sprint` map onto the
 * real package entry points (`packages/<name>-core/src/index.ts`) so a
 * failure means the CODE is wrong, not that this tool forgot the package.
 * `memore` (no package at all on this branch), `sva` and `soverain` (never
 * shipped as packages — the README itself describes them as a per-user
 * settings folder and an umbrella name, not an installable module), and the
 * codegen subpaths `writ/desks`/`renown/tags` (generated per-user library,
 * never a static file in this tree) are left OUT on purpose: "Cannot find
 * module" is the honest, reproducible finding for all five, not a mapping
 * bug. `arktype` needs no entry here — the temp dir's symlinked
 * `node_modules` resolves it exactly the way this repo already does.
 * ^decision ^why>}
 */
export function packageMap(repoRoot: string): Readonly<Record<string, string>> {
  return {
    harkness: join(repoRoot, "packages/harkness-core/src/index.ts"),
    writ: join(repoRoot, "packages/writ-core/src/index.ts"),
    renown: join(repoRoot, "packages/renown-core/src/index.ts"),
    sprint: join(repoRoot, "packages/sprint-core/src/index.ts"),
  };
}

export function buildGeneratedTsconfig(
  repoRoot: string,
  blockFiles: readonly string[],
): Record<string, unknown> {
  const map = packageMap(repoRoot);
  const paths: Record<string, readonly string[]> = {};
  for (const [specifier, path] of Object.entries(map)) paths[specifier] = [path];
  return {
    extends: join(repoRoot, "tsconfig.base.json"),
    compilerOptions: {
      allowImportingTsExtensions: true,
      composite: false,
      declaration: false,
      declarationMap: false,
      sourceMap: false,
      noEmit: true,
      types: ["node", "bun"],
      baseUrl: ".",
      paths,
    },
    files: blockFiles,
  };
}

// ─── IO: typecheck every `typescript`-kind block in one `tsc` pass ─────────

const TS_DIAGNOSTIC = /^block-(\d+)\.ts\(\d+,\d+\): (?:error|warning) (TS\d+): (.*)$/;

export function typecheckTypescriptBlocks(
  blocks: readonly ParsedBlock[],
  repoRoot: string,
): ReadonlyMap<number, CheckResult> {
  const tsBlocks = blocks.filter((b) => b.kind === "typescript");
  const results = new Map<number, CheckResult>();
  for (const block of tsBlocks) results.set(block.ordinal, { status: "pass", diagnostics: [] });
  if (tsBlocks.length === 0) return results;

  const tempDir = mkdtempSync(join(tmpdir(), "readme-executes-ts-"));
  try {
    symlinkSync(join(repoRoot, "node_modules"), join(tempDir, "node_modules"), "dir");
    writeFileSync(join(tempDir, "package.json"), `${JSON.stringify({ type: "module" })}\n`);
    const files = tsBlocks.map((b) => `block-${b.ordinal}.ts`);
    for (const block of tsBlocks) {
      writeFileSync(join(tempDir, `block-${block.ordinal}.ts`), `${block.content}\nexport {};\n`);
    }
    writeFileSync(
      join(tempDir, "tsconfig.json"),
      `${JSON.stringify(buildGeneratedTsconfig(repoRoot, files), null, 2)}\n`,
    );

    const proc = spawnSync("bunx", ["tsc", "--noEmit", "-p", "tsconfig.json", "--pretty", "false"], {
      cwd: tempDir,
      encoding: "utf8",
      timeout: 180_000,
    });

    if (proc.error || proc.status === null) {
      const detail = proc.error ? proc.error.message : "tsc timed out";
      for (const block of tsBlocks) {
        results.set(block.ordinal, { status: "fail", diagnostics: [`tsc invocation failed: ${detail}`] });
      }
      return results;
    }

    const byOrdinal = new Map<number, string[]>();
    const stdout = proc.stdout ?? "";
    let currentOrdinal: number | null = null;
    for (const rawLine of stdout.split("\n")) {
      const line = rawLine.replace(/\r$/, "");
      if (line.length === 0) continue;
      const match = TS_DIAGNOSTIC.exec(line);
      if (match) {
        const ordinal = Number(match[1]);
        currentOrdinal = ordinal;
        const list = byOrdinal.get(ordinal) ?? [];
        list.push(`${match[2]}: ${match[3]}`);
        byOrdinal.set(ordinal, list);
        continue;
      }
      // Continuation of a wrapped diagnostic message.
      if (currentOrdinal !== null) {
        const list = byOrdinal.get(currentOrdinal);
        if (list && list.length > 0) list[list.length - 1] = `${list[list.length - 1]} ${line.trim()}`;
      }
    }

    for (const block of tsBlocks) {
      const diagnostics = byOrdinal.get(block.ordinal) ?? [];
      results.set(block.ordinal, {
        status: diagnostics.length === 0 ? "pass" : "fail",
        diagnostics,
      });
    }
    return results;
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
}

// ─── IO: run the real renown-index `check` over every `renown`-kind block ──

export function checkRenownBlocks(
  blocks: readonly ParsedBlock[],
  repoRoot: string,
): ReadonlyMap<number, CheckResult> {
  const renownBlocks = blocks.filter((b) => b.kind === "renown");
  const results = new Map<number, CheckResult>();
  if (renownBlocks.length === 0) return results;

  const tempDir = mkdtempSync(join(tmpdir(), "readme-executes-rn-"));
  const cli = join(repoRoot, "packages/renown-index/src/cli.ts");
  try {
    for (const block of renownBlocks) {
      const file = join(tempDir, `block-${block.ordinal}.rn`);
      writeFileSync(file, block.content.endsWith("\n") ? block.content : `${block.content}\n`);
      const proc = spawnSync("bun", ["run", cli, "check", file, "--profile", "markdown", "--json"], {
        cwd: repoRoot,
        encoding: "utf8",
        timeout: 30_000,
      });
      if (proc.error || proc.status === null) {
        results.set(block.ordinal, {
          status: "fail",
          diagnostics: [`renown check invocation failed: ${proc.error ? proc.error.message : "timed out"}`],
        });
        continue;
      }
      const stdout = (proc.stdout ?? "").trim();
      try {
        const parsed = JSON.parse(stdout) as {
          ok: boolean;
          diagnostics: readonly { code: string; severity: string; message: string }[];
        };
        results.set(block.ordinal, {
          status: parsed.ok ? "pass" : "fail",
          diagnostics: parsed.diagnostics.map((d) => `${d.code} [${d.severity}]: ${d.message}`),
        });
      } catch {
        results.set(block.ordinal, {
          status: "fail",
          diagnostics: [`renown check produced unparseable output: ${stdout.slice(0, 300)}`],
        });
      }
    }
    return results;
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
}

// ─── Pure aggregation ───────────────────────────────────────────────────────

export function buildReport(
  readmePath: string,
  readmeSource: string,
  blocks: readonly ParsedBlock[],
  tsResults: ReadonlyMap<number, CheckResult>,
  renownResults: ReadonlyMap<number, CheckResult>,
): ReadmeExecutesReport {
  const blockReports: BlockReport[] = blocks.map((block) => {
    if (block.kind === "bash") {
      return {
        ordinal: block.ordinal,
        line: block.line,
        infoString: block.infoString,
        kind: block.kind,
        digest: block.digest,
        status: "not-executed",
        hasSudo: hasSudo(block.content),
        leadingCommand: leadingCommand(block.content),
      };
    }
    if (block.kind === "typescript") {
      const result = tsResults.get(block.ordinal);
      return {
        ordinal: block.ordinal,
        line: block.line,
        infoString: block.infoString,
        kind: block.kind,
        digest: block.digest,
        status: result?.status ?? "fail",
        imports: extractImportSpecifiers(block.content),
        diagnostics: result?.diagnostics ?? ["no tsc result recorded for this block"],
      };
    }
    if (block.kind === "renown") {
      const result = renownResults.get(block.ordinal);
      return {
        ordinal: block.ordinal,
        line: block.line,
        infoString: block.infoString,
        kind: block.kind,
        digest: block.digest,
        status: result?.status ?? "fail",
        diagnostics: result?.diagnostics ?? ["no renown check result recorded for this block"],
      };
    }
    return {
      ordinal: block.ordinal,
      line: block.line,
      infoString: block.infoString,
      kind: block.kind,
      digest: block.digest,
      status: "not-executed",
    };
  });

  const counts = {
    bash: blocks.filter((b) => b.kind === "bash").length,
    typescript: blocks.filter((b) => b.kind === "typescript").length,
    renown: blocks.filter((b) => b.kind === "renown").length,
    other: blocks.filter((b) => b.kind === "other").length,
  };
  const executed = blockReports.filter((b) => b.status !== "not-executed").length;
  const pass = blockReports.filter((b) => b.status === "pass").length;
  const fail = blockReports.filter((b) => b.status === "fail").length;

  return {
    schema: "readme-executes/1",
    readmePath,
    readmeDigest: sha256(readmeSource),
    totalBlocks: blocks.length,
    counts,
    execution: {
      executed,
      notExecuted: blocks.length - executed,
      pass,
      fail,
    },
    blocks: blockReports,
  };
}

export function renderReportJson(report: ReadmeExecutesReport): string {
  return `${JSON.stringify(report, null, 2)}\n`;
}

// ─── IO orchestration ───────────────────────────────────────────────────────

export function analyzeReadme(repoRoot: string, readmeRelPath = "README.md"): ReadmeExecutesReport {
  const readmePath = join(repoRoot, readmeRelPath);
  const source = readFileSync(readmePath, "utf8");
  const blocks = parseReadmeBlocks(source);
  const tsResults = typecheckTypescriptBlocks(blocks, repoRoot);
  const renownResults = checkRenownBlocks(blocks, repoRoot);
  return buildReport(readmeRelPath, source, blocks, tsResults, renownResults);
}

function main(): void {
  if (!existsSync(join(REPO_ROOT, "README.md"))) throw new Error(`README.md not found under ${REPO_ROOT}`);
  const report = analyzeReadme(REPO_ROOT);
  const outPath = join(REPO_ROOT, "scripts", "readme-executes.report.json");
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, renderReportJson(report));
  process.stdout.write(
    `readme-executes: ${report.totalBlocks} fenced blocks (${report.counts.bash} bash, ` +
      `${report.counts.typescript} typescript, ${report.counts.renown} renown, ${report.counts.other} other); ` +
      `${report.execution.pass}/${report.execution.executed} executable blocks pass today, ` +
      `${report.execution.fail} fail, ${report.execution.notExecuted} never executed by design.\n`,
  );
}

if (import.meta.main) main();
