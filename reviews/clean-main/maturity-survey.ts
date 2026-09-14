import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";

type Level = "complete" | "beta" | "alpha" | "experiment";

type CommandResult = {
  command: string;
  exitCode: number;
  seconds: number;
  timedOut: boolean;
  output: string;
};

type SuiteResult = {
  pass: number;
  fail: number;
  skip: number;
  seconds: number;
  command: string;
  exitCode: number;
  timedOut: boolean;
  failures: string[];
  knownBaselineFailures: string[];
  newFailures: string[];
  diagnostic: string;
};

type CheckResult = {
  pass: boolean;
  seconds: number;
  command: string;
  exitCode: number;
  diagnostic: string;
};

type RustResult = SuiteResult & { manifest: string };

type GateEvidence = {
  path: string;
  verdict: "approve" | "block" | "mixed" | "unknown";
  qualifying: boolean;
};

type MaturityRow = {
  path: string;
  kind: string;
  level: Level;
  confidence: number;
  suite: SuiteResult;
  tsc: (CheckResult & { referenced: true }) | { referenced: false };
  rust: RustResult[];
  gates: string[];
  qualifyingGates: string[];
  gateEvidence: GateEvidence[];
  consumers: string[];
  adrs: string[];
  proposedAdrs: string[];
  readme: boolean;
  readmePath: string | null;
  readmeClaim: string;
  readmeCheck: CheckResult | null;
  readmeProblems: string[];
  readmeHasVerification: boolean;
  documentedCliWorkflow: boolean;
  claimsBeyondRun: string[];
  moveUp: string;
  measuredAt: { commit: string; time: string };
};

const root = resolve(import.meta.dir, "../..");
const outputJson = join(root, "reviews/clean-main/maturity-survey.json");
const outputRenown = join(root, "reviews/clean-main/maturity-survey.rn");
const timeoutMs = 15 * 60 * 1000;
const ignoredDirectoryNames = new Set([".git", "dist", "node_modules", "target", "type-change-candidates"]);
const baselinePatterns: RegExp[] = [
  /\bwill\b/i,
  /attention pool/i,
  /\bG10\b/,
  /linux bootstrap|bootstrap.*linux/i,
  /VS Code.*first.run|first.run.*VS Code|VSC-(?:REACH|INSTALL|REGISTRY|CORPUS)|vscode-doc-claims/i,
];
const experimentPaths = new Set([
  "5.6-sol_analysis",
  "agents",
  "d2f",
  "fable_analysis",
  "genAI-tradeoffs",
  "ideas",
  "memore",
  "prompts",
  "renown",
  "renown-agent-logs",
  "typeset",
]);

function normalizedPath(path: string): string {
  return path.split(sep).join("/");
}

function shellWord(value: string): string {
  return /^[A-Za-z0-9_./:@+-]+$/.test(value) ? value : `'${value.replaceAll("'", `'\\''`)}'`;
}

async function runCommand(argv: string[], cwd = root, extraEnv: Record<string, string> = {}): Promise<CommandResult> {
  const started = performance.now();
  const processHandle = Bun.spawn(argv, {
    cwd,
    env: { ...process.env, ...extraEnv },
    stdout: "pipe",
    stderr: "pipe",
  });
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    processHandle.kill("SIGTERM");
  }, timeoutMs);
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(processHandle.stdout).text(),
    new Response(processHandle.stderr).text(),
    processHandle.exited,
  ]);
  clearTimeout(timer);
  return {
    command: argv.map(shellWord).join(" "),
    exitCode,
    seconds: Number(((performance.now() - started) / 1000).toFixed(3)),
    timedOut,
    output: `${stdout}${stderr}`,
  };
}

function lastSummaryCount(output: string, word: "pass" | "fail" | "skip"): number {
  const matches = [...output.matchAll(new RegExp(`(?:^|\\n)\\s*(\\d+)\\s+${word}(?:ed)?\\b`, "gi"))];
  return matches.length === 0 ? 0 : Number(matches.at(-1)?.[1] ?? 0);
}

function diagnostic(output: string): string {
  return output
    .split("\n")
    .map((line) => line.trimEnd())
    .filter((line) => line.trim().length > 0)
    .slice(-12)
    .join("\n")
    .slice(0, 2400);
}

function bunFailureNames(output: string, exitCode: number): string[] {
  const names: string[] = [];
  for (const line of output.split("\n")) {
    const matched = line.match(/^\s*\(fail\)\s+(.+?)(?:\s+\[\d+(?:\.\d+)?(?:ms|s)\])?\s*$/);
    if (matched?.[1]) names.push(matched[1].trim());
  }
  if (names.length === 0 && exitCode !== 0 && /filters did not match any test files/i.test(output)) {
    names.push("no test files matched");
  }
  return [...new Set(names)].sort();
}

function rustFailureNames(output: string, exitCode: number): string[] {
  const names: string[] = [];
  for (const line of output.split("\n")) {
    const failedTest = line.match(/^test\s+(.+?)\s+\.\.\.\s+FAILED\s*$/);
    if (failedTest?.[1]) names.push(failedTest[1].trim());
  }
  if (names.length === 0 && exitCode !== 0) {
    const buildFailure = output
      .split("\n")
      .map((line) => line.trim())
      .find((line) => /(?:resource path .*doesn't exist|error: could not compile|error: failed to)/i.test(line));
    names.push(buildFailure ?? `cargo exited ${exitCode} before naming a failing test`);
  }
  return [...new Set(names)].sort();
}

function suiteResult(result: CommandResult, rust = false): SuiteResult {
  let pass = lastSummaryCount(result.output, "pass");
  let fail = lastSummaryCount(result.output, "fail");
  let skip = lastSummaryCount(result.output, "skip");
  if (rust) {
    pass = 0;
    fail = 0;
    skip = 0;
    for (const match of result.output.matchAll(/test result: \w+\. (\d+) passed; (\d+) failed; (\d+) ignored;/g)) {
      pass += Number(match[1]);
      fail += Number(match[2]);
      skip += Number(match[3]);
    }
  }
  const failures = rust ? rustFailureNames(result.output, result.exitCode) : bunFailureNames(result.output, result.exitCode);
  const knownBaselineFailures = failures.filter((name) => baselinePatterns.some((pattern) => pattern.test(name)));
  const newFailures = failures.filter((name) => !knownBaselineFailures.includes(name));
  return {
    pass,
    fail,
    skip,
    seconds: result.seconds,
    command: result.command,
    exitCode: result.exitCode,
    timedOut: result.timedOut,
    failures,
    knownBaselineFailures,
    newFailures,
    diagnostic: diagnostic(result.output),
  };
}

function directDirectories(parent: string): string[] {
  const absolute = join(root, parent);
  if (!existsSync(absolute)) return [];
  return readdirSync(absolute, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
    .map((entry) => `${parent}/${entry.name}`)
    .sort();
}

function projectInventory(): string[] {
  const required = [
    ...directDirectories("packages"),
    ...directDirectories("products"),
    ...directDirectories("research"),
    "fleet",
    "fleet/findability",
    "catscript",
    "dialectic",
    "rags",
    "souls",
    "d2f",
    "memore",
    "typeset",
    "renown",
    "agents",
  ];
  const covered = new Set(required);
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith(".") || ignoredDirectoryNames.has(entry.name)) continue;
    const path = entry.name;
    if (covered.has(path)) continue;
    if (
      existsSync(join(root, path, "package.json")) ||
      existsSync(join(root, path, "README.md")) ||
      existsSync(join(root, path, "README.rn")) ||
      existsSync(join(root, path, "README"))
    ) {
      required.push(path);
    }
  }
  return [...new Set(required)].sort();
}

function walkFiles(start: string): string[] {
  if (!existsSync(start)) return [];
  const files: string[] = [];
  const pending = [start];
  while (pending.length > 0) {
    const current = pending.pop()!;
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      if (entry.isDirectory() && ignoredDirectoryNames.has(entry.name)) continue;
      const absolute = join(current, entry.name);
      if (entry.isDirectory()) pending.push(absolute);
      else if (entry.isFile()) files.push(absolute);
    }
  }
  return files.sort();
}

function readmeFor(path: string): string | null {
  for (const name of ["README.md", "README.rn", "README"]) {
    const candidate = join(root, path, name);
    if (existsSync(candidate)) return normalizedPath(relative(root, candidate));
  }
  return null;
}

function stripLeadingRecord(text: string): string {
  const start = text.indexOf("{<");
  if (start < 0 || !text.slice(start + 2).trimStart().startsWith("record:")) return text;
  let depth = 0;
  for (let index = start; index < text.length - 1; index += 1) {
    const pair = text.slice(index, index + 2);
    if (pair === "{<") {
      depth += 1;
      index += 1;
    } else if (pair === ">}") {
      depth -= 1;
      index += 1;
      if (depth === 0) return `${text.slice(0, start)}${text.slice(index + 1)}`;
    }
  }
  return text;
}

function firstClaim(path: string | null): string {
  if (path === null) return "no README";
  let text = readFileSync(join(root, path), "utf8").replace(/^#!renown\/1\.1\s*/u, "");
  text = stripLeadingRecord(text);
  const lines = text.split("\n");
  let inFence = false;
  const blocks: string[] = [];
  let block: string[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith("```")) {
      inFence = !inFence;
      continue;
    }
    if (inFence || trimmed.startsWith("#") || trimmed.startsWith("<!--")) continue;
    if (trimmed.length === 0) {
      if (block.length > 0) {
        blocks.push(block.join(" "));
        block = [];
      }
      continue;
    }
    block.push(trimmed);
  }
  if (block.length > 0) blocks.push(block.join(" "));
  const selected = blocks.find((item) => !item.startsWith("record:")) ?? "no readable first sentence";
  const cleaned = selected
    .replaceAll("{<", "")
    .replaceAll(">}", "")
    .replace(/\s+\^[A-Za-z][A-Za-z0-9-]*(?:\([^)]*\)|\[[^\]]*\])?/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const sentence = cleaned.match(/^.*?(?:[.!?](?=\s|$)|$)/)?.[0]?.trim() ?? cleaned;
  return sentence.slice(0, 900);
}

function packageName(path: string): string | null {
  const manifest = join(root, path, "package.json");
  if (!existsSync(manifest)) return null;
  try {
    const parsed = JSON.parse(readFileSync(manifest, "utf8")) as { name?: unknown };
    return typeof parsed.name === "string" ? parsed.name : null;
  } catch {
    return null;
  }
}

function kindFor(path: string): string {
  if (path.startsWith("packages/")) return "package";
  if (path.startsWith("products/")) return "product";
  if (path.startsWith("research/")) return "research-program";
  if (path === "fleet") return "control-plane";
  if (path === "fleet/findability") return "benchmark";
  if (["dialectic", "rags", "souls"].includes(path)) return "dialectical-corpus";
  return "top-level-project";
}

function matchProject(content: string, path: string, specifier: string | null): boolean {
  if (specifier !== null && content.includes(specifier)) return true;
  if (path.includes("/")) return content.includes(path);
  return content.includes(`${path}/`) || content.includes(`\`${path}\``);
}

function gateVerdict(content: string): GateEvidence["verdict"] {
  const decisive = content
    .split("\n")
    .slice(0, 15)
    .filter(
      (line) =>
        /^\s*verdict:/i.test(line) ||
        /\*\*[^*]*(?:APPROV(?:E|ED|AL)|BLOCK(?:ED)?|RETURN(?:ED)?|REJECT(?:ED)?)/i.test(line) ||
        /both returned\s+\*\*APPROV/i.test(line),
    )
    .join("\n");
  const approve = /\bAPPROV(?:E|ED|AL)(?:-WITH-FINDINGS| WITH (?:AMENDMENTS|FINDINGS))?\b/i.test(decisive);
  const block = /\b(?:BLOCK|BLOCKED|REJECT|REJECTED|RETURN|RETURNED-FOR)\b/i.test(decisive);
  if (approve && block) return "mixed";
  if (approve) return "approve";
  if (block) return "block";
  return "unknown";
}

function gateQualifies(content: string, path: string, specifier: string | null): boolean {
  const header = content.split("\n").slice(0, 30).join("\n");
  const escapedPath = path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const explicitlyOutsideDelta = new RegExp(
    `${escapedPath}[^\\n]{0,80}(?:—|-|:)\\s*0 files\\b`,
    "i",
  ).test(header);
  if (explicitlyOutsideDelta) return false;
  if (matchProject(header, path, specifier)) return true;
  if (["dialectic", "rags", "souls"].includes(path) && /\bdialectical-development\b/i.test(header)) return true;
  if (path.includes("/")) return false;
  const stem = path === "dialectic" ? "dialectic(?:al)?" : path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`\\b${stem}\\b`, "i").test(header);
}

function gateOrderKey(name: string): string {
  const stem = name.replace(/\.(?:md|rn)$/, "");
  const revision = stem.match(/^(.*)-(\d+)$/);
  return revision === null ? `${stem}\u000000000000` : `${revision[1]}\u0000${revision[2]!.padStart(8, "0")}`;
}

function gateRecords(path: string, specifier: string | null): GateEvidence[] {
  const directory = join(root, "reviews/gates");
  if (!existsSync(directory)) return [];
  return readdirSync(directory)
    .filter((name) => name !== "README.rn" && statSync(join(directory, name)).isFile())
    .sort((left, right) => gateOrderKey(left).localeCompare(gateOrderKey(right)))
    .flatMap((name) => {
      const content = readFileSync(join(directory, name), "utf8");
      if (!matchProject(content, path, specifier)) return [];
      return [
        {
          path: `reviews/gates/${name}`,
          verdict: gateVerdict(content),
          qualifying: gateQualifies(content, path, specifier),
        },
      ];
    });
}

function adrRecords(path: string, specifier: string | null): { paths: string[]; proposed: string[] } {
  const directory = join(root, "adr");
  const rows = readdirSync(directory)
    .filter((name) => statSync(join(directory, name)).isFile())
    .sort()
    .flatMap((name) => {
      const content = readFileSync(join(directory, name), "utf8");
      if (!matchProject(content, path, specifier)) return [];
      const firstTwelve = content.split("\n").slice(0, 12).join("\n");
      return [{ path: `adr/${name}`, proposed: /\bProposed\b/i.test(firstTwelve) }];
    });
  return {
    paths: rows.map((row) => row.path),
    proposed: rows.filter((row) => row.proposed).map((row) => row.path),
  };
}

const importFiles = ["packages", "products", "fleet"]
  .flatMap((path) => walkFiles(join(root, path)))
  .filter((path) => /\.(?:[cm]?[jt]sx?|json|rs|py|rn|md)$/.test(path))
  .filter((path) => statSync(path).size <= 2_000_000);

function consumersFor(path: string, specifier: string | null): string[] {
  const base = basename(path);
  const escapedSpecifier = specifier?.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") ?? null;
  const specifierPattern = escapedSpecifier === null
    ? null
    : new RegExp(`(?:from\\s*|import\\s*\\(|require\\s*\\()\\s*["']${escapedSpecifier}(?:/[^"']*)?["']`);
  const relativePatterns = path.startsWith("packages/")
    ? [new RegExp(`packages/${base}/`), new RegExp(`(?:^|/)${base}/src/`)]
    : [new RegExp(path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "/")];
  const projectRoot = `${normalizedPath(join(root, path))}/`;
  const consumers: string[] = [];
  for (const file of importFiles) {
    const normalized = normalizedPath(file);
    if (normalized.startsWith(projectRoot)) continue;
    const content = readFileSync(file, "utf8");
    const lines = content.split("\n").filter((line) => /\b(?:import|from|require)\b/.test(line));
    if (
      lines.some((line) =>
        (specifierPattern !== null && specifierPattern.test(line)) || relativePatterns.some((pattern) => pattern.test(line)),
      )
    ) {
      consumers.push(normalizedPath(relative(root, file)));
    }
  }
  return [...new Set(consumers)].sort();
}

function referencedProjects(): Set<string> {
  const parsed = JSON.parse(readFileSync(join(root, "tsconfig.json"), "utf8")) as {
    references?: Array<{ path?: string }>;
  };
  return new Set(
    (parsed.references ?? [])
      .map((entry) => entry.path?.replace(/^\.\//, ""))
      .filter((path): path is string => typeof path === "string"),
  );
}

function cargoManifests(path: string): string[] {
  return walkFiles(join(root, path))
    .filter((file) => basename(file) === "Cargo.toml")
    .map((file) => normalizedPath(relative(root, file)));
}

function readmeHasVerification(readmePath: string | null): boolean {
  if (readmePath === null) return false;
  const content = readFileSync(join(root, readmePath), "utf8");
  return /(?:^|`)\s*(?:bun|cargo|python3?|uv|npm)\s+[^\n`]*(?:test|check|verify|build|typecheck|lint)/im.test(content);
}

function documentedCliWorkflow(path: string, readmePath: string | null): boolean {
  if (readmePath === null) return false;
  const names = new Set<string>();
  const directManifest = join(root, path, "package.json");
  if (existsSync(directManifest)) {
    try {
      const parsed = JSON.parse(readFileSync(directManifest, "utf8")) as { bin?: unknown };
      if (typeof parsed.bin === "string") {
        const name = packageName(path);
        if (name !== null) names.add(name.replace(/^@[^/]+\//, ""));
      } else if (parsed.bin !== null && typeof parsed.bin === "object") {
        for (const name of Object.keys(parsed.bin as Record<string, unknown>)) names.add(name);
      }
    } catch {
      names.clear();
    }
  }
  try {
    const rootManifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as {
      scripts?: Record<string, unknown>;
    };
    for (const [name, command] of Object.entries(rootManifest.scripts ?? {})) {
      if (typeof command === "string" && command.includes(path) && /(?:^|\/)cli\.[cm]?[jt]s\b/.test(command)) names.add(name);
    }
  } catch {
    names.clear();
  }
  const content = readFileSync(join(root, readmePath), "utf8");
  return [...names].some((name) => {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(?:bun\\s+run\\s+|bunx\\s+|npm\\s+run\\s+|^|\`)${escaped}(?:\\s|\`|$)`, "m").test(content);
  });
}

function latestGateIsUncured(gates: GateEvidence[]): boolean {
  const decisive = gates.filter(
    (gate) => gate.qualifying && gate.verdict !== "unknown" && gate.verdict !== "mixed",
  );
  return decisive.at(-1)?.verdict === "block";
}

function classification(input: {
  path: string;
  suite: SuiteResult;
  tsc: MaturityRow["tsc"];
  rust: RustResult[];
  gates: GateEvidence[];
  consumers: string[];
  readme: boolean;
  readmeProblems: string[];
  proposedAdrs: string[];
  readmeHasVerification: boolean;
  documentedCliWorkflow: boolean;
}): { level: Level; confidence: number; moveUp: string } {
  const isExperiment = input.path.startsWith("research/") || experimentPaths.has(input.path);
  if (isExperiment) {
    return {
      level: "experiment",
      confidence: input.path.startsWith("research/") ? 0.99 : 0.95,
      moveUp: "A product commitment with a runnable artifact, an owned green suite, and an approving gate.",
    };
  }
  const tscGreen = !input.tsc.referenced || input.tsc.pass;
  const rustGreen = input.rust.every((run) => run.exitCode === 0 && run.fail === 0);
  const suiteGreen = input.suite.exitCode === 0 && input.suite.fail === 0 && input.suite.pass > 0;
  const approvingGate = input.gates.some((gate) => gate.qualifying && gate.verdict === "approve");
  const uncuredGate = latestGateIsUncured(input.gates);
  const hasUse = input.consumers.length > 0 || input.documentedCliWorkflow;
  if (
    suiteGreen &&
    tscGreen &&
    rustGreen &&
    approvingGate &&
    !uncuredGate &&
    input.readme &&
    input.readmeProblems.length === 0 &&
    input.readmeHasVerification &&
    hasUse &&
    input.proposedAdrs.length === 0
  ) {
    return {
      level: "complete",
      confidence: 0.9,
      moveUp: "A later isolated suite and gate preserving the same evidence at a newer commit.",
    };
  }
  if (suiteGreen && tscGreen && rustGreen && approvingGate && !uncuredGate) {
    const reason = input.proposedAdrs[0]
      ? `Ratification of ${input.proposedAdrs[0]}.`
      : !input.readme || input.readmeProblems.length > 0
        ? "A direct, valid README that states what the project is and how to verify it."
        : !input.readmeHasVerification
          ? "A README verification command that a fresh checkout can run."
          : "One in-tree consumer or a documented runnable CLI workflow.";
    return { level: "beta", confidence: 0.9, moveUp: reason };
  }
  if (input.suite.pass === 0 && input.suite.fail === 0) {
    return { level: "alpha", confidence: 0.9, moveUp: "Add and pass an owned test suite for this project." };
  }
  if (input.suite.newFailures.length > 0) {
    return {
      level: "alpha",
      confidence: 0.99,
      moveUp: `Cure the new suite failure ${JSON.stringify(input.suite.newFailures[0])} and obtain a green approving gate.`,
    };
  }
  if (input.suite.failures.length > 0 || input.suite.fail > 0) {
    const name = input.suite.failures[0] ?? `${input.suite.fail} unnamed failing test(s)`;
    return {
      level: "alpha",
      confidence: 0.98,
      moveUp: `Cure the suite failure ${JSON.stringify(name)} and obtain a green approving gate.`,
    };
  }
  const failedRust = input.rust.find((run) => run.exitCode !== 0 || run.fail > 0);
  if (failedRust) {
    return {
      level: "alpha",
      confidence: 0.98,
      moveUp: `Make the offline Rust suite green at ${failedRust.manifest}.`,
    };
  }
  if (input.tsc.referenced && !input.tsc.pass) {
    return { level: "alpha", confidence: 0.98, moveUp: "Make the referenced TypeScript project pass tsc with no emit." };
  }
  if (uncuredGate) {
    return { level: "alpha", confidence: 0.95, moveUp: "Cure the latest returned gate and obtain an isolated approval." };
  }
  return { level: "alpha", confidence: 0.85, moveUp: "Obtain an isolated approving gate over the measured green suite." };
}

function readmeProblems(
  path: string,
  readmePath: string | null,
  check: CheckResult | null,
  hasVerification: boolean,
): string[] {
  if (readmePath === null) return [];
  const problems: string[] = [];
  if (readmePath.endsWith(".rn") && !readFileSync(join(root, readmePath), "utf8").startsWith("#!renown/1.1\n")) {
    problems.push("README.rn lacks the required Renown 1.1 byte-zero directive");
  }
  if (check !== null && !check.pass) problems.push("README fails renown check with the markdown profile");
  if (path === "catscript") problems.push("the first sentence instructs a future agent instead of describing present implementation status");
  if (!hasVerification) problems.push("README does not say how to verify the project");
  return [...new Set(problems)];
}

function claimsBeyondRun(path: string, suite: SuiteResult, rust: RustResult[]): string[] {
  const claims: string[] = [];
  if (path === "catscript" && (suite.exitCode !== 0 || suite.pass === 0)) {
    claims.push("The README commissions a production language while the owned suite does not establish that claim.");
  }
  if (path === "doors" && suite.pass === 0) {
    claims.push("The README says each door executes under test, while `bun test doors` discovers no owned test.");
  }
  if (path === "conformance" && (suite.exitCode !== 0 || suite.fail > 0)) {
    claims.push("package.json calls this the always-run invariant suite, while this run is red.");
  }
  if (path === "products/darksight" && rust.some((run) => run.exitCode !== 0 || run.fail > 0)) {
    claims.push("The README calls Darksight standalone, while its Rust application suite is not green offline.");
  }
  if (
    ["fleet", "products/reckon", "products/shore", "products/winnow"].includes(path) &&
    (suite.exitCode !== 0 || suite.fail > 0)
  ) {
    claims.push("The README describes a present artifact, while this owned suite run is red.");
  }
  return claims;
}

function oneLine(value: string): string {
  return value.replaceAll("{<", "⟦").replaceAll(">}", "⟧").replace(/\s+/g, " ").trim();
}

function listText(items: string[]): string {
  return items.length === 0 ? "none" : items.join(" | ");
}

function renderRenown(rows: MaturityRow[], startedAt: string, commit: string): string {
  const counts = Object.fromEntries(
    (["complete", "beta", "alpha", "experiment"] as Level[]).map((level) => [level, rows.filter((row) => row.level === level).length]),
  ) as Record<Level, number>;
  const missing = rows.filter((row) => !row.readme).map((row) => row.path);
  const wrong = rows.filter((row) => row.readmeProblems.length > 0).map((row) => `${row.path} (${row.readmeProblems.join("; ")})`);
  const overclaims = rows
    .filter((row) => row.claimsBeyondRun.length > 0)
    .map((row) => `${row.path} (${row.claimsBeyondRun.join("; ")})`);
  const newFailures = rows.flatMap((row) => [
    ...row.suite.newFailures.map((failure) => `${row.path}: ${failure}`),
    ...row.rust.flatMap((run) => run.newFailures.map((failure) => `${row.path} (${run.manifest}): ${failure}`)),
  ]);
  const lines: string[] = [
    "#!renown/1.1",
    "# Maturity survey — every named project measured, not remembered",
    "",
    "{<record: maturity-survey",
    "schema: soverain/maturity-survey@1",
    `measured-at: ${commit}, ${startedAt}`,
    `rows: ${rows.length}`,
    `counts: complete ${counts.complete} | beta ${counts.beta} | alpha ${counts.alpha} | experiment ${counts.experiment}`,
    "method: one dedicated branch worktree with dependencies installed; one `bun test <path>` command per row; referenced TypeScript projects checked with `bunx tsc -p <path> --pretty false --noEmit`; Rust manifests checked with `cargo test --offline --manifest-path <manifest>` and target output isolated under `/tmp/cm-x02-maturity-cargo`",
    "definitions: complete requires a green owned suite, an approving gate, a direct valid README, a consumer or documented workflow, and no governing Proposed ADR; beta has green suite and gate but misses one complete criterion or remains Proposed; alpha has a red or absent owned suite, a failed build, an uncured gate, or no approving gate; experiment is a research program, one-shot, dataset, proposal, or draft corpus without a product commitment",
    "^maturity-survey ^measured ^reading>}",
    "",
    `{<The measured distribution is complete ${counts.complete}, beta ${counts.beta}, alpha ${counts.alpha}, experiment ${counts.experiment}, across ${rows.length} rows. These are counts emitted by \`bun run reviews/clean-main/maturity-survey.ts\` in this job. ^fact ^counts>}`,
    "",
    `{<README missing: ${oneLine(listText(missing))}. ^finding ^readme-missing>}`,
    "",
    `{<README wrong: ${oneLine(listText(wrong))}. ^finding ^readme-wrong>}`,
    "",
    `{<Own records claim more than the measured run shows: ${oneLine(listText(overclaims))}. ^finding ^claim-exceeds-run>}`,
    "",
    `{<New failing names outside the supplied eleven-red baseline classes: ${oneLine(listText(newFailures))}. The list includes no-test matches and offline Rust failures as named by this run. ^finding ^new-reds>}`,
    "",
    "{<record: retrieval-debt",
    "asked: which directories are distinct runnable projects, packages, products, research programs, or documented top-level tools",
    "renown-first: `bun run packages/renown-index/src/cli.ts query --written '^portrait'` exited 2 because the default index database rejected open-time pragmas",
    "fallback: `rg --files` plus a depth-bounded filesystem inventory returned the deterministic candidate set",
    "why-structure-could-not-answer: the query could not open its default database, and the fallback metadata lives as directory shape rather than project rags",
    "rags-that-would-answer: `^project`, `^package`, `^product`, `^research-program`, `^project-root`",
    "spans-that-should-carry-them: every direct project README definition and every package.json description; the root documentation index should carry one child edge per surveyed path",
    "^retrieval-debt ^renown-first ^fallback-outperformed>}",
    "",
  ];
  for (const row of rows) {
    const tsc = row.tsc.referenced
      ? `${row.tsc.pass ? "pass" : "fail"}, exit ${row.tsc.exitCode}, ${row.tsc.seconds.toFixed(3)} seconds, \`${row.tsc.command}\``
      : "not in root tsconfig references";
    const rust = row.rust.length === 0
      ? "none"
      : row.rust
          .map(
            (run) =>
              `${run.manifest}: ${run.pass} pass / ${run.fail} fail / ${run.skip} skip in ${run.seconds.toFixed(3)} seconds, exit ${run.exitCode}, failures ${listText(run.failures)}, \`${run.command}\``,
          )
          .join(" | ");
    const readme = row.readmePath === null ? "missing" : `present at ${row.readmePath}`;
    const readmeCheck = row.readmeCheck === null
      ? "not run"
      : `${row.readmeCheck.pass ? "pass" : "fail"}, exit ${row.readmeCheck.exitCode}, ${row.readmeCheck.seconds.toFixed(3)} seconds, \`${row.readmeCheck.command}\``;
    const gateEvidence = row.gateEvidence.map(
      (gate) => `${gate.path}: ${gate.verdict}, ${gate.qualifying ? "qualifying subject" : "reference only"}`,
    );
    lines.push(
      "{<record: maturity-row",
      `path: ${row.path}`,
      `kind: ${row.kind}`,
      `claim: ${oneLine(row.readmeClaim)}`,
      `readme: ${oneLine(readme)}`,
      `readme-check: ${oneLine(readmeCheck)}`,
      `readme-problems: ${oneLine(listText(row.readmeProblems))}`,
      `readme-verification-command: ${row.readmeHasVerification ? "yes" : "no"}`,
      `documented-cli-workflow: ${row.documentedCliWorkflow ? "yes" : "no"}`,
      `suite: ${row.suite.pass} pass / ${row.suite.fail} fail / ${row.suite.skip} skip in ${row.suite.seconds.toFixed(3)} seconds, exit ${row.suite.exitCode}, \`${row.suite.command}\``,
      `suite-failures: ${oneLine(listText(row.suite.failures))}`,
      `baseline-known-failures: ${oneLine(listText(row.suite.knownBaselineFailures))}`,
      `new-failures: ${oneLine(listText(row.suite.newFailures))}`,
      `tsc: ${oneLine(tsc)}`,
      `rust: ${oneLine(rust)}`,
      `gates: ${oneLine(listText(row.gates))}`,
      `gate-evidence: ${oneLine(listText(gateEvidence))}`,
      `isolated-qualifying-gates: ${oneLine(listText(row.qualifyingGates))}`,
      `consumers: ${oneLine(listText(row.consumers))}`,
      `adrs: ${oneLine(listText(row.adrs))}`,
      `proposed-adrs: ${oneLine(listText(row.proposedAdrs))}`,
      `level: ${row.level}`,
      `confidence: ${row.confidence}`,
      `one-fact-that-would-move-it-up: ${oneLine(row.moveUp)}`,
      `measured-at: ${row.measuredAt.commit}, ${row.measuredAt.time}`,
      `^maturity-row ^${row.level} ^confidence[${row.confidence}]>}`,
      "",
    );
  }
  lines.push(
    "{<record: maturity-survey-close",
    "schema: soverain/maturity-survey@1",
    `rows: ${rows.length}`,
    `counts: complete ${counts.complete} | beta ${counts.beta} | alpha ${counts.alpha} | experiment ${counts.experiment}`,
    "^maturity-survey ^close>}",
    "",
  );
  return lines.join("\n");
}

async function main(): Promise<void> {
  const startedAt = new Date().toISOString();
  const commitResult = await runCommand(["git", "rev-parse", "HEAD"]);
  if (commitResult.exitCode !== 0) throw new Error(`git rev-parse failed: ${commitResult.output}`);
  const commit = commitResult.output.trim();
  const inventory = projectInventory();
  const references = referencedProjects();
  const cargoAvailable = Bun.which("cargo") !== null;
  const rows: MaturityRow[] = [];
  console.log(`inventory ${inventory.length} row(s), commit ${commit}`);
  for (const [index, path] of inventory.entries()) {
    console.log(`[${index + 1}/${inventory.length}] bun test ${path}`);
    const suite = suiteResult(await runCommand(["bun", "test", path]));
    const specifier = packageName(path);
    let tsc: MaturityRow["tsc"] = { referenced: false };
    if (references.has(path)) {
      const result = await runCommand(["bunx", "tsc", "-p", path, "--pretty", "false", "--noEmit"]);
      tsc = {
        referenced: true,
        pass: result.exitCode === 0,
        seconds: result.seconds,
        command: result.command,
        exitCode: result.exitCode,
        diagnostic: diagnostic(result.output),
      };
    }
    const rust: RustResult[] = [];
    for (const manifest of cargoManifests(path)) {
      if (!cargoAvailable) {
        rust.push({
          manifest,
          pass: 0,
          fail: 0,
          skip: 0,
          seconds: 0,
          command: `cargo test --offline --manifest-path ${manifest}`,
          exitCode: 127,
          timedOut: false,
          failures: ["cargo is not present"],
          knownBaselineFailures: [],
          newFailures: ["cargo is not present"],
          diagnostic: "cargo is not present",
        });
        continue;
      }
      console.log(`  cargo test --offline ${manifest}`);
      const target = `/tmp/cm-x02-maturity-cargo/${manifest.replaceAll("/", "-").replace(/\.toml$/, "")}`;
      const result = await runCommand(
        ["cargo", "test", "--offline", "--manifest-path", manifest],
        root,
        { CARGO_TARGET_DIR: target },
      );
      rust.push({ manifest, ...suiteResult(result, true) });
    }
    const readmePath = readmeFor(path);
    let readmeCheck: CheckResult | null = null;
    if (readmePath !== null) {
      const result = await runCommand([
        "bun",
        "run",
        "packages/renown-index/src/cli.ts",
        "check",
        readmePath,
        "--profile",
        "markdown",
      ]);
      readmeCheck = {
        pass: result.exitCode === 0,
        seconds: result.seconds,
        command: result.command,
        exitCode: result.exitCode,
        diagnostic: diagnostic(result.output),
      };
    }
    const verification = readmeHasVerification(readmePath);
    const cliWorkflow = documentedCliWorkflow(path, readmePath);
    const problems = readmeProblems(path, readmePath, readmeCheck, verification);
    const gates = gateRecords(path, specifier);
    const adrs = adrRecords(path, specifier);
    const consumers = consumersFor(path, specifier);
    const decided = classification({
      path,
      suite,
      tsc,
      rust,
      gates,
      consumers,
      readme: readmePath !== null,
      readmeProblems: problems,
      proposedAdrs: adrs.proposed,
      readmeHasVerification: verification,
      documentedCliWorkflow: cliWorkflow,
    });
    const row: MaturityRow = {
      path,
      kind: kindFor(path),
      level: decided.level,
      confidence: decided.confidence,
      suite,
      tsc,
      rust,
      gates: gates.map((gate) => gate.path),
      qualifyingGates: gates.filter((gate) => gate.qualifying).map((gate) => gate.path),
      gateEvidence: gates,
      consumers,
      adrs: adrs.paths,
      proposedAdrs: adrs.proposed,
      readme: readmePath !== null,
      readmePath,
      readmeClaim: firstClaim(readmePath),
      readmeCheck,
      readmeProblems: problems,
      readmeHasVerification: verification,
      documentedCliWorkflow: cliWorkflow,
      claimsBeyondRun: claimsBeyondRun(path, suite, rust),
      moveUp: decided.moveUp,
      measuredAt: { commit, time: startedAt },
    };
    rows.push(row);
    console.log(
      `  ${suite.pass} pass / ${suite.fail} fail / ${suite.skip} skip, exit ${suite.exitCode}, ${decided.level}`,
    );
  }
  const counts = Object.fromEntries(
    (["complete", "beta", "alpha", "experiment"] as Level[]).map((level) => [level, rows.filter((row) => row.level === level).length]),
  );
  const payload = {
    schema: "soverain/maturity-survey@1",
    measuredAt: { commit, time: startedAt },
    counts,
    rows,
  };
  writeFileSync(outputJson, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
  writeFileSync(outputRenown, renderRenown(rows, startedAt, commit), "utf8");
  console.log(`wrote ${relative(root, outputJson)} and ${relative(root, outputRenown)}`);
  console.log(JSON.stringify(counts));
}

await main();
