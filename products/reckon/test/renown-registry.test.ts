import { afterEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { indexCorpus, openIndex } from "@soverain/renown-index";

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) {
    chmodSync(root, 0o700);
    for (const name of readdirSync(root)) chmodSync(join(root, name), 0o600);
    rmSync(root, { recursive: true, force: true });
  }
});

describe("Reckon Renown registry", () => {
  test("indexes a read-only corpus into an explicit external database", () => {
    const corpus = mkdtempSync(join(tmpdir(), "reckon-readonly-corpus-"));
    const state = mkdtempSync(join(tmpdir(), "reckon-index-state-"));
    roots.push(corpus, state);
    const registry = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "renown-registry.json"), "utf8");
    writeFileSync(join(corpus, "renown-registry.json"), registry, { mode: 0o400 });
    writeFileSync(join(corpus, "contract.rn"), "{<A durable queue survives restart. ^decision ^durable-queue>}\n", { mode: 0o400 });
    chmodSync(corpus, 0o500);

    const database = join(state, "index.sqlite");
    const handle = openIndex({ db: database, env: {} });
    try {
      const outcome = indexCorpus(handle, corpus, {});
      expect(outcome.ok).toBe(true);
      if (outcome.ok) expect(outcome.report.failed).toBe(0);
      expect(readdirSync(corpus).sort()).toEqual(["contract.rn", "renown-registry.json"]);
    } finally {
      handle.close();
    }
  });
});
