import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { runBenchmark } from "../run.ts";

const root = resolve(import.meta.dir, "../../..");
const scratch = mkdtempSync(join(tmpdir(), "findability-runner-"));

afterAll(() => rmSync(scratch, { recursive: true, force: true }));

describe("findability runner", () => {
  test("scores exact, near, and miss responses from a command finder", async () => {
    const outPath = join(scratch, "result.json");
    const result = await runBenchmark({
      model: "haiku",
      bankPath: resolve(import.meta.dir, "fixtures/three-items.rn"),
      worktree: root,
      outPath,
      finderCommand: resolve(import.meta.dir, "fixtures/scoring-finder.sh"),
    });
    expect(result.items.map(({ exactHit, nearHit, anchorHit }) => ({ exactHit, nearHit, anchorHit }))).toEqual([
      { exactHit: true, nearHit: false, anchorHit: true },
      { exactHit: false, nearHit: true, anchorHit: true },
      { exactHit: false, nearHit: false, anchorHit: false },
    ]);
    expect(result.totals).toMatchObject({ items: 3, exactHits: 1, nearHits: 1, anchorHits: 2 });
    expect(JSON.parse(readFileSync(outPath, "utf8")).bankDigest).toHaveLength(64);
  });
});
