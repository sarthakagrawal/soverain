/**
 * {<`retrieval-report` — the offline reader over the telemetry ledger. It never
 * touches the search hot path; it answers the two standing questions from
 * accumulated events: what is each lane finding, and how useful is it. Emits a
 * committed summary at `fleet/reports/dogfood/retrieval.json` (the dashboard
 * feed) and prints a human digest. ^decision ^contract>}
 *
 * CLI: `bun run retrieval-report`
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

import { ledgerPath, readRetrievalEvents, summarizeRetrieval } from "./telemetry.ts";

const REPORT_PATH = "fleet/reports/dogfood/retrieval.json";

export async function runCli(
  _argv: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
): Promise<number> {
  const path = ledgerPath(env);
  const events = readRetrievalEvents(path);
  const summary = summarizeRetrieval(events, () =>
    new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
  );

  mkdirSync(dirname(REPORT_PATH), { recursive: true });
  writeFileSync(REPORT_PATH, `${JSON.stringify(summary, null, 2)}\n`, "utf8");

  const u = summary.usefulness;
  const digest = [
    `retrieval telemetry — ${summary.totalQueries} queries (${summary.attributedQueries} task-attributed)`,
    `  structured surfaced a file grep missed: ${Math.round(u.structuredAddedValueRate * 100)}% of queries`,
    `  grep surfaced a file structured missed: ${Math.round(u.grepAddedValueRate * 100)}% of queries`,
    `  both agreed exactly: ${Math.round(u.agreedExactlyRate * 100)}%   median overlap: ${u.medianOverlap}`,
    `  mean latency — grep ${summary.meanLatencyMs.grep}ms, structured ${summary.meanLatencyMs.structured}ms`,
    `  wrote ${REPORT_PATH}`,
  ];
  process.stdout.write(`${digest.join("\n")}\n`);
  return 0;
}

if (import.meta.main) {
  runCli(process.argv.slice(2), process.env).then(
    (code) => {
      process.exitCode = code;
    },
    (error: unknown) => {
      process.stderr.write(
        `retrieval-report: ${error instanceof Error ? error.message : String(error)}\n`,
      );
      process.exitCode = 1;
    },
  );
}
