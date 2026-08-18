import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

import { git, repoRoot } from "./lib.ts";

const root = repoRoot();
const runId = process.argv.find((value) => value.startsWith("--run-id="))?.slice("--run-id=".length) ?? "reference-2026-08-18";
const read = (path: string): string | null => existsSync(resolve(root, path)) ? readFileSync(resolve(root, path), "utf8") : null;
const iterations = Array.from({ length: 5 }, (_, index) => {
  const number = String(index + 1).padStart(2, "0");
  const canonical = `rewrite-loop/iterations/${number}`;
  const run = `rewrite-loop/runs/${runId}/iterations/${number}`;
  const prefix = read(`${run}/synthesis.md`) === null ? canonical : run;
  return {
    number: index + 1,
    venture: read(`${prefix}/venture-analysis.md`),
    missionary: read(`${prefix}/missionary-analysis.md`),
    synthesis: read(`${prefix}/synthesis.md`),
  };
}).filter((entry) => entry.venture !== null || entry.missionary !== null || entry.synthesis !== null);

const payload = {
  schema: "soverain/rewrite-viewer@1",
  generatedAt: new Date().toISOString(),
  runId,
  repository: {
    branch: git(root, "branch", "--show-current"),
    head: git(root, "rev-parse", "HEAD"),
  },
  draft1: read("soverain-rewrite-draft-1.md"),
  final: read("soverain-rewrite-draft-2.md") ?? iterations.at(-1)?.synthesis ?? null,
  iterations,
  process: read("rewrite-loop/PROCESS.md"),
  rationale: read("rewrite-loop/design-rationale.md"),
  oracle: read(`rewrite-loop/runs/${runId}/reviews/oracle-meta-review.md`) ?? read("rewrite-loop/reviews/oracle-meta-review.md"),
  sober: read(`rewrite-loop/runs/${runId}/reviews/sober-review.md`) ?? read("rewrite-loop/reviews/sober-review.md"),
  rootAnalysis: read(`rewrite-loop/runs/${runId}/reviews/root-recursion-analysis.md`) ?? read("rewrite-loop/reviews/root-recursion-analysis.md"),
  manifest: read(`rewrite-loop/runs/${runId}/metadata/manifest.json`),
};

writeFileSync(resolve(root, "rewrite-loop/viewer/data.json"), `${JSON.stringify(payload, null, 2)}\n`);
writeFileSync(resolve(root, "rewrite-loop/viewer/data.js"), `window.SOVERAIN_REWRITE_DATA = ${JSON.stringify(payload)};\n`);
process.stdout.write(`${JSON.stringify({ ok: true, runId, iterations: iterations.length, output: "rewrite-loop/viewer/data.js" })}\n`);
