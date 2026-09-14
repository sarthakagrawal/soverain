import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const CLI = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
const CORPUS = fileURLToPath(new URL("../../renown-recall/test/fixtures/corpus", import.meta.url));

describe("renown recall root verb", () => {
  test("answers a question over a fixture corpus through the unified CLI", () => {
    const home = mkdtempSync(join(tmpdir(), "renown-recall-root-"));
    const result = spawnSync(process.execPath, [CLI, "recall", "--corpus", CORPUS, "--json", "tideward"], {
      encoding: "utf8",
      env: { ...process.env, SOVERAIN_HOME: home },
    });

    expect(result.status).toBe(0);
    expect(result.stderr).toBe("");
    const envelope = JSON.parse(result.stdout) as {
      readonly ok: boolean;
      readonly hits: readonly unknown[];
    };
    expect(envelope.ok).toBe(true);
    expect(envelope.hits.length).toBeGreaterThan(0);
  });

  test("keeps the implicit database inside the containing repository", () => {
    const root = mkdtempSync(join(tmpdir(), "renown-recall-local-"));
    try {
      const corpus = join(root, "corpus");
      const legacyHome = join(root, "legacy-home");
      mkdirSync(join(root, ".git"));
      mkdirSync(corpus);
      writeFileSync(join(corpus, "answer.rn"), "#!renown/1.1\n{<Tideward answers locally. ^tideward>}\n");
      const env = { ...process.env, HOME: legacyHome };
      delete env.SOVERAIN_HOME;

      const result = spawnSync(process.execPath, [CLI, "recall", "--corpus", corpus, "--json", "tideward"], {
        cwd: root,
        encoding: "utf8",
        env,
      });

      expect(result.status).toBe(0);
      expect(result.stderr).toBe("");
      expect(JSON.parse(result.stdout).hits).toHaveLength(1);
      expect(existsSync(join(root, ".soverain-dev", "renown", "index.db"))).toBe(true);
      expect(existsSync(legacyHome)).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
