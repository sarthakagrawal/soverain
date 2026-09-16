import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { deriveCapabilityLedger } from "../src/capabilities.ts";
import { fleetComplianceStep } from "../src/gate.ts";
import { adoptionReport, greenfieldReport, readinessReport } from "../src/reports.ts";
import { scanFleet } from "../src/scanner.ts";
import { consumerDigestForProject } from "../src/verify.ts";

const roots: string[] = [];

function temporaryRoot(): string {
  const root = mkdtempSync(join(tmpdir(), "soverain-fleet-scan-"));
  roots.push(root);
  return root;
}

function file(path: string, text: string) {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, text, "utf8");
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("read-only fleet scanner", () => {

  test("{<A consumer sequence-reference selector is distinct from a local semantic implementation. ^regression>}", () => {
    const root = temporaryRoot();
    const authority = join(root, "soverain2");
    mkdirSync(authority, { recursive: true });
    file(join(root, "consumer", "selector.ts"), 'export type Selector = { kind: "renown-sequence"; sequenceId: string };\n');
    file(join(root, "replica", "stub.ts"), 'export class HarknessStub {}\n');
    file(join(root, "mixed", "package.json"), JSON.stringify({ description: "renown-sequence", dependencies: { "@soverain/renown-core": "file:../soverain2/packages/renown-core" } }));
    const snapshot = scanFleet({ devRoot: root, authorityRoot: authority });
    const consumer = snapshot.projects.find(project => project.id === "consumer")!;
    expect(consumer.violations).toHaveLength(0);
    expect(snapshot.projects.find(project => project.id === "mixed")!.violations.some(value => value.includes("materialized-canonical-package"))).toBe(true);
    expect(consumer.evidence.some(item => item.kind === "canonical-sequence-reference")).toBe(true);
    expect(snapshot.projects.find(project => project.id === "replica")!.violations.some(value => value.includes("local-semantic-replica"))).toBe(true);
  });

  test("{<Migrated consumer revisions clear observed violations while older source remains rejected. ^regression>}", () => {
    const root = temporaryRoot();
    const authority = join(root, "soverain2");
    mkdirSync(authority, { recursive: true });
    const mita = join(root, "mita");
    const ai = join(root, "ai-skill-creation");
    file(join(mita, "package.json"), JSON.stringify({ dependencies: { "@soverain/renown-rnd": "file:../soverain2/packages/renown-rnd" } }));
    file(join(mita, "bridge.ts"), 'export * from "../soverain2/products/renown-vscode/src/rnd-package.ts";\n');
    file(join(ai, "package.json"), '{"name":"ai-skill-creation"}\n');
    file(join(ai, "soverain.lock.json"), JSON.stringify({ revision: "0123456789abcdef0123456789abcdef0123456789", source: "../soverain2" }));
    const before = scanFleet({ devRoot: root, authorityRoot: authority });
    const oldMita = before.projects.find(project => project.id === "mita")!;
    expect(oldMita.violations.some(value => value.includes("materialized-canonical-package"))).toBe(true);
    expect(oldMita.violations.some(value => value.includes("product-source-deep-import"))).toBe(true);
    expect(before.projects.find(project => project.id === "ai-skill-creation")!.violations.some(value => value.includes("consumer-stack-pin"))).toBe(true);
    file(join(mita, "package.json"), JSON.stringify({ peerDependencies: { "@soverain/renown-rnd": "*" }, peerDependenciesMeta: { "@soverain/renown-rnd": { optional: true } } }));
    file(join(mita, "bridge.ts"), 'export * from "@soverain/renown-rnd";\n');
    rmSync(join(ai, "soverain.lock.json"));
    file(join(ai, "authority.ts"), 'export const authority = process.env.SOVERAIN2_ROOT;\n');
    const after = scanFleet({ devRoot: root, authorityRoot: authority });
    for (const id of ["mita", "ai-skill-creation"]) {
      const project = after.projects.find(project => project.id === id)!;
      expect(project.violations).toHaveLength(0);
      expect(project.usageChannels).not.toContain("copied-legacy-violation");
      expect(project.acceptanceCommand).toBe("bun test");
      expect(project.readiness.blockers).toContain("A passing Linux compatibility receipt must bind the current candidate.");
    }
  });

  test("{<An exhausted display budget cannot hide a later authority violation. ^regression>}", () => {
    const root = temporaryRoot();
    const authority = join(root, "soverain2");
    mkdirSync(authority, { recursive: true });
    file(join(root, "consumer", "a.ts"), 'import "@soverain/renown-core";\nimport "@soverain/renown-index";\n');
    file(join(root, "consumer", "z.ts"), 'import "../soverain2/products/renown-vscode/src/extension.ts";\n');
    const snapshot = scanFleet({ devRoot: root, authorityRoot: authority, maxEvidencePerProject: 1 });
    const consumer = snapshot.projects.find(project => project.id === "consumer")!;
    expect(consumer.evidence).toHaveLength(2);
    expect(consumer.violations.some(value => value.includes("product-source-deep-import"))).toBe(true);
  });
  test("{<Wholenest and its legacy alias retain acceptance commands. ^contract ^compatibility>}", () => {
    const root = temporaryRoot();
    const dev = join(root, "dev");
    const authority = join(dev, "soverain2");
    mkdirSync(authority, { recursive: true });
    file(join(dev, "wholenest", "package.json"), '{"name":"wholenest"}\n');
    file(join(dev, "foxtastic", "package.json"), '{"name":"wholenest-legacy"}\n');
    const snapshot = scanFleet({ devRoot: dev, authorityRoot: authority, now: "2026-08-18T12:00:00Z" });
    expect(snapshot.projects.find((project) => project.id === "wholenest")?.acceptanceCommand).toBe("npm run verify:soverain");
    expect(snapshot.projects.find((project) => project.id === "foxtastic")?.acceptanceCommand).toBe("npm run verify:soverain");
  });

  test("classifies every top-level entry and nested first-party manifest", () => {
    const root = temporaryRoot();
    const dev = join(root, "dev");
    const authority = join(dev, "soverain2");
    mkdirSync(authority, { recursive: true });
    file(join(authority, "package.json"), "{}\n");
    file(join(dev, "direct", "package.json"), '{"dependencies":{"@soverain/renown-core":"file:../soverain2/packages/renown-core"}}\n');
    file(join(dev, "direct", "apps", "web", "vercel.json"), "{}\n");
    file(join(dev, "legacy", "package.json"), '{"dependencies":{"legacy":"file:../soverain/packages/adversary"}}\n');
    file(join(dev, "vendored", "vendor", "harkness", "package.json"), '{"name":"harkness"}\n');
    file(join(dev, "deep", "src", "x.ts"), 'import x from "../soverain2/products/renown-vscode/src/extension";\n');
    file(join(dev, "pinned", "soverain.lock.json"), '{"revision":"0123456789abcdef0123456789abcdef01234567","source":"../soverain2"}\n');
    file(join(dev, "replica", "src", "stub.ts"), "export class HarknessStub {}\n");
    file(join(dev, "lexical", "README.md"), "A renowned author wrote this.\n");

    const before = readFileSync(join(dev, "direct", "package.json"), "utf8");
    const snapshot = scanFleet({ devRoot: dev, authorityRoot: authority, now: "2026-08-18T12:00:00Z" });
    expect(readFileSync(join(dev, "direct", "package.json"), "utf8")).toBe(before);
    expect(snapshot.reconciliation.classifiedEntries).toBe(snapshot.reconciliation.topLevelEntries);
    expect(snapshot.projects.length).toBe(8);
    expect(snapshot.boundaries.some((boundary) => boundary.logicalPath.endsWith("direct/apps/web") && boundary.boundaryKind === "deployable")).toBe(true);
    expect(snapshot.projects.find((project) => project.id === "direct")!.violations.some((value) => value.includes("materialized-canonical-package"))).toBe(true);
    expect(snapshot.projects.find((project) => project.id === "legacy")!.violations.length).toBeGreaterThan(0);
    expect(snapshot.projects.find((project) => project.id === "vendored")!.violations.some((value) => value.includes("vendored-stack-provider"))).toBe(true);
    expect(snapshot.projects.find((project) => project.id === "deep")!.violations.some((value) => value.includes("product-source-deep-import"))).toBe(true);
    expect(snapshot.projects.find((project) => project.id === "pinned")!.violations.some((value) => value.includes("consumer-stack-pin"))).toBe(true);
    expect(snapshot.projects.find((project) => project.id === "replica")!.violations.some((value) => value.includes("local-semantic-replica"))).toBe(true);
    expect(snapshot.projects.find((project) => project.id === "lexical")!.usageLevel).toBe("none");
  });

  test("follows only six-file build-brief symlinks and records other escapes without traversal", () => {
    const root = temporaryRoot();
    const dev = join(root, "dev");
    const authority = join(dev, "soverain2");
    const brief = join(root, "brief-source");
    const escaped = join(root, "not-a-brief");
    mkdirSync(authority, { recursive: true });
    mkdirSync(brief, { recursive: true });
    mkdirSync(escaped, { recursive: true });
    for (const name of ["BRIEF.md", "acceptance_criteria.md", "decisions.md", "open_questions.md", "sources.md"]) file(join(brief, name), "fixture\n");
    file(join(brief, "manifest.yaml"), "status: PROPOSED\n");
    file(join(escaped, "secret.md"), "@soverain/should-not-be-read\n");
    symlinkSync(brief, join(dev, "brief-link"));
    symlinkSync(escaped, join(dev, "escape-link"));

    const snapshot = scanFleet({ devRoot: dev, authorityRoot: authority, now: "2026-08-18T12:00:00Z" });
    expect(snapshot.buildBriefs).toHaveLength(1);
    expect(snapshot.buildBriefs[0]!.status).toBe("PROPOSED");
    const escapedProject = snapshot.projects.find((project) => project.id === "escape-link")!;
    expect(escapedProject.evidence).toHaveLength(0);
    expect(escapedProject.scanErrors[0]).toContain("Symlink target was not followed");
  });

  test("ignores FIFOs and produces redacted reports", () => {
    const root = temporaryRoot();
    const dev = join(root, "dev");
    const authority = join(dev, "soverain2");
    mkdirSync(authority, { recursive: true });
    const fifo = join(dev, "pipe");
    const mkfifo = spawnSync("mkfifo", [fifo]);
    expect(mkfifo.status).toBe(0);
    const snapshot = scanFleet({ devRoot: dev, authorityRoot: authority, now: "2026-08-18T12:00:00Z" });
    expect(snapshot.projects.find((project) => project.id === "pipe")!.entryKind).toBe("other");
    const reports = [adoptionReport(snapshot), readinessReport(snapshot), greenfieldReport(snapshot)];
    for (const report of reports) {
      expect(report).not.toContain(root);
      expect(report).toContain("2026-08-18T12:00:00Z");
    }
  });

  test("capability ledger never promotes absent future milestones", () => {
    const root = temporaryRoot();
    mkdirSync(join(root, "packages", "renown-core", "src"), { recursive: true });
    file(join(root, "packages", "renown-core", "src", "index.ts"), "export {};\n");
    file(join(root, "packages", "sprint-core", "src", "index.ts"), "export {};\n");
    file(join(root, "packages", "sprint-core", "test", "core.test.ts"), "export {};\n");
    file(join(root, "specs", "contracts", "m6-interfaces.md"), "draft only\n");
    const ledger = deriveCapabilityLedger("2026-08-18T12:00:00Z", root);
    for (const id of ["memore-m5", "sprint-m6", "harken-m7", "written-m8", "harkness-native-landlock", "remote-stack-broker"]) {
      expect(ledger.capabilities.find((item) => item.id === id)!.status).toBe("unavailable");
    }
  });

  test("consumer evidence drift invalidates its compatibility identity", () => {
    const root = temporaryRoot();
    const dev = join(root, "dev");
    const authority = join(dev, "soverain2");
    mkdirSync(authority, { recursive: true });
    file(join(dev, "mita", "package.json"), '{"dependencies":{"@soverain/renown-core":"file:../soverain2/packages/renown-core"}}\n');
    const before = scanFleet({ devRoot: dev, authorityRoot: authority, now: "2026-08-18T12:00:00Z" });
    file(join(dev, "mita", "package.json"), '{"dependencies":{"@soverain/renown-core":"file:../soverain2/packages/renown-core"},"scripts":{"test":"bun test"}}\n');
    const after = scanFleet({ devRoot: dev, authorityRoot: authority, now: "2026-08-18T12:00:00Z" });
    expect(consumerDigestForProject(before.projects.find((project) => project.id === "mita")!))
      .not.toBe(consumerDigestForProject(after.projects.find((project) => project.id === "mita")!));
  });

  test("legacy provider evidence is never accepted but does not deadlock unrelated authority promotion", () => {
    const root = temporaryRoot();
    const dev = join(root, "dev");
    const authority = join(dev, "soverain2");
    mkdirSync(authority, { recursive: true });
    file(join(dev, "soverain", "package.json"), '{"name":"@soverain/stack"}\n');
    const snapshot = scanFleet({ devRoot: dev, authorityRoot: authority, now: "2026-08-18T12:00:00Z" });
    expect(snapshot.projects.find((project) => project.id === "soverain")!.violations.length).toBeGreaterThan(0);
    const gate = fleetComplianceStep(snapshot);
    expect(gate.detail).not.toContain("soverain: Distinct legacy @soverain/stack implementation");
    expect(gate.detail).toContain("soverain2:");
  });
});
