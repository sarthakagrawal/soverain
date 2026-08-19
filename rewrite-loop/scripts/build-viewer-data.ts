import { copyFileSync, existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

import { ensureParent, git, relativeTo, repoRoot } from "./lib.ts";

const root = repoRoot();
const runId = process.argv.find((value) => value.startsWith("--run-id="))?.slice("--run-id=".length) ?? "reference-2026-08-18";
const argument = (name: string, fallback: string): string => process.argv.find((value) => value.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const initialRelative = argument("initial", "soverain-rewrite-draft-1.md");
const finalRelative = argument("final", "soverain-rewrite-draft-2.md");
const outputDirectoryRelative = argument("output-dir", "rewrite-loop/viewer");
const presentationRelative = argument("presentation", "rewrite-loop/viewer/presentation.json");
const rationaleRelative = argument("rationale", "rewrite-loop/design-rationale.md");
for (const relative of [initialRelative, finalRelative, outputDirectoryRelative, presentationRelative, rationaleRelative]) relativeTo(root, resolve(root, relative));
const outputDirectory = resolve(root, outputDirectoryRelative);
const templateDirectory = resolve(root, "rewrite-loop/viewer");
ensureParent(resolve(outputDirectory, "data.json"));
if (outputDirectory !== templateDirectory) {
  for (const name of ["index.html", "styles.css", "app.js"]) copyFileSync(resolve(templateDirectory, name), resolve(outputDirectory, name));
}
const read = (path: string): string | null => existsSync(resolve(root, path)) ? readFileSync(resolve(root, path), "utf8") : null;
const runIterationRoot = resolve(root, "rewrite-loop/runs", runId, "iterations");
const numbers = existsSync(runIterationRoot)
  ? readdirSync(runIterationRoot).filter((name) => /^\d+$/.test(name)).sort()
  : Array.from({ length: 5 }, (_, index) => String(index + 1).padStart(2, "0"));
const iterations = numbers.map((number) => {
  const canonical = `rewrite-loop/iterations/${number}`;
  const run = `rewrite-loop/runs/${runId}/iterations/${number}`;
  const prefix = read(`${run}/synthesis.md`) === null ? canonical : run;
  return {
    number: Number.parseInt(number, 10),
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
  presentation: JSON.parse(readFileSync(resolve(root, presentationRelative), "utf8")),
  draft1: read(initialRelative),
  final: read(finalRelative) ?? iterations.at(-1)?.synthesis ?? null,
  iterations,
  process: read("rewrite-loop/PROCESS.md"),
  rationale: read(rationaleRelative),
  oracle: read(`rewrite-loop/runs/${runId}/reviews/oracle-meta-review.md`) ?? read("rewrite-loop/reviews/oracle-meta-review.md"),
  sober: read(`rewrite-loop/runs/${runId}/reviews/sober-review.md`) ?? read("rewrite-loop/reviews/sober-review.md"),
  rootAnalysis: read(`rewrite-loop/runs/${runId}/reviews/root-recursion-analysis.md`) ?? read("rewrite-loop/reviews/root-recursion-analysis.md"),
  manifest: read(`rewrite-loop/runs/${runId}/metadata/manifest.json`),
};

writeFileSync(resolve(outputDirectory, "data.json"), `${JSON.stringify(payload, null, 2)}\n`);
writeFileSync(resolve(outputDirectory, "data.js"), `window.SOVERAIN_REWRITE_DATA = ${JSON.stringify(payload)};\n`);
process.stdout.write(`${JSON.stringify({ ok: true, runId, iterations: iterations.length, output: `${outputDirectoryRelative}/data.js` })}\n`);
