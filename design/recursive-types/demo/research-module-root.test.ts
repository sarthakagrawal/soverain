import { expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { compile } from "../../../research/chromatic/compiler.ts";
import { resolveCanonicalSoverain2Root as resolveChromaticRoot } from "../../../research/chromatic/repository-root.ts";
import { buildHTML } from "../../../research/trellis/viewer/build.ts";
import { resolveCanonicalSoverain2Root as resolveTrellisRoot } from "../../../research/trellis/repository-root.ts";
import { toRenown } from "../../../research/trellis/viewer/studio/renown.ts";

test("in-tree research modules load when SOVERAIN2_ROOT is unset", () => {
  expect(typeof compile).toBe("function");
  expect(typeof buildHTML).toBe("function");
  expect(typeof toRenown).toBe("function");
});

test("an explicit SOVERAIN2_ROOT remains authoritative", () => {
  const explicit = mkdtempSync(join(tmpdir(), "soverain-explicit-root-"));
  try {
    expect(resolveChromaticRoot(import.meta.dir, explicit)).toBe(realpathSync(explicit));
    expect(resolveTrellisRoot(import.meta.dir, explicit)).toBe(realpathSync(explicit));
  } finally {
    rmSync(explicit, { recursive: true, force: true });
  }
});
