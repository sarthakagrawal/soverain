import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

import { ensureParent, repoRoot, sha256 } from "./lib.ts";

const root = repoRoot();
const canonical = resolve(root, "..", "..");
const runId = process.argv.find((value) => value.startsWith("--run-id="))?.slice("--run-id=".length) ?? "reference-2026-08-18";
const state = mkdtempSync(resolve(tmpdir(), "soverain-rewrite-harkness-"));
const template = resolve(root, "rewrite-loop/scopes/role-output.ts");
const runtimeTemplate = resolve(state, "role-output.ts");
const templateText = readFileSync(template, "utf8");
const runtimeTemplateText = templateText.replace(
  "../../packages/harkness-core/src/index.js",
  `${canonical}/packages/harkness-core/src/index.js`,
);
writeFileSync(runtimeTemplate, runtimeTemplateText);
const workspaces = ["vc", "missionary", "synthesis", "sober", "oracle"].map((role) => ({
  role,
  workspace: resolve(canonical, ".worktrees", `soverain-rewrite-${role}`),
}));

function invoke(args: string[]): { exitCode: number; stdout: string; stderr: string } {
  const result = Bun.spawnSync(["bun", "run", "hark", "--", ...args], {
    cwd: canonical,
    env: { ...process.env, SOVERAIN_HOME: state },
    stdout: "pipe",
    stderr: "pipe",
  });
  return { exitCode: result.exitCode, stdout: result.stdout.toString(), stderr: result.stderr.toString() };
}

try {
  const records = workspaces.map(({ role, workspace }) => {
    // Harkness grounds against the observed resource universe. Create one
    // disposable existing file so both an allow and a deny can be evidenced
    // consistently even before a role has published its first real output.
    const probe = resolve(workspace, "rewrite-loop/runs/harkness-probe.md");
    writeFileSync(probe, "temporary advisory-scope probe\n");
    try {
      return {
        role,
        workspace,
        ground: invoke(["ground", runtimeTemplate, "--workspace", workspace, "--principal", `rewrite-${role}`, "--json"]),
        allowed: invoke(["explain", runtimeTemplate, "--workspace", workspace, "--operation", "fs.write", "--resource", "rewrite-loop/runs/harkness-probe.md", "--principal", `rewrite-${role}`, "--json"]),
        denied: invoke(["explain", runtimeTemplate, "--workspace", workspace, "--operation", "fs.write", "--resource", "SOUL.md", "--principal", `rewrite-${role}`, "--json"]),
      };
    } finally {
      rmSync(probe, { force: true });
    }
  });
  const payload = {
    schema: "soverain/rewrite-harkness-evidence@1",
    runId,
    collectedAt: new Date().toISOString(),
    enforcement: "advisory — cooperative check, not containment",
    securityBoundary: false,
    template: "rewrite-loop/scopes/role-output.ts",
    templateSha256: sha256(templateText),
    runtimeBinding: "The checked-in relative import was rebound to the canonical Soverain checkout in a temporary file; policy content was otherwise unchanged.",
    runtimeTemplateSha256: sha256(runtimeTemplateText),
    records,
  };
  const output = resolve(root, "rewrite-loop/runs", runId, "metadata/harkness.json");
  ensureParent(output);
  writeFileSync(output, `${JSON.stringify(payload, null, 2)}\n`);
  const invalid = records.flatMap((record) => [record.ground.exitCode === 0, record.allowed.exitCode === 0, record.denied.exitCode === 1]).some((ok) => !ok);
  if (invalid) throw new Error("unexpected Harkness verdict; inspect generated evidence");
  process.stdout.write(`${JSON.stringify({ ok: true, runId, records: records.length, enforcement: payload.enforcement })}\n`);
} finally {
  rmSync(state, { recursive: true, force: true });
}
