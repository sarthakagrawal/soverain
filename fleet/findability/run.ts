#!/usr/bin/env bun
import { mkdirSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, posix, resolve } from "node:path";
import { parseArgs } from "node:util";
import { FINDABILITY_KINDS, type FindabilityItem, type FindabilityKind, loadBank, verifyBankGroundTruth } from "./bank.ts";

// {<The default finder receives plan-mode permissions and the target checkout
// as its process directory; the prompt forbids writes, and the complete bank
// is validated before any finder is spawned. ^contract ^read-only>}
export type FinderModel = "haiku" | "sonnet";

export interface ItemResult {
  readonly id: string;
  readonly kind: FindabilityKind;
  readonly question: string;
  readonly answerPath: string;
  readonly answerAnchor: string;
  readonly returnedPath: string;
  readonly returnedAnchor: string;
  readonly exactHit: boolean;
  readonly nearHit: boolean;
  readonly anchorHit: boolean;
  readonly seconds: number;
  readonly stdoutBytes: number;
  readonly exitCode: number | null;
  readonly stderr: string;
}

export interface KindTotals {
  readonly items: number;
  readonly exactHits: number;
  readonly nearHits: number;
  readonly anchorHits: number;
  readonly exactRate: number;
  readonly nearRate: number;
  readonly anchorRate: number;
}

export interface BenchmarkResult {
  readonly schema: "soverain/findability-result@1";
  readonly model: FinderModel;
  readonly finder: string;
  readonly bank: string;
  readonly bankDigest: string;
  readonly worktree: string;
  readonly worktreeCommit: string;
  readonly startedAt: string;
  readonly finishedAt: string;
  readonly items: readonly ItemResult[];
  readonly totals: KindTotals & {
    readonly seconds: number;
    readonly stdoutBytes: number;
    readonly byKind: Readonly<Record<FindabilityKind, KindTotals>>;
  };
}

export interface BenchmarkOptions {
  readonly model: FinderModel;
  readonly bankPath: string;
  readonly worktree: string;
  readonly outPath: string;
  readonly limit?: number;
  readonly finderCommand?: string;
}

function returnedRepoPath(value: string): string | null {
  if (value.length === 0 || isAbsolute(value) || value.includes("\\")) return null;
  const normalized = posix.normalize(value.replace(/^\.\//, ""));
  if (normalized === "." || normalized.startsWith("../")) return null;
  return normalized;
}

export function renderFinderPrompt(item: FindabilityItem): string {
  return [
    `Question: ${item.question}`,
    "",
    "You are a read-only finder in this repository. You may read any repository file and must not write or modify anything.",
    "Answer with exactly two lines and nothing else.",
    "First line: exactly one repository-relative path to the file that answers the question.",
    "Second line: the exact opening words of the answering Renown sequence, or the exact answering line when the source is not a sequence.",
  ].join("\n");
}

export function scoreFinderOutput(item: FindabilityItem, stdout: string): Omit<ItemResult, "seconds" | "exitCode" | "stderr"> {
  const lines = stdout.replaceAll("\r", "").split("\n");
  const returnedPath = lines[0]?.trim() ?? "";
  const returnedAnchor = lines[1]?.trim() ?? "";
  const normalized = returnedRepoPath(returnedPath);
  const expectedParent = posix.dirname(item.answerPath);
  const exactHit = returnedPath === item.answerPath;
  const nearHit =
    !exactHit &&
    normalized !== null &&
    (normalized === expectedParent || posix.dirname(normalized) === expectedParent);
  return {
    id: item.id,
    kind: item.kind,
    question: item.question,
    answerPath: item.answerPath,
    answerAnchor: item.answerAnchor,
    returnedPath,
    returnedAnchor,
    exactHit,
    nearHit,
    anchorHit: returnedAnchor === item.answerAnchor,
    stdoutBytes: Buffer.byteLength(stdout),
  };
}

async function runFinder(
  item: FindabilityItem,
  model: FinderModel,
  worktree: string,
  bankPath: string,
  finderCommand: string | undefined,
): Promise<ItemResult> {
  const command = finderCommand === undefined
    ? ["claude", "-p", "--model", model, "--permission-mode", "plan"]
    : ["/bin/sh", "-c", finderCommand];
  const started = performance.now();
  try {
    const process = Bun.spawn(command, {
      cwd: worktree,
      env: {
        ...Bun.env,
        FINDABILITY_BANK: bankPath,
        FINDABILITY_WORKTREE: worktree,
        FINDABILITY_MODEL: model,
      },
      stdin: "pipe",
      stdout: "pipe",
      stderr: "pipe",
    });
    process.stdin.write(renderFinderPrompt(item));
    process.stdin.end();
    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(process.stdout).text(),
      new Response(process.stderr).text(),
      process.exited,
    ]);
    return {
      ...scoreFinderOutput(item, stdout),
      seconds: Number(((performance.now() - started) / 1000).toFixed(3)),
      exitCode,
      stderr,
    };
  } catch (error) {
    return {
      ...scoreFinderOutput(item, ""),
      seconds: Number(((performance.now() - started) / 1000).toFixed(3)),
      exitCode: null,
      stderr: error instanceof Error ? error.message : String(error),
    };
  }
}

function totalsFor(items: readonly ItemResult[]): KindTotals {
  const exactHits = items.filter((item) => item.exactHit).length;
  const nearHits = items.filter((item) => item.nearHit).length;
  const anchorHits = items.filter((item) => item.anchorHit).length;
  const count = items.length;
  return {
    items: count,
    exactHits,
    nearHits,
    anchorHits,
    exactRate: count === 0 ? 0 : exactHits / count,
    nearRate: count === 0 ? 0 : nearHits / count,
    anchorRate: count === 0 ? 0 : anchorHits / count,
  };
}

function gitCommit(worktree: string): string {
  const result = Bun.spawnSync(["git", "rev-parse", "HEAD"], { cwd: worktree, stdout: "pipe", stderr: "pipe" });
  if (result.exitCode !== 0) throw new Error(`cannot read worktree commit: ${result.stderr.toString().trim()}`);
  return result.stdout.toString().trim();
}

export async function runBenchmark(options: BenchmarkOptions): Promise<BenchmarkResult> {
  const bankPath = resolve(options.bankPath);
  const worktree = realpathSync(options.worktree);
  if (!statSync(worktree).isDirectory()) throw new Error(`worktree is not a directory: ${worktree}`);
  const bank = loadBank(bankPath);
  verifyBankGroundTruth(bank.items, worktree);
  const selected = options.limit === undefined ? bank.items : bank.items.slice(0, options.limit);
  const startedAt = new Date().toISOString();
  const results: ItemResult[] = [];
  for (const item of selected) {
    results.push(await runFinder(item, options.model, worktree, bankPath, options.finderCommand));
  }
  const baseTotals = totalsFor(results);
  const byKind = Object.fromEntries(
    FINDABILITY_KINDS.map((kind) => [kind, totalsFor(results.filter((item) => item.kind === kind))]),
  ) as Record<FindabilityKind, KindTotals>;
  const result: BenchmarkResult = {
    schema: "soverain/findability-result@1",
    model: options.model,
    finder: options.finderCommand ?? `claude -p --model ${options.model} --permission-mode plan`,
    bank: bankPath,
    bankDigest: bank.digest,
    worktree,
    worktreeCommit: gitCommit(worktree),
    startedAt,
    finishedAt: new Date().toISOString(),
    items: results,
    totals: {
      ...baseTotals,
      seconds: Number(results.reduce((sum, item) => sum + item.seconds, 0).toFixed(3)),
      stdoutBytes: results.reduce((sum, item) => sum + item.stdoutBytes, 0),
      byKind,
    },
  };
  const outPath = resolve(options.outPath);
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, `${JSON.stringify(result, null, 2)}\n`, "utf8");
  return result;
}

function positiveLimit(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const number = Number(value);
  if (!Number.isInteger(number) || number < 1) throw new Error("--limit must be a positive integer");
  return number;
}

function modelOf(value: string | undefined): FinderModel {
  if (value !== "haiku" && value !== "sonnet") throw new Error("--model must be haiku or sonnet");
  return value;
}

export async function run(argv: readonly string[]): Promise<number> {
  const parsed = parseArgs({
    args: [...argv],
    strict: true,
    options: {
      model: { type: "string" },
      bank: { type: "string" },
      worktree: { type: "string" },
      out: { type: "string" },
      limit: { type: "string" },
      finder: { type: "string" },
      help: { type: "boolean", default: false },
    },
  });
  if (parsed.values.help) {
    process.stdout.write("usage: bun run fleet/findability/run.ts --model haiku|sonnet --bank <path> --worktree <path> --out <path> [--limit N] [--finder <command>]\n");
    return 0;
  }
  try {
    if (parsed.values.bank === undefined || parsed.values.worktree === undefined || parsed.values.out === undefined) {
      throw new Error("--bank, --worktree, and --out are required");
    }
    const limit = positiveLimit(parsed.values.limit);
    const result = await runBenchmark({
      model: modelOf(parsed.values.model),
      bankPath: parsed.values.bank,
      worktree: parsed.values.worktree,
      outPath: parsed.values.out,
      ...(limit === undefined ? {} : { limit }),
      ...(parsed.values.finder === undefined ? {} : { finderCommand: parsed.values.finder }),
    });
    process.stdout.write(`wrote ${resolve(parsed.values.out)} items=${result.totals.items} exact=${result.totals.exactHits} near=${result.totals.nearHits} anchor=${result.totals.anchorHits}\n`);
    return 0;
  } catch (error) {
    process.stderr.write(`findability: ${error instanceof Error ? error.message : String(error)}\n`);
    return 2;
  }
}

if (import.meta.main) process.exitCode = await run(Bun.argv.slice(2));
