import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

describe("Goodwill core dependency boundary", () => {
  test("imports no Fleet, persistence, environment, authority, or I/O implementation", () => {
    const source = join(import.meta.dir, "../src");
    const text = readdirSync(source).filter((file) => file.endsWith(".ts")).map((file) => readFileSync(join(source, file), "utf8")).join("\n");
    for (const forbidden of ["fleet/", "bun:sqlite", "node:fs", "node:path", "node:child_process", "process.", "fetch(", "ground(", "promote(", "deploy("]) expect(text).not.toContain(forbidden);
  });
});
