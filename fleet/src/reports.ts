import type { CapabilityLedger, FleetSnapshot, ProjectRecord, ReadinessState } from "./model.ts";

function cell(value: unknown): string {
  return String(value ?? "").replace(/\|/g, "\\|").replace(/[\r\n]+/g, " ");
}

function list(values: readonly string[]): string {
  return values.length === 0 ? "—" : values.join("; ");
}

function heading(title: string, generatedAt: string): string {
  return `# ${title}\n\nGenerated from a static, read-only scan at ${generatedAt}. Paths are redacted; no sibling project code was executed.\n\n`;
}

function projectTable(projects: readonly ProjectRecord[]): string {
  const rows = projects.map((project) =>
    `| ${cell(project.id)} | ${cell(project.entryKind)} | ${cell(project.lifecycle)} | ${cell(project.usageLevel)} | ${cell(list(project.usageChannels))} | ${project.manifests.length} | ${project.violations.length} | ${project.scanErrors.length} |`,
  );
  return [
    "| Project | Entry | Lifecycle | Usage level | Evidence channels | Manifests | Violations | Scan errors |",
    "|---|---|---|---|---|---:|---:|---:|",
    ...rows,
  ].join("\n");
}

export function adoptionReport(snapshot: FleetSnapshot): string {
  const active = snapshot.projects.filter((project) => project.usageLevel !== "none");
  const violations = snapshot.projects.filter((project) => project.violations.length > 0);
  const none = snapshot.projects.filter((project) => project.usageLevel === "none");
  return `${heading("Soverain adoption and violations", snapshot.generatedAt)}## Reconciliation\n\n- Top-level entries classified: ${snapshot.reconciliation.classifiedEntries}/${snapshot.reconciliation.topLevelEntries}\n- First-party manifest boundaries discovered: ${snapshot.reconciliation.discoveredBoundaries}\n- Manifest files discovered: ${snapshot.reconciliation.discoveredManifests}\n- Entries with explicit scan errors: ${snapshot.reconciliation.entriesWithErrors}\n\nEvery deployable/package boundary inherits its project's canonical-authority decision; it may not establish an independent Soverain source.\n\n## Current or apparent use\n\n${projectTable(active)}\n\n## Prohibited alternatives and violations\n\n${violations.length === 0 ? "No violations detected." : violations.map((project) => `### ${project.id}\n\n${project.violations.map((value) => `- ${value}`).join("\n")}`).join("\n\n")}\n\n## No current stack use identified\n\nThese findings are deliberate: policy compliance is not inferred from a name, a registry entry, or a generic receipt. A project may remain here until an observable benefit and removal-sensitive acceptance test exist.\n\n${projectTable(none)}\n\n## Discovered project boundaries\n\n| Boundary | Project | Kind | Manifests | Independent authority |\n|---|---|---|---|---|\n${snapshot.boundaries.map((boundary) => `| ${cell(boundary.logicalPath)} | ${cell(boundary.projectId)} | ${boundary.boundaryKind} | ${cell(list(boundary.manifestKinds))} | prohibited |`).join("\n")}\n`;
}

const READINESS_ORDER: readonly ReadinessState[] = [
  "production-confirmed",
  "under-three-hours-validated",
  "reported-live-unverified",
  "under-three-hours-estimate-unverified",
  "not-qualified",
  "unknown",
];

export function readinessReport(snapshot: FleetSnapshot): string {
  let body = heading("Production and under-three-hours readiness", snapshot.generatedAt);
  body += "A project is production-confirmed only with current HTTP/DNS/provider evidence. Under-three-hours classifications count p90 human hands-on time; machine time is separate. Missing credentials, payments, DNS ownership, deploy targets, or human decisions make the upper bound unknown and disqualify the claim.\n\n";
  for (const state of READINESS_ORDER) {
    const projects = snapshot.projects.filter((project) => project.readiness.state === state);
    if (projects.length === 0) continue;
    body += `## ${state}\n\n| Project | p90 human minutes | Machine minutes | Confidence | Blockers | Observable Soverain outcome |\n|---|---:|---:|---|---|---|\n`;
    body += projects
      .map((project) => `| ${cell(project.id)} | ${project.readiness.p90HumanMinutes ?? "unknown"} | ${project.readiness.machineMinutes ?? "unknown"} | ${project.readiness.confidence} | ${cell(list(project.readiness.blockers))} | ${cell(project.observableOutcome ?? "No identified benefit; human policy review required before claiming adoption.")} |`)
      .join("\n");
    body += "\n\n";
  }
  body += "## Qualification rule\n\nA dynamic Linux verification receipt, current provider evidence where applicable, and a p90 human-task sum below 180 minutes are required before a candidate advances to `production-confirmed` or a validated under-three-hours state. Static README claims are never sufficient.\n";
  return body;
}

export function greenfieldReport(snapshot: FleetSnapshot): string {
  let body = heading("Greenfield and build-brief opportunities", snapshot.generatedAt);
  body += "A six-file brief is not automatically greenfield. Status, matched code, relationship, and confidence are recorded separately. Advantages remain hypotheses until their acceptance experiments pass.\n\n";
  for (const relationship of ["greenfield", "revive-extension", "shipped", "in-build", "unknown"] as const) {
    const briefs = snapshot.buildBriefs.filter((brief) => brief.relationship === relationship);
    if (briefs.length === 0) continue;
    body += `## ${relationship}\n\n`;
    for (const brief of briefs) {
      body += `### ${brief.id}\n\n- Brief status: ${brief.status}; confidence: ${brief.confidence}; matched code: ${list(brief.matchedProjects)}\n- Usable now: ${list(brief.usableNow)}\n- Ordinary stack gaps: ${list(brief.ordinaryStackGaps)}\n- Protected-type proposals: ${list(brief.protectedTypeProposals)}\n- Development-process hypothesis: ${brief.developmentHypothesis}\n- User-facing hypothesis: ${brief.userHypothesis}\n- Acceptance experiment: ${brief.acceptanceExperiment}\n\n`;
    }
  }
  body += "## Additional spec-only opportunities\n\n- Rough Harbors: Renown-native correspondence/provenance, Writ projections, and advisory Harkness workers now; Memore/Sprint only after those milestones ship.\n- Learn Haven: Renown source spans, learning objectives, rights and review lineage; later Sprint and opt-in Memore remain gaps.\n- Winnow and Winnow-Sarthak: Writ bill snapshots, Renown provision/change identity, and Harkness-contained analysis; later Sprint handles recurring review.\n- News 3.0: Renown citations/rights/trust, Writ fetch revisions, and advisory Harkness ingestion; keep database and queues as runtime data systems.\n";
  return body;
}

export function stackGapsReport(snapshot: FleetSnapshot, ledger: CapabilityLedger): string {
  const gaps = new Map<string, Set<string>>();
  for (const project of snapshot.projects) {
    for (const gap of project.stackGaps) {
      const consumers = gaps.get(gap) ?? new Set<string>();
      consumers.add(project.id);
      gaps.set(gap, consumers);
    }
  }
  for (const brief of snapshot.buildBriefs) {
    for (const gap of brief.ordinaryStackGaps) {
      const consumers = gaps.get(gap) ?? new Set<string>();
      consumers.add(brief.id);
      gaps.set(gap, consumers);
    }
  }
  const ordered = [...gaps.entries()].sort((a, b) => b[1].size - a[1].size || a[0].localeCompare(b[0]));
  return `${heading("Stack gaps and migration pressure", snapshot.generatedAt)}## Verified capability ceiling\n\n| Capability | Status | Enforcement | Limitation |\n|---|---|---|---|\n${ledger.capabilities.map((capability) => `| ${capability.id} | ${capability.status} | ${capability.enforcement ?? "n/a"} | ${cell(capability.limitation ?? "—")} |`).join("\n")}\n\nOnly \`implemented-and-verified\` capabilities may appear as current functionality. A missing capability is either an ordinary non-type addition or a protected-type proposal; the latter stops before implementation.\n\n## Prioritized recurring gaps\n\n| Gap | Consumers/briefs exerting pressure | Recurrence |\n|---|---|---:|\n${ordered.map(([gap, consumers]) => `| ${cell(gap)} | ${cell([...consumers].sort().join(", "))} | ${consumers.size} |`).join("\n")}\n\nRecurrence is a prioritization input, not the objective. A high-impact one-off may outrank a recurring low-value gap, and “no stack change” is valid.\n\n## Initial migration-pressure order\n\n1. **mita** — replace product-source imports, package-manager copies, and local canonical replicas with public current-stack boundaries.\n2. **ai-skill-creation** — remove the accepted ancestor revision and keep Process/Memore/Sprint companion contracts as hypotheses.\n3. **Proctor** — remove the legacy \`../soverain\` provider.\n4. **Athena** — remove vendored Harkness/Proctor and historical Renown recreation instructions.\n5. **Analog Futures** — either map observable behavior onto current advisory Harkness or rename the independent lifecycle abstraction.\n6. **Capture One** — either consume a canonical non-TypeScript boundary or rename parallel Renown concepts.\n\nExternal repositories remain read-only; each migration packet is guidance plus a compatibility gate, not a claim that the violation was remediated.\n`;
}

export function capabilityReport(ledger: CapabilityLedger): string {
  return `${heading("Machine-derived capability ledger", ledger.generatedAt)}| Capability | Status | Enforcement | Evidence | Limitation |\n|---|---|---|---|---|\n${ledger.capabilities.map((capability) => `| ${capability.id} | ${capability.status} | ${capability.enforcement ?? "n/a"} | ${cell(list(capability.evidence))} | ${cell(capability.limitation ?? "—")} |`).join("\n")}\n\nPresence checks are necessary but not sufficient for activation. The candidate gate also requires the full repository suite, build/typecheck, source–dist parity, a clean authority, and impacted-consumer receipts.\n`;
}

export function migrationPacket(project: ProjectRecord, generatedAt: string): string {
  return `# Migration packet: ${project.id}\n\nGenerated ${generatedAt}. This packet is advisory and does not authorize mutation of the external project.\n\n## Current finding\n\n- Lifecycle: ${project.lifecycle}\n- Usage level: ${project.usageLevel}\n- Evidence channels: ${list(project.usageChannels)}\n- Violations: ${list(project.violations)}\n- Current-capability composition: ${list(project.capabilities)}\n- Stack gaps: ${list(project.stackGaps)}\n\n## Required outcome\n\n${project.observableOutcome ?? "No meaningful Soverain outcome has been demonstrated. Do not add ceremonial integration; present the policy conflict for human review."}\n\n## Acceptance boundary\n\n- Project command: ${project.acceptanceCommand ?? "Not yet established; project cannot enter the impacted-consumer gate."}\n- Removing the Soverain integration must make the project-specific acceptance test fail.\n- Every \`@soverain/*\` source dependency must resolve to \`SOVERAIN2_ROOT\` during the coordinated build.\n- No source copy, \`dist\` dependency copy, legacy provider, version/revision pin, deep import, product import, or local canonical type is permitted.\n- Any missing canonical type boundary becomes a human-only proposal; no local shim is allowed.\n`;
}
