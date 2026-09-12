// R7 review evidence, Claude Opus 5, 2026-09-10.
// Shows that cacheFileName is not injective: two distinct manifest ids share one
// cache file, so a url-only source reads bytes written for a different source and
// a quotation attests against a source that is not the one it names.
// Confined to a temporary directory this probe creates and removes.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { attestCorpus, cachePathFor } from "../../../engineering/x10-quote-attestation/packages/dialectic-core/src/attest.ts";

const run = mkdtempSync(join(import.meta.dir, "collision-run-"));
try {
  const root = join(run, "corpus");
  mkdirSync(root, { recursive: true });
  writeFileSync(
    join(root, "claim.rn"),
    ['#!renown/1.1', '# claim', '', '{<"BYTES OF A" ^quote(author) ^verbatim ^source(YSBi)>}', ''].join("\n"),
    "utf8",
  );
  const manifest = join(root, "manifest.json");
  writeFileSync(
    manifest,
    JSON.stringify({
      schema: "dialectic/source-manifest@1",
      sources: {
        "a b": { url: "https://example.test/a-space-b", text: "BYTES OF A" },
        "YSBi": { url: "https://example.test/ysbi" },
      },
    }),
    "utf8",
  );

  const result = attestCorpus(root, manifest);
  const cacheRoot = join(root, ".dialectic", "sources");
  console.log(JSON.stringify({
    clause: "cacheFileName-is-not-injective",
    cacheFileForSpacedId: cachePathFor(root, "a b"),
    cacheFileForBase64Id: cachePathFor(root, "YSBi"),
    sameFile: cachePathFor(root, "a b") === cachePathFor(root, "YSBi"),
    cacheEntries: readdirSync(cacheRoot).sort(),
    cacheBytes: readFileSync(join(cacheRoot, "YSBi.txt"), "utf8"),
    sources: result.sources.map((s) => ({ id: s.id, url: s.url, cache: s.cache, available: s.available })),
    findings: result.findings.map((f) => ({ line: f.line, source: f.source, status: f.status })),
    ok: result.ok,
    DD010: result.counts.DD010,
  }, null, 2));
} finally {
  rmSync(run, { recursive: true, force: true });
}
