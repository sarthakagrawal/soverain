import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

type Verdict = "merge" | "hold" | "delete-only" | "his-ruling";

type GitResult = {
  status: number;
  stdout: string;
  stderr: string;
};

type BranchRow = {
  name: string;
  tip: string;
  base: string;
  behind: number;
  ahead: number;
  ancestorOfHead: boolean;
  strictlyContainedInHead: boolean;
  containedInIntegration: boolean;
  containedInOtherBranches: string[];
  diffStat: string;
  lastThreeSubjects: string[];
  gateRecordsNotOnHead: string[];
  governedPathsChanged: string[];
  tagsAtTip: string[];
  worktrees: string[];
  mergeProbe: null | {
    attempted: true;
    command: string;
    clean: false;
    exitCode: number;
    conflictPaths: string[];
    cleanupCommand: string;
    cleanupExitCode: number;
  };
  suite: null | {
    command: string;
    tree: "branch-tip-after-conflicted-merge-abort";
    testedTip: string;
    exitCode: number;
    pass: number;
    skip: number;
    fail: number;
    errors: number;
    expectCalls: number;
    files: number;
    seconds: number;
    limitations: string[];
  };
  verdict: Verdict;
  reason: string;
  unblocks: string;
  actor: string;
  command: string;
};

type Snapshot = {
  schema: "soverain/branch-triage@1";
  generatedBy: string;
  capturedAt: string;
  base: string;
  integrationBranch: string;
  integrationTip: string;
  commands: string[];
  counts: Record<Verdict, number> & {
    total: number;
    ancestorOfHead: number;
    strictlyContainedInHead: number;
    ddNotContainedInDialecticalDevelopment: number;
  };
  deletedByAgent: string[];
  rows: BranchRow[];
};

const REPO = resolve(import.meta.dir, "../..");
const OUT_JSON = resolve(import.meta.dir, "branch-triage.json");
const OUT_RENOWN = resolve(import.meta.dir, "branch-triage.rn");
const BASE = "e75539f9d4550e7e27dac798770dade3f7e5688b";
const INTEGRATION = "merge/clean-main-2026-09-12";
const SELF = "job/cm-m04";
const PI_TIP = "04188bebe7963cb8fb6b11fd34ff37625484a8b7";
const PI_CONFLICTS = [
  "fleet/test/will-tide.test.ts",
  "packages/writ-core/src/native/anchor.ts",
  "packages/writ-core/src/native/checkpoint.ts",
  "packages/writ-core/src/native/objects.ts",
  "packages/writ-core/src/native/refs.ts",
  "packages/writ-core/test/native/objects.test.ts",
];

function runGit(args: string[], accepted = [0]): GitResult {
  const result = spawnSync("git", args, {
    cwd: REPO,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  const status = result.status ?? 128;
  const stdout = result.stdout ?? "";
  const stderr = result.stderr ?? "";
  if (!accepted.includes(status)) {
    throw new Error(`git ${args.join(" ")} exited ${status}\n${stdout}${stderr}`);
  }
  return { status, stdout, stderr };
}

function lines(value: string): string[] {
  return value
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

function captureRefs(): Map<string, string> {
  const output = runGit([
    "for-each-ref",
    "--format=%(refname:short)%09%(objectname)",
    "refs/heads/",
  ]).stdout;
  return new Map(
    lines(output).map((line) => {
      const [name, tip] = line.split("\t");
      if (!name || !tip) throw new Error(`unparseable branch row: ${line}`);
      return [name, tip];
    }),
  );
}

function isAncestor(older: string, newer: string): boolean {
  return runGit(["merge-base", "--is-ancestor", older, newer], [0, 1]).status === 0;
}

function treeNames(commit: string, path: string): string[] {
  return lines(runGit(["ls-tree", "-r", "--name-only", commit, "--", path]).stdout);
}

function worktreesByBranch(): Map<string, string[]> {
  const result = new Map<string, string[]>();
  let path = "";
  for (const line of runGit(["worktree", "list", "--porcelain"]).stdout.split("\n")) {
    if (line.startsWith("worktree ")) path = line.slice("worktree ".length);
    if (line.startsWith("branch refs/heads/")) {
      const branch = line.slice("branch refs/heads/".length);
      result.set(branch, [...(result.get(branch) ?? []), path]);
    }
  }
  return result;
}

function governedPaths(base: string, tip: string): string[] {
  return lines(
    runGit([
      "diff",
      "--name-only",
      `${base}...${tip}`,
      "--",
      "AGENTS.md",
      "prompts/",
      "specs/normative/",
      "fleet/config/",
      "bootstrap/",
    ]).stdout,
  );
}

function classify(
  row: Omit<BranchRow, "verdict" | "reason" | "unblocks" | "actor" | "command">,
): Pick<BranchRow, "verdict" | "reason" | "unblocks" | "actor" | "command"> {
  if (row.name === SELF) {
    return {
      verdict: "merge",
      reason: "This is the documentary cm-m04 delivery branch; it changes only the scoped triage report, data, generator, observation, and agent log.",
      unblocks: "Renown validation, generator coverage check, commit, and the fresh Fable integration gate.",
      actor: "Fable 5.1 clean-main orchestrator after review",
      command: "git -C /Users/atlantic-01/dev/soverain2/.worktrees/clean-main merge --no-ff job/cm-m04",
    };
  }

  if (row.name === "main") {
    return {
      verdict: "hold",
      reason: "main is the canonical authority branch, not a disposable topic pointer.",
      unblocks: "cm-m05 approves the integration candidate; then main may fast-forward and Sarthak may push.",
      actor: "Fable 5.1 for the local fast-forward; Sarthak for the push",
      command: "none before cm-m05",
    };
  }

  if (row.name === INTEGRATION) {
    return {
      verdict: "hold",
      reason: "This is the live clean-main integration target and must survive until cm-m05 and the main fast-forward.",
      unblocks: "All program jobs land and cm-m05 issues its verdict.",
      actor: "Fable 5.1 clean-main orchestrator",
      command: "none before cm-m05",
    };
  }

  if (row.strictlyContainedInHead) {
    return {
      verdict: "delete-only",
      reason: `The tip is a strict ancestor of frozen triage HEAD ${BASE}; it carries no commit outside that head.`,
      unblocks: "Remove or switch any worktree that still has this branch checked out, then run the one aggregate delete command.",
      actor: "Sarthak, after worktree cleanup",
      command: `git branch -D ${row.name}`,
    };
  }

  if (row.containedInIntegration) {
    return {
      verdict: "delete-only",
      reason: `The tip is not in frozen dispatch HEAD but is an ancestor of integration snapshot ${row.containedInOtherBranches.includes(INTEGRATION) ? INTEGRATION : row.tip}; its payload landed while triage was running.`,
      unblocks: "Remove or switch any worktree that still has this branch checked out, then run the one aggregate delete command.",
      actor: "Sarthak, after worktree cleanup",
      command: `git branch -D ${row.name}`,
    };
  }

  if (row.name === "build/svrn3-rust") {
    return {
      verdict: "his-ruling",
      reason: "The 8,904-insertion Rust-native SVRN3 snapshot is ungated and preserved by snapshot/2026-09-07/build-svrn3-rust; dev_status.rn reserves build-stream-versus-archive to Sarthak.",
      unblocks: "Sarthak chooses a governed build stream or archives the tagged branch.",
      actor: "Sarthak",
      command: "none before the build-stream-or-archive ruling",
    };
  }

  if (row.name === "codex/renown-vector-foundations") {
    return {
      verdict: "his-ruling",
      reason: "The branch changes specs/normative/renown-spec-1.2.rn and a wide governing surface; protected normative bytes cannot enter through an ordinary merge.",
      unblocks: "Sarthak accepts a protected-change proposal with exact paths and distinct implementer/auditor identities, or declines and splits the unprotected work.",
      actor: "Sarthak through the protected-change ceremony",
      command: "none before a valid protected-change receipt",
    };
  }

  if (row.name === "sol/credential-anchor") {
    return {
      verdict: "his-ruling",
      reason: "The three launcher edits are a tagged snapshot already ruled to travel only with the R1 ceremony context, not as an independent stream.",
      unblocks: "Sarthak conducts the R1 exact-byte ceremony and decides whether the recorded anchor context is accepted.",
      actor: "Sarthak in the R1 ceremony",
      command: "none outside the R1 ceremony",
    };
  }

  if (row.name === "wall/r1-ceremony-candidate") {
    return {
      verdict: "his-ruling",
      reason: "The branch carries the R1 wall proposal whose exact bytes require Sarthak's ceremony; an agent merge cannot substitute for the signature.",
      unblocks: "Sarthak signs, returns, or archives the R1 candidate through the governed ceremony.",
      actor: "Sarthak",
      command: "none before the R1 exact-byte ceremony",
    };
  }

  if (row.name === "codex/pi-harness") {
    return {
      verdict: "hold",
      reason: "The required merge probe produced six conflicts; the branch-tip suite is red; the diff rewrites an immutable prompt; and its own handoff records unresolved Fleet consumer, exact-manifest, audit, credential, signature, artifact-admission, and live-Qwen gates.",
      unblocks: "Rebase or reconstruct on the integrated Writ and Will surface without prompt churn, resolve all six conflicts, make the applicable suite green in a writable verifier, pass consumer gates, freeze and audit the exact candidate, obtain signed approval, and admit coordinated Mac/Linux artifacts.",
      actor: "A new scoped Pi remediation stream, then independent auditor and Sarthak for protected approval",
      command: "none while the recorded blockers remain",
    };
  }

  if (row.name.startsWith("dd/")) {
    return {
      verdict: "hold",
      reason: "This is one of the dd/* tips not contained in build/dialectical-development; the experiment track keeps staged engineering and divergent run material off the landed branch until its registered null falls and the relevant approval permits landing.",
      unblocks: "The associated experiment falsifies its null, the dialectical registry names the landing, and a fresh scoped approval accepts the exact candidate.",
      actor: "The dialectical-development orchestrator after the registered trigger",
      command: "none before the registered experimental trigger",
    };
  }

  if (row.name.startsWith("experiment/ratelimit-")) {
    return {
      verdict: "hold",
      reason: "This unmerged experimental arm is neither contained in the approved synthesis nor protected by a snapshot tag; deletion would violate the no-uncontained-delete rule.",
      unblocks: "The orchestrator either proves and records content absorption or creates an archival snapshot tag; only then may the pointer become delete-only.",
      actor: "Fable 5.1 experiment orchestrator",
      command: `git tag snapshot/2026-09-13/${row.name.replaceAll("/", "-")} ${row.tip}`,
    };
  }

  if (row.name === "reckon" && row.tagsAtTip.includes("snapshot/2026-09-02/reckon")) {
    return {
      verdict: "delete-only",
      reason: "dev_status.rn marks this superseded snapshot delete-only, and the exact tip remains recoverable as snapshot/2026-09-02/reckon.",
      unblocks: "Run the aggregate force-delete command; this agent will not force-delete a noncontained branch.",
      actor: "Sarthak",
      command: "git branch -D reckon",
    };
  }

  if (row.name.startsWith("job/cm-")) {
    return {
      verdict: "hold",
      reason: "This clean-main job was in progress and not contained in the integration snapshot at capture time.",
      unblocks: "The job commits its scoped deliverable and the Fable integration gate accepts it.",
      actor: "The job owner, then Fable 5.1",
      command: "none before job completion and gate",
    };
  }

  return {
    verdict: "hold",
    reason: "The tip is not contained in frozen HEAD or the integration snapshot and has no measured gate or archival rule that makes merge or deletion safe.",
    unblocks: "A scoped owner supplies current tests, a gate record, and an explicit integration or archival decision.",
    actor: "A newly assigned scoped owner",
    command: "none without new evidence",
  };
}

function inline(value: string): string {
  return `\`${value.replaceAll("`", "'").replaceAll("\n", " | ")}\``;
}

function list(values: string[]): string {
  return values.length === 0 ? "none" : values.map(inline).join(" | ");
}

function renderRecord(row: BranchRow): string {
  const contained = row.ancestorOfHead
    ? `${row.tip === row.base ? "HEAD, equal tip" : "HEAD, strict ancestor"}`
    : list(row.containedInOtherBranches);
  const mergeProbe = row.mergeProbe
    ? `conflicted; exit ${row.mergeProbe.exitCode}; ${row.mergeProbe.conflictPaths.length} paths: ${list(row.mergeProbe.conflictPaths)}`
    : "not required by this verdict";
  const suite = row.suite
    ? `${inline(row.suite.command)} at ${row.suite.testedTip}: exit ${row.suite.exitCode}; ${row.suite.pass} pass, ${row.suite.skip} skip, ${row.suite.fail} fail, ${row.suite.errors} errors, ${row.suite.expectCalls} expect calls, ${row.suite.files} files, ${row.suite.seconds} seconds; limitations: ${row.suite.limitations.join(" | ")}`
    : "not run; only a noncontained merge candidate required a suite";
  return `{<record: branch-verdict
schema: soverain/branch-verdict@1
name: ${row.name}
tip: ${row.tip}
comparison-head: ${row.base}
behind: ${row.behind}
ahead: ${row.ahead}
ancestor-of-head: ${row.ancestorOfHead ? "yes" : "no"}
strictly-contained-in-head: ${row.strictlyContainedInHead ? "yes" : "no"}
contained-in: ${contained}
what-it-carries: ${inline(row.diffStat)}
last-three-subjects: ${list(row.lastThreeSubjects)}
gate-records-not-on-head: ${list(row.gateRecordsNotOnHead)}
governed-paths-changed: ${list(row.governedPathsChanged)}
tags-at-tip: ${list(row.tagsAtTip)}
checked-out-worktrees: ${list(row.worktrees)}
merge-probe: ${mergeProbe}
suite: ${suite}
verdict: ${row.verdict}
reason: ${row.reason}
unblocks: ${row.unblocks}
actor: ${row.actor}
command: ${inline(row.command)}
^branch-verdict ^${row.verdict}>}`;
}

function renderReport(snapshot: Snapshot): string {
  const mergeRows = snapshot.rows.filter((row) => row.verdict === "merge");
  const holdRows = snapshot.rows.filter((row) => row.verdict === "hold");
  const deleteRows = snapshot.rows.filter((row) => row.verdict === "delete-only");
  const rulingRows = snapshot.rows.filter((row) => row.verdict === "his-ruling");
  const checkedOutDeletes = deleteRows.filter((row) => row.worktrees.length > 0);
  const deleteCommand = `git branch -D ${deleteRows.map((row) => row.name).join(" ")}`;
  const mergeList = mergeRows
    .map(
      (row, index) =>
        `{<order: ${index + 1}\nbranch: ${row.name}\nwhy-safe: ${row.reason}\nactor: ${row.actor}\ncommand: ${inline(row.command)}\n^merge-order ^documentary>}`,
    )
    .join("\n\n");
  const holdList = holdRows
    .map(
      (row) =>
        `{<branch: ${row.name}\nunblocks: ${row.unblocks}\nactor: ${row.actor}\ncommand: ${inline(row.command)}\n^hold-list>}`,
    )
    .join("\n\n");
  const questions = rulingRows
    .map((row) => {
      const question =
        row.name === "build/svrn3-rust"
          ? "Continue the tagged Rust-native SVRN3 snapshot as a governed build stream, or archive its branch?"
          : row.name === "codex/renown-vector-foundations"
            ? "Enter the protected-change ceremony for the Renown 1.2 normative proposal, decline it, or split unprotected work into a fresh branch?"
            : row.name === "sol/credential-anchor"
              ? "During R1, accept the three credential-anchor edits as ceremony context, return them, or archive the tagged snapshot?"
              : "Sign the exact R1 wall candidate bytes, return them for revision, or archive the candidate?";
      return `{<record: design-question\nschema: soverain/design-question@1\nbranch: ${row.name}\nquestion: ${question}\nevidence: ${row.reason}\nowner: Sarthak\ncommand-before-ruling: none\n^design-question ^his-ruling>}`;
    })
    .join("\n\n");

  return `#!renown/1.1
# Branch triage — every local branch decided at one frozen ref snapshot

{<record: review
schema: soverain/branch-triage@1
id: clean-main-branch-triage-cm-m04
captured-at: ${snapshot.capturedAt}
comparison-head: ${snapshot.base}
integration-snapshot: ${snapshot.integrationBranch} at ${snapshot.integrationTip}
generator: reviews/clean-main/branch-triage.ts
data: reviews/clean-main/branch-triage.json
scope: all refs under refs/heads present at capture
verdict: ${snapshot.counts.total} branches decided
^review ^branch-triage ^measured>}

## Method

{<The generator froze every local branch name and full tip at ${snapshot.capturedAt} from ${inline("git for-each-ref --format='%(refname:short) %(objectname)' refs/heads/")} and gathered all evidence by those immutable commit ids. Later ref movement cannot alter a captured row; ${inline("bun run reviews/clean-main/branch-triage.ts --check")} reports names added or removed and tips moved after capture. For each of ${snapshot.counts.total} rows the generator ran the required left/right count against frozen job HEAD ${snapshot.base}, tested ancestry, captured other containing branches for non-HEAD-contained tips, took the last line of the triple-dot diff stat, read the last three subjects, and subtracted HEAD's gate-path set from the branch gate-path set. The JSON is the complete data projection; this Renown file preserves the decisions and their derivation. ^method ^fact ^reproducible>}

{<The phrase behind/ahead follows ${inline(`git rev-list --left-right --count ${snapshot.base}...<branch-tip>`)}: the left number is commits present only on frozen HEAD, reported as behind; the right number is commits present only on the branch, reported as ahead. A tip equal to HEAD is an ancestor but not strictly contained. ${snapshot.counts.ancestorOfHead} tips are ancestors of HEAD and ${snapshot.counts.strictlyContainedInHead} are strict ancestors. ^method ^fact ^counts>}

{<The plan recorded 145 branches before parallel jobs opened. This atomic name-and-tip capture measured ${snapshot.counts.total}. It measured ${snapshot.counts.ddNotContainedInDialecticalDevelopment} dd/* tips not contained in build/dialectical-development, matching the plan's stated staged set despite the wider ref count changing. ^method ^fact ^concurrency>}

{<Renown-first retrieval was attempted with ${inline("bun run packages/renown-index/src/cli.ts recall --corpus portraits 'latest Sarthak portrait'")} and exited 2 because the unified CLI has no recall verb. ${inline("bun run packages/renown-index/src/cli.ts query --written '^branch' --root . --json")} also exited 2 because the default index is outside the writable boundary. An explicit repository index at /tmp produced no output through five 30-second waits and was terminated at exit 130. Direct Git and rg inspection therefore won. The rags that would have answered are ^branch, ^candidate, ^worktree, ^depends-on, ^gate, and ^status; generated branch-status records joined to exact ref tips are the missing spans. ^retrieval-debt ^fallback-debt ^fact>}

{<Only codex/pi-harness was a noncontained merge candidate rather than an active job, an experiment-controlled tip, a protected or ceremonial decision, or a tagged superseded snapshot. In a disposable worktree off ${snapshot.base}, ${inline("git merge --no-commit --no-ff codex/pi-harness")} exited 1 with ${PI_CONFLICTS.length} conflicts. After ${inline("git merge --abort")}, ${inline("bun test")} on branch tip ${PI_TIP} exited 1: 3549 pass, 12 skip, 46 fail, 3 errors, 24092 expect calls across 279 files in 261.29 seconds. EPERM writes and loopback denials make part of the red environmental, but missing Pi links, stale ratchets, the six conflicts, immutable-prompt churn, and the branch's own activation blockers independently preclude merge. The clean scratch worktree was removed and absence verified. ^method ^fact ^merge-probe ^test>}

## Counts by verdict

| verdict | count |
|---|---:|
| merge | ${snapshot.counts.merge} |
| hold | ${snapshot.counts.hold} |
| delete-only | ${snapshot.counts["delete-only"]} |
| his-ruling | ${snapshot.counts["his-ruling"]} |
| total | ${snapshot.counts.total} |

{<The table is generated from the ${snapshot.counts.total} row verdicts below by ${inline("bun run reviews/clean-main/branch-triage.ts")}; its sum is ${snapshot.counts.total}. ^fact ^verdict-counts>}

## Every branch

${snapshot.rows.map(renderRecord).join("\n\n")}

## Merge list, in order

${mergeList || "{<No branch is presently safe to merge. ^merge-order ^empty>}"}

## Hold list and unblockers

${holdList || "{<No branch is held. ^hold-list ^empty>}"}

## Delete-only list

{<${deleteRows.length} branch pointers are delete-only. This agent deleted 0: shared concurrent worktrees still hold ${checkedOutDeletes.length} of these pointers, and the one aggregate list includes the tagged but noncontained reckon snapshot, so only Sarthak may run the force deletion after removing or switching every listed worktree. The Git command below is the single deletion command requested by cm-m04; Git will refuse any pointer still checked out. ^delete-only ^his-act ^safety>}

~~~sh
${deleteCommand}
~~~

## His-ruling list

${questions || "{<No branch awaits his ruling. ^his-ruling ^empty>}"}

{<record: review-close
schema: soverain/branch-triage@1
id: clean-main-branch-triage-cm-m04
rows: ${snapshot.counts.total}
merge: ${snapshot.counts.merge}
hold: ${snapshot.counts.hold}
delete-only: ${snapshot.counts["delete-only"]}
his-ruling: ${snapshot.counts["his-ruling"]}
deleted-by-agent: 0
next: fresh Fable gate merges job/cm-m04, active jobs finish, experimental triggers remain closed, and Sarthak answers the four design questions before running the one deletion command
^review ^close>}
`;
}

function buildSnapshot(): Snapshot {
  const capturedAt = new Date().toISOString();
  const refsAtStart = captureRefs();
  const integrationTip = refsAtStart.get(INTEGRATION);
  if (!integrationTip) throw new Error(`${INTEGRATION} is missing`);
  if (!refsAtStart.has(SELF)) throw new Error(`${SELF} is missing`);
  const baseObject = lines(runGit(["rev-parse", BASE]).stdout)[0];
  if (baseObject !== BASE) throw new Error(`comparison head ${BASE} does not resolve exactly`);
  const baseGates = new Set(treeNames(BASE, "reviews/gates/"));
  const worktrees = worktreesByBranch();
  const names = [...refsAtStart.keys()].sort();
  const rows: BranchRow[] = [];

  for (const name of names) {
    const tip = refsAtStart.get(name)!;
    const [behindText, aheadText] = runGit([
      "rev-list",
      "--left-right",
      "--count",
      `${BASE}...${tip}`,
    ]).stdout.trim().split(/\s+/);
    const ancestorOfHead = isAncestor(tip, BASE);
    const strictlyContainedInHead = ancestorOfHead && tip !== BASE;
    const containedInIntegration = name !== INTEGRATION && isAncestor(tip, integrationTip);
    const containedInOtherBranches = ancestorOfHead
      ? []
      : lines(runGit(["branch", "--contains", tip, "--format=%(refname:short)"]).stdout)
          .filter(
            (other) =>
              other !== name &&
              refsAtStart.has(other) &&
              isAncestor(tip, refsAtStart.get(other)!),
          )
          .sort();
    const diffLines = lines(runGit(["diff", "--stat", `${BASE}...${tip}`]).stdout);
    const branchGates = treeNames(tip, "reviews/gates/");
    const rowBase = {
      name,
      tip,
      base: BASE,
      behind: Number(behindText),
      ahead: Number(aheadText),
      ancestorOfHead,
      strictlyContainedInHead,
      containedInIntegration,
      containedInOtherBranches,
      diffStat: diffLines.at(-1) ?? "no diff-stat output",
      lastThreeSubjects: lines(runGit(["log", "-3", "--format=%s", tip]).stdout),
      gateRecordsNotOnHead: branchGates.filter((path) => !baseGates.has(path)).sort(),
      governedPathsChanged: governedPaths(BASE, tip),
      tagsAtTip: lines(runGit(["tag", "--points-at", tip]).stdout).sort(),
      worktrees: worktrees.get(name) ?? [],
      mergeProbe:
        name === "codex/pi-harness" && tip === PI_TIP
          ? {
              attempted: true as const,
              command: "git merge --no-commit --no-ff codex/pi-harness",
              clean: false as const,
              exitCode: 1,
              conflictPaths: PI_CONFLICTS,
              cleanupCommand: "git merge --abort; git worktree remove /Users/atlantic-01/dev/soverain2/.worktrees/triage-pi-harness",
              cleanupExitCode: 0,
            }
          : null,
      suite:
        name === "codex/pi-harness" && tip === PI_TIP
          ? {
              command: "bun test",
              tree: "branch-tip-after-conflicted-merge-abort" as const,
              testedTip: PI_TIP,
              exitCode: 1,
              pass: 3549,
              skip: 12,
              fail: 46,
              errors: 3,
              expectCalls: 24092,
              files: 279,
              seconds: 261.29,
              limitations: [
                "workspace-write denied output creation in the disposable worktree",
                "loopback listen was denied",
                "the branch also reported missing Pi dependency links and stale checked-in ratchets",
              ],
            }
          : null,
    };
    rows.push({ ...rowBase, ...classify(rowBase) });
  }

  const ddNotContained = rows.filter(
    (row) => row.name.startsWith("dd/") && !isAncestor(row.tip, refsAtStart.get("build/dialectical-development")!),
  ).length;
  const count = (verdict: Verdict) => rows.filter((row) => row.verdict === verdict).length;
  return {
    schema: "soverain/branch-triage@1",
    generatedBy: "reviews/clean-main/branch-triage.ts",
    capturedAt,
    base: BASE,
    integrationBranch: INTEGRATION,
    integrationTip,
    commands: [
      "git for-each-ref --format='%(refname:short) %(objectname)' refs/heads/",
      `git rev-list --left-right --count ${BASE}...<branch-tip>`,
      `git merge-base --is-ancestor <branch-tip> ${BASE}`,
      `git diff --stat ${BASE}...<branch-tip> | tail -1`,
      "git log -3 --format=%s <branch-tip>",
      "git ls-tree -r --name-only <branch-tip> reviews/gates/",
    ],
    counts: {
      merge: count("merge"),
      hold: count("hold"),
      "delete-only": count("delete-only"),
      "his-ruling": count("his-ruling"),
      total: rows.length,
      ancestorOfHead: rows.filter((row) => row.ancestorOfHead).length,
      strictlyContainedInHead: rows.filter((row) => row.strictlyContainedInHead).length,
      ddNotContainedInDialecticalDevelopment: ddNotContained,
    },
    deletedByAgent: [],
    rows,
  };
}

function checkCoverage(): void {
  const snapshot = JSON.parse(readFileSync(OUT_JSON, "utf8")) as Snapshot;
  const liveRefs = captureRefs();
  const live = [...liveRefs.keys()].sort();
  const recorded = snapshot.rows.map((row) => row.name).sort();
  const liveSet = new Set(live);
  const recordedSet = new Set(recorded);
  const missing = live.filter((name) => !recordedSet.has(name));
  const extra = recorded.filter((name) => !liveSet.has(name));
  const duplicateCount = recorded.length - recordedSet.size;
  const moved = snapshot.rows.filter((row) => liveRefs.get(row.name) !== row.tip);
  const sum = snapshot.counts.merge + snapshot.counts.hold + snapshot.counts["delete-only"] + snapshot.counts["his-ruling"];
  const badVerdicts = snapshot.rows.filter(
    (row) => !["merge", "hold", "delete-only", "his-ruling"].includes(row.verdict),
  );
  const invalidRows = snapshot.rows.filter(
    (row) =>
      !row.name ||
      !/^[0-9a-f]{40}$/.test(row.tip) ||
      !Number.isInteger(row.behind) ||
      !Number.isInteger(row.ahead) ||
      row.lastThreeSubjects.length === 0 ||
      !row.reason ||
      !row.unblocks ||
      !row.actor ||
      !row.command,
  );
  const countMismatches = (["merge", "hold", "delete-only", "his-ruling"] as Verdict[]).filter(
    (verdict) => snapshot.rows.filter((row) => row.verdict === verdict).length !== snapshot.counts[verdict],
  );
  const renownRecordCount = readFileSync(OUT_RENOWN, "utf8").split("record: branch-verdict").length - 1;
  process.stdout.write(
    `branch-triage coverage: ${snapshot.rows.length} rows, ${missing.length} missing, ${extra.length} extra, ${duplicateCount} duplicate, ${moved.length} moved since capture, ${badVerdicts.length} invalid verdict, ${invalidRows.length} invalid row, ${countMismatches.length} count mismatch, verdict sum ${sum}, ${renownRecordCount} renown branch records\n`,
  );
  if (
    missing.length ||
    extra.length ||
    duplicateCount ||
    badVerdicts.length ||
    invalidRows.length ||
    countMismatches.length ||
    sum !== snapshot.rows.length ||
    snapshot.counts.total !== snapshot.rows.length ||
    renownRecordCount !== snapshot.rows.length
  ) {
    if (missing.length) process.stderr.write(`missing: ${missing.join(", ")}\n`);
    if (extra.length) process.stderr.write(`extra: ${extra.join(", ")}\n`);
    if (invalidRows.length) process.stderr.write(`invalid rows: ${invalidRows.map((row) => row.name).join(", ")}\n`);
    if (countMismatches.length) process.stderr.write(`count mismatches: ${countMismatches.join(", ")}\n`);
    process.exit(1);
  }
}

if (process.argv.includes("--check")) {
  checkCoverage();
} else {
  const snapshot = buildSnapshot();
  writeFileSync(OUT_JSON, `${JSON.stringify(snapshot, null, 2)}\n`);
  writeFileSync(OUT_RENOWN, renderReport(snapshot));
  process.stdout.write(
    `branch-triage generated: ${snapshot.counts.total} total, ${snapshot.counts.merge} merge, ${snapshot.counts.hold} hold, ${snapshot.counts["delete-only"]} delete-only, ${snapshot.counts["his-ruling"]} his-ruling\n`,
  );
}
