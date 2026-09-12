import { expect, mock, test } from "bun:test";
import * as actualFs from "node:fs";
import { join } from "node:path";

test("a parent swap at temporary open can redirect cache bytes", async () => {
  const originalOpenSync = actualFs.openSync;
  const run = actualFs.mkdtempSync(join(import.meta.dir, "symlink-race-run-"));
  const corpus = join(run, "corpus");
  const manifest = join(run, "manifest.json");
  const outside = join(run, "outside");
  const cacheRoot = join(corpus, ".dialectic", "sources");
  const heldCacheRoot = join(corpus, ".dialectic", "sources-held");
  actualFs.mkdirSync(corpus, { recursive: true });
  actualFs.mkdirSync(outside, { recursive: true });
  actualFs.writeFileSync(join(corpus, "fixture.rn"), "#!renown/1.1\n# fixture\n\n{<fixture>}\n", "utf8");
  actualFs.writeFileSync(
    manifest,
    JSON.stringify({
      schema: "dialectic/source-manifest@1",
      sources: { "source-one": { url: "https://example.test/source-one", text: "redirected bytes" } },
    }),
    "utf8",
  );

  let swapped = false;
  mock.module("node:fs", () => ({
    ...actualFs,
    openSync(target: actualFs.PathLike, flags: string | number, mode?: actualFs.Mode): number {
      if (!swapped && String(target).includes(".tmp-")) {
        actualFs.renameSync(cacheRoot, heldCacheRoot);
        actualFs.symlinkSync(outside, cacheRoot, "dir");
        swapped = true;
      }
      return originalOpenSync(target, flags, mode);
    },
  }));

  try {
    const moduleUrl = new URL(
      "../../../engineering/x10-quote-attestation/packages/dialectic-core/src/attest.ts?symlink-race",
      import.meta.url,
    ).href;
    const { attestCorpus } = await import(moduleUrl);
    const result = attestCorpus(corpus, manifest);
    const outsideDestination = join(outside, "source-one.txt");
    const observed = {
      swapped,
      resultOk: result.ok,
      outsideDestination,
      outsideDestinationExists: actualFs.existsSync(outsideDestination),
      outsideBytes: actualFs.readFileSync(outsideDestination, "utf8"),
      heldCacheEntries: actualFs.readdirSync(heldCacheRoot).sort(),
    };
    process.stdout.write("SYMLINK_RACE_PROBE " + JSON.stringify(observed) + "\n");
    expect(observed.swapped).toBe(true);
    expect(observed.resultOk).toBe(true);
    expect(observed.outsideDestinationExists).toBe(true);
    expect(observed.outsideBytes).toBe("redirected bytes");
    expect(observed.heldCacheEntries).toEqual([]);
  } finally {
    mock.restore();
    actualFs.rmSync(run, { recursive: true, force: true });
  }
});
