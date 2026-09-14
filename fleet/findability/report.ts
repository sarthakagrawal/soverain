#!/usr/bin/env bun
import { readFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { FINDABILITY_KINDS, type FindabilityKind } from "./bank.ts";
import type { BenchmarkResult, ItemResult } from "./run.ts";

// {<Rates are recomputed from item evidence instead of trusted from the result's
// summary, so a rendered comparison exposes the observations it actually reads.
// ^invariant ^report>}
interface Rates {
  readonly items: number;
  readonly exact: number;
  readonly near: number;
  readonly anchor: number;
}

function loadResult(path: string): BenchmarkResult {
  const value = JSON.parse(readFileSync(path, "utf8")) as Partial<BenchmarkResult>;
  if (value.schema !== "soverain/findability-result@1" || !Array.isArray(value.items) || typeof value.model !== "string") {
    throw new Error(`${path}: not a soverain/findability-result@1 document`);
  }
  return value as BenchmarkResult;
}

function rates(items: readonly ItemResult[]): Rates {
  return {
    items: items.length,
    exact: items.filter((item) => item.exactHit).length,
    near: items.filter((item) => item.nearHit).length,
    anchor: items.filter((item) => item.anchorHit).length,
  };
}

function rate(hits: number, items: number): string {
  return items === 0 ? "—" : `${((hits / items) * 100).toFixed(1)}%`;
}

function delta(a: Rates, b: Rates): string {
  if (a.items === 0 || b.items === 0) return "—";
  const points = (b.exact / b.items - a.exact / a.items) * 100;
  return `${points >= 0 ? "+" : ""}${points.toFixed(1)} pp`;
}

function escaped(value: string): string {
  return value.replaceAll("|", "\\|").replaceAll("\n", " ");
}

function table(first: BenchmarkResult, second: BenchmarkResult | undefined): string[] {
  const lines: string[] = [];
  if (second === undefined) {
    lines.push("| kind | items | exact hit rate | near hit rate | anchor hit rate |", "|---|---:|---:|---:|---:|");
    for (const kind of [...FINDABILITY_KINDS, "overall"] as const) {
      const values = rates(kind === "overall" ? first.items : first.items.filter((item) => item.kind === kind));
      lines.push(`| ${kind} | ${values.items} | ${rate(values.exact, values.items)} | ${rate(values.near, values.items)} | ${rate(values.anchor, values.items)} |`);
    }
    return lines;
  }
  lines.push(
    "| kind | items A/B | exact A | exact B | delta | near A/B | anchor A/B |",
    "|---|---:|---:|---:|---:|---:|---:|",
  );
  for (const kind of [...FINDABILITY_KINDS, "overall"] as const) {
    const a = rates(kind === "overall" ? first.items : first.items.filter((item) => item.kind === kind));
    const b = rates(kind === "overall" ? second.items : second.items.filter((item) => item.kind === kind));
    lines.push(
      `| ${kind} | ${a.items}/${b.items} | ${rate(a.exact, a.items)} | ${rate(b.exact, b.items)} | ${delta(a, b)} | ${rate(a.near, a.items)}/${rate(b.near, b.items)} | ${rate(a.anchor, a.items)}/${rate(b.anchor, b.items)} |`,
    );
  }
  return lines;
}

function misses(label: string, result: BenchmarkResult): string[] {
  const missed = result.items.filter((item) => !item.exactHit);
  const lines = [`## Misses — ${label}`];
  if (missed.length === 0) return [...lines, "", "None."];
  lines.push("", "| id | kind | expected | returned |", "|---|---|---|---|");
  for (const item of missed) {
    lines.push(`| ${escaped(item.id)} | ${item.kind} | ${escaped(item.answerPath)} | ${escaped(item.returnedPath || "(empty)")} |`);
  }
  return lines;
}

export function renderReport(first: BenchmarkResult, second?: BenchmarkResult): string {
  const firstLabel = `${first.model} (${basename(first.bank)})`;
  const lines = ["# Findability report", "", `A: ${firstLabel}`, ...(second === undefined ? [] : [`B: ${second.model} (${basename(second.bank)})`]), "", ...table(first, second), "", ...misses("A", first)];
  if (second !== undefined) lines.push("", ...misses("B", second));
  return `${lines.join("\n")}\n`;
}

export async function run(argv: readonly string[]): Promise<number> {
  if (argv.includes("--help") || argv.length === 0) {
    process.stdout.write("usage: bun run fleet/findability/report.ts <result-a.json> [result-b.json]\n");
    return argv.includes("--help") ? 0 : 2;
  }
  if (argv.length > 2) {
    process.stderr.write("findability report accepts one or two result files\n");
    return 2;
  }
  try {
    const first = loadResult(resolve(argv[0]!));
    const second = argv[1] === undefined ? undefined : loadResult(resolve(argv[1]));
    process.stdout.write(renderReport(first, second));
    return 0;
  } catch (error) {
    process.stderr.write(`findability report: ${error instanceof Error ? error.message : String(error)}\n`);
    return 2;
  }
}

if (import.meta.main) process.exitCode = await run(Bun.argv.slice(2));
