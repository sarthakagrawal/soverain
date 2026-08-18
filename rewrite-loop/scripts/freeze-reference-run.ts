import { existsSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

import { ensureParent, git, repoRoot, sha256 } from "./lib.ts";

const root = repoRoot();
const runId = "reference-2026-08-18";
const refresh = process.argv.includes("--refresh");
const entries = [
  ["e676cf416ec68fc51e38f2c6ae70002cbc75d6c6", "rewrite-loop/iterations/01/venture-analysis.md"],
  ["48f0aa277b372affc27e629270408d18b5a0937d", "rewrite-loop/iterations/01/missionary-analysis.md"],
  ["3a2e8ad5f27ca0ae6cdefa93fbad0f9dc6a1d785", "rewrite-loop/iterations/01/synthesis.md"],
  ["54f55c53e2247e339666aa16bdd1a6f1ee7cc87c", "rewrite-loop/iterations/02/venture-analysis.md"],
  ["e5fe380a0a09bad215c04bf399c4cf723a91f447", "rewrite-loop/iterations/02/missionary-analysis.md"],
  ["c79f7cc84454bdca390a7ba2bd92f926f86606de", "rewrite-loop/iterations/02/synthesis.md"],
  ["75993d67efcc43f99213c2e01d9cb0a657384fac", "rewrite-loop/iterations/03/venture-analysis.md"],
  ["0c3ea067934a7b22854e19f9542c4e1a464dffb1", "rewrite-loop/iterations/03/missionary-analysis.md"],
  ["78b7de98540717c6d7b659c47a04e02d9b11b437", "rewrite-loop/iterations/03/synthesis.md"],
  ["5fb0585ae01a48edea042ab01469c3ef2c6c3480", "rewrite-loop/iterations/04/venture-analysis.md"],
  ["b31e190bd140302003b64f003a4689e052ea22b8", "rewrite-loop/iterations/04/missionary-analysis.md"],
  ["38da4e5f7203d2e080528802337595afd639329f", "rewrite-loop/iterations/04/synthesis.md"],
  ["bea24c81f16bf1f822ec4403183dbe9dc1403a94", "rewrite-loop/iterations/05/venture-analysis.md"],
  ["6be0de7518e0123cdf318730799ba3f3a604c994", "rewrite-loop/iterations/05/missionary-analysis.md"],
  ["a31d419ff76eb0c5e5f159081b5a885838ac4677", "rewrite-loop/iterations/05/synthesis.md"],
] as const;

const records = entries.map(([commit, source]) => {
  const target = source.replace("rewrite-loop/iterations", `rewrite-loop/runs/${runId}/iterations`);
  const absolute = resolve(root, target);
  if (existsSync(absolute) && !refresh) throw new Error(`refusing to overwrite frozen reference output: ${target}`);
  const content = git(root, "show", `${commit}:${source}`);
  ensureParent(absolute);
  writeFileSync(absolute, `${content}\n`);
  return { source, target, commit, sha256: sha256(`${content}\n`) };
});

const manifestPath = resolve(root, "rewrite-loop/runs", runId, "metadata", "publication-map.json");
writeFileSync(manifestPath, `${JSON.stringify({
  schema: "soverain/rewrite-publication-map@1",
  runId,
  frozenAt: new Date().toISOString(),
  purpose: "Freeze the canonical five-pass public outputs: preserved pre-amendment passes 1–2 and invocation-compliant corrected passes 3–5.",
  records,
}, null, 2)}\n`);
process.stdout.write(`${JSON.stringify({ ok: true, runId, outputs: records.length, manifest: "rewrite-loop/runs/reference-2026-08-18/metadata/publication-map.json" })}\n`);
