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
    expect(snapshot.projects.find((project) => project.id === "direct")!.usageChannels).toContain("runtime-library");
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
