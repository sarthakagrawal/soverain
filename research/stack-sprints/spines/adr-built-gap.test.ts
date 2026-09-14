import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { readReadings } from "../harness/evidence.ts";
import {
  analyzeAll,
  classifyStatus,
  extractPaths,
  firstStatusLine,
  isInstallProduct,
  isUnconstructible,
  loadRenameMap,
  measure,
  pathExists,
  report,
  resolvesRenamed,
  resolvesStaged,
} from "./adr-built-gap.ts";

const NOW = "2026-09-08T18:00:00Z";
const SPINE = resolve(import.meta.dir, "adr-built-gap.ts");

/**
 * Four ADRs: one Accepted naming an existing path and a missing one (the finding), one
 * Accepted naming only existing paths (clean), one Proposed naming a missing path (must not
 * count), one Superseded naming a missing path (must not count either). Value forced to 1;
 * both evidence tags forced to fire.
 */
function root(): string {
  const r = mkdtempSync(join(tmpdir(), "ss-abg-"));
  mkdirSync(join(r, "adr"), { recursive: true });
  mkdirSync(join(r, "packages", "widgets", "src"), { recursive: true });
  mkdirSync(join(r, "design", "widgets"), { recursive: true });
  writeFileSync(join(r, "packages", "widgets", "src", "index.ts"), "export {};\n");
  writeFileSync(
    join(r, "adr", "0100-widget-storage.rn"),
    "# ADR-0100: Widget storage\n\n## Status\n\nAccepted (2026-09-01)\n\n## Decision\n\nImplemented at `packages/widgets/src/index.ts`. The ghost registry was meant to\nlive at `packages/widgets/ghost.ts` but never landed.\n",
  );
  writeFileSync(
    join(r, "adr", "0101-widget-docs.rn"),
    "# ADR-0101: Widget docs\n\n## Status\n\naccepted\n\n## Decision\n\nSee `packages/widgets/src/index.ts` and the design notes under `design/widgets/`.\n",
  );
  writeFileSync(
    join(r, "adr", "0102-ghost-topic.rn"),
    "# ADR-0102: Ghost topic\n\n## Status\n\nProposed\n\n## Decision\n\nWould live at `research/ghost-topic/plan.md` once written.\n",
  );
  writeFileSync(
    join(r, "adr", "0103-old-widget.rn"),
    "# ADR-0103: Old widget\n\n## Status\n\nSuperseded by ADR-0100 — the old file was `fleet/old-widget.ts`.\n",
  );
  return r;
}

/** Every named path exists and nothing is Proposed: value 0, only `measured`. Kills a constant-returning mutant. */
function rootClean(): string {
  const r = mkdtempSync(join(tmpdir(), "ss-abg-clean-"));
  mkdirSync(join(r, "adr"), { recursive: true });
  mkdirSync(join(r, "packages", "clean"), { recursive: true });
  writeFileSync(join(r, "packages", "clean", "a.ts"), "export {};\n");
  writeFileSync(
    join(r, "adr", "0200-clean-one.rn"),
    "# ADR-0200: Clean one\n\n## Status\n\nAccepted (2026-09-01)\n\n## Decision\n\nLives at `packages/clean/a.ts`.\n",
  );
  writeFileSync(
    join(r, "adr", "0201-clean-two.rn"),
    "# ADR-0201: Clean two\n\n## Status\n\nSuperseded by ADR-0200 — see `packages/clean/a.ts`.\n",
  );
  return r;
}

/**
 * One fixture for the 2026-09-08 path-token-classification commission (judgments/adr-built-gap-1f44bb17.json),
 * exercising all four rules plus one Accepted ADR shaped like the ADR-0045 survivor: no metacharacter, no
 * `.rn` sibling, no node_modules segment, staged nowhere, and genuinely missing.
 */
function rootClassificationRules(): string {
  const r = mkdtempSync(join(tmpdir(), "ss-abg-rules-"));
  mkdirSync(join(r, "adr"), { recursive: true });
  mkdirSync(join(r, "packages", "ghost-shape", "src"), { recursive: true });
  mkdirSync(join(r, "packages", "renamed-target"), { recursive: true });
  mkdirSync(join(r, "specs", "contracts"), { recursive: true });
  mkdirSync(join(r, "fleet", "type-change-candidates", "staging", "widgets", "packages", "widgets"), { recursive: true });

  // Rule two's two resolution paths: a rename-ledger `to` target, and a plain `.rn` sibling.
  writeFileSync(join(r, "packages", "renamed-target", "moved.rn"), "moved\n");
  writeFileSync(join(r, "specs", "contracts", "sibling.rn"), "sibling\n");
  writeFileSync(
    join(r, "specs", "rename-ledger.rn"),
    "#!renown/1.1\n# Rename ledger fixture\n\n{<record: rename\nschema: soverain/rename@1\nfrom: packages/renamed-target/moved.md\nto: packages/renamed-target/moved.rn\npointedAtBy: specs/frozen.md\n^rename ^frozen-pointer>}\n",
  );

  // Rule four's staged byte.
  writeFileSync(join(r, "fleet", "type-change-candidates", "staging", "widgets", "packages", "widgets", "package.json"), "{}\n");

  writeFileSync(
    join(r, "adr", "0400-unconstructible.rn"),
    "# ADR-0400: Unconstructible\n\n## Status\n\nAccepted (2026-09-01)\n\n## Decision\n\n" +
      "Touches `packages/*/package.json`, `packages/<name>/src/`, `packages/{a,b}/src/` and `specs/contracts/m5..m8-interfaces.md`, none of them real.\n",
  );
  writeFileSync(
    join(r, "adr", "0401-renamed.rn"),
    "# ADR-0401: Renamed\n\n## Status\n\nAccepted (2026-09-01)\n\n## Decision\n\n" +
      "Documented at `packages/renamed-target/moved.md` (ledger entry) and `specs/contracts/sibling.md` (plain sibling fallback).\n",
  );
  writeFileSync(
    join(r, "adr", "0402-install-product.rn"),
    "# ADR-0402: Install product\n\n## Status\n\nAccepted (2026-09-01)\n\n## Decision\n\n" +
      "Delegates through `packages/widgets/node_modules/@soverain/`.\n",
  );
  writeFileSync(
    join(r, "adr", "0403-staged.rn"),
    "# ADR-0403: Staged\n\n## Status\n\nAccepted (2026-09-01)\n\n## Decision\n\n" +
      "Lands `packages/widgets/package.json`, staged for its ADR-0022 ceremony.\n",
  );
  writeFileSync(
    join(r, "adr", "0404-real-gap.rn"),
    "# ADR-0404: Real gap\n\n## Status\n\nAccepted (2026-09-01)\n\n## Decision\n\n" +
      "The encoding lives in a no-IO module under `packages/ghost-shape/src/native/`, importing nothing outside itself.\n",
  );
  return r;
}

describe("status parsing", () => {
  test("accepted, proposed and superseded normalize case-insensitively, past a bold marker", () => {
    expect(classifyStatus("## Status\n\nAccepted (2026-08-29)\n")).toBe("accepted");
    expect(classifyStatus("## Status\n\naccepted (2026-07-27)\n")).toBe("accepted");
    expect(classifyStatus('## Status\n\n**Accepted 2026-08-29 (user directive, "accept 0046").** Proposed the same day\n')).toBe("accepted");
    expect(classifyStatus("## Status\n\nProposed\n")).toBe("proposed");
    expect(classifyStatus("## Status\n\nSuperseded by ADR-0045 — drafted as Accepted\n")).toBe("superseded");
  });

  test("no Status heading, or an unrecognized status word, is other", () => {
    expect(classifyStatus("# Title\n\n## Context\n\nAccepted\n")).toBe("other");
    expect(classifyStatus("## Status\n\nDraft\n")).toBe("other");
  });

  test("firstStatusLine returns the raw line, untrimmed of markdown emphasis", () => {
    expect(firstStatusLine("## Status\n\n**Accepted 2026-08-29.**\n")).toBe("**Accepted 2026-08-29.**");
    expect(firstStatusLine("# T\n\n## Context\n\nx\n")).toBeNull();
  });
});

describe("path extraction", () => {
  test("strips trailing backticks, quotes, commas, periods and closing parens, and dedupes", () => {
    const text =
      "Built at `packages/widgets/src/index.ts`, confirmed (`research/x/report.md`). " +
      'He cited "packages/quoted/file.ts" directly, and again `packages/widgets/src/index.ts`.';
    expect(extractPaths(text)).toEqual(["packages/quoted/file.ts", "packages/widgets/src/index.ts", "research/x/report.md"]);
  });

  test("a directory reference keeps its trailing slash", () => {
    expect(extractPaths("Fixtures live under `conformance/fixtures/`.")).toEqual(["conformance/fixtures/"]);
  });

  test("a token with no extension and no trailing slash is not a path", () => {
    expect(extractPaths("See `packages/foo`.")).toEqual([]);
  });

  test("a glob or a bare directory mention without a trailing slash is not a path", () => {
    expect(extractPaths("Touches `packages/**` and `specs/normative/*` broadly.")).toEqual([]);
  });

  test("pathExists checks a directory reference without its trailing slash", () => {
    const r = root();
    expect(pathExists(r, "design/widgets/")).toBe(true);
    expect(pathExists(r, "packages/widgets/src/index.ts")).toBe(true);
    expect(pathExists(r, "packages/widgets/ghost.ts")).toBe(false);
  });
});

describe("classification rule predicates (2026-09-08 path-token-classification commission)", () => {
  test("rule one: isUnconstructible flags a glob star, a brace expansion, an angle-bracket placeholder and a `..` ellipsis range", () => {
    expect(isUnconstructible("packages/*/package.json")).toBe(true);
    expect(isUnconstructible("packages/<name>/src/")).toBe(true);
    expect(isUnconstructible("packages/{a,b}/src/")).toBe(true);
    expect(isUnconstructible("specs/contracts/m5..m8-interfaces.md")).toBe(true);
    expect(isUnconstructible("packages/widgets/src/index.ts")).toBe(false);
  });

  test("rule three: isInstallProduct flags a node_modules path segment and nothing else", () => {
    expect(isInstallProduct("packages/renown-index/node_modules/@soverain/")).toBe(true);
    expect(isInstallProduct("packages/widgets/src/index.ts")).toBe(false);
    expect(isInstallProduct("packages/node_modules_lookalike/src/index.ts")).toBe(false);
  });

  test("rule two: resolvesRenamed prefers a rename-ledger `to` target, falls back to the `.rn` sibling, and never fires off a `.md` extension", () => {
    const r = rootClassificationRules();
    const map = loadRenameMap(r);
    expect(map.get("packages/renamed-target/moved.md")).toBe("packages/renamed-target/moved.rn");
    expect(resolvesRenamed(r, "packages/renamed-target/moved.md", map)).toBe(true);
    expect(resolvesRenamed(r, "specs/contracts/sibling.md", map)).toBe(true);
    expect(resolvesRenamed(r, "packages/ghost-shape/src/native/", map)).toBe(false);
    expect(resolvesRenamed(r, "packages/nowhere/gone.md", new Map())).toBe(false);
  });

  test("rule four: resolvesStaged matches a path staged under fleet/type-change-candidates/staging/<any>/ and nothing else", () => {
    const r = rootClassificationRules();
    expect(resolvesStaged(r, "packages/widgets/package.json")).toBe(true);
    expect(resolvesStaged(r, "packages/ghost-shape/src/native/")).toBe(false);
  });
});

describe("adr-built-gap classification rules end to end (2026-09-08 path-token-classification commission)", () => {
  test("rules one and three drop a token from both named and missing; rules two and four keep it named but resolve it present; a real gap of the ADR-0045 shape still counts", () => {
    const r = rootClassificationRules();
    const records = analyzeAll(r);
    const byId = new Map(records.map((x) => [x.id, x]));

    expect(byId.get("0400")!.paths).toEqual([]);
    expect(byId.get("0400")!.missing).toEqual([]);

    expect(byId.get("0401")!.paths).toEqual(["packages/renamed-target/moved.md", "specs/contracts/sibling.md"]);
    expect(byId.get("0401")!.missing).toEqual([]);

    expect(byId.get("0402")!.paths).toEqual([]);
    expect(byId.get("0402")!.missing).toEqual([]);

    expect(byId.get("0403")!.paths).toEqual(["packages/widgets/package.json"]);
    expect(byId.get("0403")!.missing).toEqual([]);

    expect(byId.get("0404")!.paths).toEqual(["packages/ghost-shape/src/native/"]);
    expect(byId.get("0404")!.missing).toEqual(["packages/ghost-shape/src/native/"]);

    const rep = report(records);
    expect(rep.value).toBe(1);
    expect(rep.summary["accepted-naming-missing"]).toBe(1);
    expect(rep.summary["paths-named"]).toBe(4);
    expect(rep.summary["paths-missing"]).toBe(1);
    expect(rep.summary["worst-adr"]).toBe("0404:1");
  });

  test("against this repository, merge 5ffa3f8 makes ADR-0045's writ-core native path present after all four rules", () => {
    const repo = resolve(import.meta.dir, "..", "..", "..");
    if (!existsSync(join(repo, "adr"))) return; // defensive: adr/ is tracked, but never hard-fail on its absence
    const records = analyzeAll(repo);
    const adr0045 = records.find((x) => x.id === "0045");
    expect(adr0045).toBeDefined();
    expect(adr0045!.status).toBe("accepted");
    expect(adr0045!.paths).toContain("packages/writ-core/src/native/");
    expect(pathExists(repo, "packages/writ-core/src/native/")).toBe(true);
    expect(adr0045!.missing).not.toContain("packages/writ-core/src/native/");
    expect(adr0045!.missing).toEqual([]);
  });
});

describe("adr-built-gap", () => {
  test("counts exactly the Accepted ADRs naming a missing path, and both evidence tags fire", () => {
    const r = root();
    const records = analyzeAll(r);
    expect(records.map((x) => x.id)).toEqual(["0100", "0101", "0102", "0103"]);
    const rep = report(records);
    expect(rep.value).toBe(1);
    expect(rep.evidence.sort()).toEqual(["accepted-adr-names-missing-path", "measured", "proposed-adr-present"]);
    expect(rep.summary["adrs"]).toBe(4);
    expect(rep.summary["accepted"]).toBe(2);
    expect(rep.summary["proposed"]).toBe(1);
    expect(rep.summary["superseded"]).toBe(1);
    expect(rep.summary["accepted-naming-missing"]).toBe(1);
    expect(rep.summary["paths-named"]).toBe(6);
    expect(rep.summary["paths-missing"]).toBe(3);
    expect(rep.summary["worst-adr"]).toBe("0100:1");
    expect(rep.fields["adr-0100-status"]).toBe("accepted");
    expect(rep.fields["adr-0100-paths"]).toBe(2);
    expect(rep.fields["adr-0100-missing"]).toBe(1);
    expect(rep.fields["adr-0100-missing-list"]).toBe("packages/widgets/ghost.ts");
    expect(rep.fields["adr-0101-status"]).toBe("accepted");
    expect(rep.fields["adr-0101-missing"]).toBe(0);
    expect(rep.fields["adr-0101-missing-list"]).toBe("none");
    expect(rep.fields["adr-0102-status"]).toBe("proposed");
    expect(rep.fields["adr-0102-missing"]).toBe(1);
    expect(rep.fields["adr-0103-status"]).toBe("superseded");
    expect(rep.fields["adr-0103-missing"]).toBe(1);
  });

  test("when every named path exists and nothing is Proposed, only measured is printed and the value is 0", () => {
    const r = rootClean();
    const rep = report(analyzeAll(r));
    expect(rep.value).toBe(0);
    expect(rep.evidence).toEqual(["measured"]);
    expect(rep.summary["accepted-naming-missing"]).toBe(0);
    expect(rep.summary["paths-missing"]).toBe(0);
    expect(rep.summary["worst-adr"]).toBe("none");
  });

  test("the CLI prints byte-identical stdout on two runs over one state and appends one reading per run", () => {
    const r = root();
    const ledger = join(r, "readings", "adr-built-gap.rn");
    const run = () => Bun.spawnSync(["bun", "run", SPINE, "--root", r, "--ledger", ledger, "--now", NOW]);
    const a = run();
    const b = run();
    expect(a.exitCode).toBe(0);
    const outA = new TextDecoder().decode(a.stdout);
    expect(outA).toBe(new TextDecoder().decode(b.stdout));
    expect(outA).toContain("SPRINT-EVIDENCE: measured\n");
    expect(outA).toContain("SPRINT-EVIDENCE: accepted-adr-names-missing-path\n");
    expect(outA).toContain("SPRINT-EVIDENCE: proposed-adr-present\n");
    expect(outA).toContain("value: 1\n");
    expect(outA).not.toContain(NOW);
    const readings = readReadings(ledger);
    expect(readings).toHaveLength(2);
    expect(readings[0]!.at).toBe(NOW);
    expect(readings[0]!.value).toBe(1);
    expect(readings[0]!.inputsDigest).toBe(readings[1]!.inputsDigest);
    const dry = Bun.spawnSync(["bun", "run", SPINE, "--root", r, "--no-ledger", "--now", NOW]);
    expect(dry.exitCode).toBe(0);
    expect(readReadings(ledger)).toHaveLength(2);
    expect(existsSync(join(r, "research", "stack-sprints"))).toBe(false);
  });

  test("against this repository at least forty ADRs are found, well within the timeout", () => {
    const repo = resolve(import.meta.dir, "..", "..", "..");
    if (!existsSync(join(repo, "adr"))) return; // defensive: adr/ is tracked, but never hard-fail on its absence
    const start = performance.now();
    const rep = measure({ root: repo, ledger: null, now: NOW, json: false, rest: {} });
    const elapsed = performance.now() - start;
    expect(rep.summary["adrs"]).toBeGreaterThanOrEqual(40);
    expect(elapsed).toBeLessThan(60_000);
  });
});
