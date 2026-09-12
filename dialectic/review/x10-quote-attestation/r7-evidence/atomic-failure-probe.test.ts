import { expect, mock, test } from "bun:test";
import * as actualFs from "node:fs";
import { join } from "node:path";

test("a rename failure exposes no trusted partial cache file", async () => {
  const run = actualFs.mkdtempSync(join(import.meta.dir, "atomic-failure-run-"));
  const corpus = join(run, "corpus");
  const manifest = join(run, "manifest.json");
  actualFs.mkdirSync(corpus, { recursive: true });
  actualFs.writeFileSync(join(corpus, "fixture.rn"), "#!renown/1.1\n# fixture\n\n{<fixture>}\n", "utf8");
  actualFs.writeFileSync(
    manifest,
    JSON.stringify({
      schema: "dialectic/source-manifest@1",
      sources: { "source-one": { url: "https://example.test/source-one", text: "replacement bytes" } },
    }),
    "utf8",
  );

  const destination = join(corpus, ".dialectic", "sources", "source-one.txt");
  let injected = false;
  mock.module("node:fs", () => ({
    ...actualFs,
    renameSync(source: actualFs.PathLike, target: actualFs.PathLike): void {
      if (!injected && String(source).includes(".tmp-") && String(target) === destination) {
        injected = true;
        const failure = new Error("injected rename failure") as NodeJS.ErrnoException;
        failure.code = "EIO";
        throw failure;
      }
      actualFs.renameSync(source, target);
    },
  }));

  try {
    const moduleUrl = new URL(
      "../../../engineering/x10-quote-attestation/packages/dialectic-core/src/attest.ts?atomic-failure",
      import.meta.url,
    ).href;
    const { attestCorpus } = await import(moduleUrl);
    let error: string | null = null;
    try {
      attestCorpus(corpus, manifest);
    } catch (caught) {
      error = caught instanceof Error ? caught.message : String(caught);
    }
    const cacheRoot = join(corpus, ".dialectic", "sources");
    const cacheEntries = actualFs.readdirSync(cacheRoot).sort();
    const observed = {
      injected,
      error,
      trustedDestinationExists: actualFs.existsSync(destination),
      cacheEntries,
    };
    process.stdout.write("ATOMIC_FAILURE_PROBE " + JSON.stringify(observed) + "\n");
    expect(observed.injected).toBe(true);
    expect(observed.error).toContain("injected rename failure");
    expect(observed.trustedDestinationExists).toBe(false);
    expect(observed.cacheEntries).toEqual([]);
  } finally {
    mock.restore();
    actualFs.rmSync(run, { recursive: true, force: true });
  }
});
