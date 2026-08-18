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
  ["c1c7fa9a43656c4ac71fcd8069e697a890c55a2d", "rewrite-loop/iterations/03/venture-analysis.md"],
  ["508cbbe86e5d98be1bda200c3af67036c52d9877", "rewrite-loop/iterations/03/missionary-analysis.md"],
  ["4416e002de5d6e6504b5f8c2d68fbb1254b3cd83", "rewrite-loop/iterations/03/synthesis.md"],
  ["ddd724076b8ff6db6cf6f7ffa4605055bd6bcfbf", "rewrite-loop/iterations/04/venture-analysis.md"],
  ["371c8ad98b02dc0f0d8b022902bb56ebbe3deccb", "rewrite-loop/iterations/04/missionary-analysis.md"],
  ["e14718123895ed9a68e2120f7f1b66a15746b4f1", "rewrite-loop/iterations/04/synthesis.md"],
  ["35a0937d42959ec9a262c2124b5e81dc1315a0e4", "rewrite-loop/iterations/05/venture-analysis.md"],
  ["9b20117bd3180f787202ca85102405744a989216", "rewrite-loop/iterations/05/missionary-analysis.md"],
  ["0879e3945ed47b6628e593bf3058b95f5e2c68ac", "rewrite-loop/iterations/05/synthesis.md"],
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
  purpose: "Freeze the canonical five-pass Learn Haven/Soverain outputs requested by the user; later unrelated product-boundary revisions are preserved separately but excluded.",
  records,
}, null, 2)}\n`);
process.stdout.write(`${JSON.stringify({ ok: true, runId, outputs: records.length, manifest: "rewrite-loop/runs/reference-2026-08-18/metadata/publication-map.json" })}\n`);
