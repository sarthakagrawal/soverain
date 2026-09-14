#!/usr/bin/env bun
/**
 * `dialectic` — the command line over @soverain/dialectic-core.
 *
 *   dialectic units <file.rn>... [--json] [--projection]   (--projection shows what a reader sees, not the sequence's own prose)          the fifteen-unit count per sequence; exit 1 on DD001
 *   dialectic units --staged [--json] [--projection]         the same over the staged .rn files under rags/, souls/ and dialectic/ (X13-law-in-the-hook; the pre-commit hook's call)
 *   dialectic chain <dir> [--root <rag>] [--packet <prose|headed>] [--json]  resolution, cycles, titles, items; renders every chain from the root; exit 1 on any DD code
 *   dialectic comprehend <dir> --judge "<sh>" [--root <rag>] [--packet <prose|headed>] [--blind] [--runs <n>] [--out <file>] [--json]
 *                                                  runs every comprehension-item through the judge command; exit 1 on a wrong or inadmissible item
 *   dialectic approval-check <comprehension.json> [--min-runs <n>] [--json]
 *                                                  accepts only a comprehension record with enough runs for measurement
 *   dialectic check <dir> [--root <rag>] [--only-reachable] [--json]  units on every file plus chain; the pre-commit shape
 *   dialectic absolutes <dir|file.rn>... [--subject <surname>] [--json]
 *                                                  DD009: every prose sequence whose PROJECTION refers to the person and
 *                                                  carries an absolute; exit 1 when one names no source in its own prose and
 *                                                  carries no confidence. `over-the-record` findings are listed, never decided.
 *   dialectic citations <dir> [--root <rag>] [--json] [--strict]   does every ^cites/^source/^quote identifier resolve to a record declaring it?
 *   dialectic verified <run> [--repo <path>] [--integration <ref>] [--json]  verify pinned receipt and candidate ancestry

 * {<Exit codes follow the repository's convention: 0 clean, 1 a diagnostic,
 * 2 usage or IO. JSON output is the record verbatim, no envelope, so a
 * caller can pipe it into a receipt. ^contract ^exit-codes>}
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { markdownProfile, stripDocument, type DocumentId } from "@soverain/renown-core";

import { lintPaths } from "./absolutes.js";
import { checkComprehensionRecord, DEFAULT_MINIMUM_RUNS } from "./approval.js";
import { checkCorpus, chainFor, DEFAULT_PACKET_MODE, loadCorpus, reachableFrom, renderPacket, rootDefinition, type PacketMode } from "./chain.js";
import { checkCitations } from "./citations.js";
import { GateRateError, readGateRate, renderGateRate } from "./gate-rate.js";
import { comprehendCorpusRuns } from "./runs.js";
import { partitionDiagnostics } from "./check-reachability.js";
import { countUnits, FIFTEEN } from "./units.js";
import { countHeadings } from "./headings.js";
import { readStagedFiles } from "./staged.js";
import { checkEngineeringTestDiscovery, landEngineeringTest } from "./engineering-test-discovery.js";
import { readX1, readX2 } from "./readings.js";
import { renderReceipt, separationReceipt } from "./separation.js";
import { verifyRun } from "./verification.js";

const USAGE = `usage:
  dialectic units <file.rn>|<dir>... [--json] [--projection|--strip] [--budget] [--headings]
  dialectic units --staged [--json] [--projection|--strip] [--budget] [--headings]        (the staged .rn files under rags/, souls/ and dialectic/, read from git — the pre-commit hook's call; headings are included automatically)
  dialectic chain <dir> [--root <rag>] [--packet <prose|headed>] [--max-hops <n>] [--require-root-definition] [--json]
  dialectic comprehend <dir> --judge "<shell command>" [--root <rag>] [--packet <prose|headed>] [--blind] [--runs <n>] [--explain] [--timeout-ms <n>] [--out <file>] [--json]   (--explain prints the packet the judge read)
  dialectic approval-check <comprehension.json> [--min-runs <n>] [--json]
  dialectic check <dir> [--root <rag>] [--only-reachable] [--max-hops <n>] [--require-root-definition] [--json]
  dialectic absolutes <dir|file.rn>... [--subject <surname>]... [--json]   DD009: absolutes and negative existentials about the person
  dialectic citations <dir> [--root <rag>] [--json] [--strict]   (DD020 unresolved identifier, DD021 bare citation rag, DD022 note: an uncited record, DD023 a quotation with no source, DD024 an item whose target its file no longer contains, DD026 duplicate identifier)
  dialectic engineering-test-guard <dir> [--json]   fail when a runner-discoverable test is present under the engineering tree
  dialectic engineering-test-land <file.test.staged.ts> [--json]   rename one staged test to its landed .test.ts name
  dialectic verified <run> [--repo <path>] [--integration <ref>] [--json]   verify the pinned receipt and candidate ancestry
  dialectic project <file.rn>                    the prose projection: the strip with record sequences removed (SOUL.md is this)
  dialectic gate-rate [--repo <path>] [--exclude-experiment <canonical-id>] [--json]
  dialectic experiment X1 [--root <repo>] [--alpha 0.15] [--waves 1,2] [--in-flight <agent,...>] [--json]
  dialectic experiment X2 <first-draft.rn>... [--alpha 0.15] [--p0 0.05] [--json]
  dialectic separation --run <run> --base <sha> --a <branch> --b <branch> --worktree-a <path> --worktree-b <path> [--repo <path>] [--out <file.rn>] [--json]`;

function fail(message: string, code = 2): never {
  process.stderr.write(`dialectic: ${message}\n${USAGE}\n`);
  process.exit(code);
}

function flag(argv: string[], name: string): string | undefined {
  const index = argv.indexOf(name);
  if (index === -1) return undefined;
  const value = argv[index + 1];
  if (value === undefined) fail(`${name} needs a value`);
  argv.splice(index, 2);
  return value;
}

function has(argv: string[], name: string): boolean {
  const index = argv.indexOf(name);
  if (index === -1) return false;
  argv.splice(index, 1);
  return true;
}

function packetMode(value: string | undefined): PacketMode {
  const selected = value ?? DEFAULT_PACKET_MODE;
  if (selected !== "prose" && selected !== "headed") fail(`--packet needs prose or headed, got '${selected}'`);
  return selected;
}

function positiveInteger(value: string | undefined, fallback: number, name: string): number {
  const selected = value ?? String(fallback);
  const parsed = Number(selected);
  if (!Number.isSafeInteger(parsed) || parsed < 1) fail(`${name} needs a positive integer, got '${selected}'`);
  return parsed;
}

function readUnitInputs(path: string): { path: string; source: string }[] {
  try {
    if (!statSync(path).isDirectory()) return [{ path, source: readFileSync(path, "utf8") }];
    return readdirSync(path, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith(".rn") && entry.name !== "README.rn")
      .sort((left, right) => left.name.localeCompare(right.name))
      .map((entry) => {
        const file = join(path, entry.name);
        return { path: file, source: readFileSync(file, "utf8") };
      });
  } catch (error) {
    fail(`cannot read ${path}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function unitsVerb(argv: string[]): number {
  const json = has(argv, "--json");
  const projection = has(argv, "--projection");
  const strip = has(argv, "--strip");
  const showProjection = projection || strip;
  const budget = has(argv, "--budget");
  const staged = has(argv, "--staged");
  const headings = has(argv, "--headings") || staged;
  if (staged && argv.length > 0) fail("units --staged cannot be combined with file paths");
  const inputs: { path: string; source: string }[] = [];
  if (staged) {
    try {
      inputs.push(...readStagedFiles());
    } catch (error) {
      fail(`cannot read staged files: ${error instanceof Error ? error.message : String(error)}`);
    }
  } else {
    if (argv.length === 0) fail("units needs at least one file");
    for (const path of argv) {
      inputs.push(...readUnitInputs(path));
    }
  }
  let failed = false;
  const reports = [];
  for (const { path, source } of inputs) {
    const outcome = countUnits(source, path);
    if (!outcome.ok) {
      failed = true;
      reports.push({ file: path, ok: false, diagnostics: outcome.diagnostics });
      if (!json) for (const d of outcome.diagnostics) process.stdout.write(`${path}: ${d.code} ${d.message}\n`);
      continue;
    }
    const prose = outcome.counts.filter((c) => !c.isRecord);
    const max = prose.reduce((m, c) => Math.max(m, c.total), 0);
    const headingReport = headings ? countHeadings(source) : undefined;
    reports.push({
      file: path, ok: outcome.violations.length === 0, sequences: prose.length, records: outcome.counts.length - prose.length,
      maxUnits: max, limit: FIFTEEN, counts: outcome.counts.map(({ id: _id, ...rest }) => (
        budget && !rest.isRecord ? { ...rest, remainingWords: FIFTEEN - rest.total } : rest
      )), violations: outcome.violations,
      ...(headingReport === undefined ? {} : {
        headingCount: headingReport.headingCount, headingWords: headingReport.headingWords,
        headings: headingReport.headings, headingNotes: headingReport.notes,
      }),
    });
    if (outcome.violations.length > 0) failed = true;
    if (!json) {
      process.stdout.write(`${path}: ${prose.length} prose sequences, max ${max} units, ${outcome.violations.length} over ${FIFTEEN}\n`);
      for (const count of outcome.counts) {
        const mark = count.isRecord ? "record " : count.total > FIFTEEN ? "OVER   " : "ok     ";
        const remaining = budget && !count.isRecord ? `  ${FIFTEEN - count.total}w remaining` : "";
        process.stdout.write(`  ${mark} L${String(count.startLine).padStart(4)} depth ${count.depth}  ${String(count.total).padStart(2)} = ${count.words}w + ${count.rags}r + ${count.subsequences}s${remaining}  ${(showProjection ? count.value : count.ownProse).replace(/\s+/gu, " ").slice(0, 72)}\n`);
      }
      if (headingReport !== undefined) {
        process.stdout.write(`  headings ${headingReport.headingCount}, ${headingReport.headingWords} words\n`);
        for (const heading of headingReport.headings) {
          process.stdout.write(`  heading H${heading.level} L${String(heading.line).padStart(4)}  ${heading.words}w  ${heading.text}\n`);
        }
        for (const note of headingReport.notes) process.stdout.write(`  NOTE ${note.code} ${path}:${note.line}: ${note.message}\n`);
      }
    }
  }
  if (json) process.stdout.write(`${JSON.stringify(reports)}\n`);
  return failed ? 1 : 0;
}

function chainVerb(argv: string[], alsoUnits: boolean): number {
  const json = has(argv, "--json");
  const onlyReachable = has(argv, "--only-reachable");
  const root = flag(argv, "--root");
  const packet = packetMode(flag(argv, "--packet"));
  if (onlyReachable && !alsoUnits) fail("--only-reachable is only valid with check");
  if (onlyReachable && root === undefined) fail("--only-reachable needs --root <rag>");
  const rawMaxHops = flag(argv, "--max-hops");
  const requireRootDefinition = has(argv, "--require-root-definition");
  const maxHops = rawMaxHops === undefined ? undefined : Number(rawMaxHops);
  if (maxHops !== undefined && (!Number.isSafeInteger(maxHops) || maxHops < 0)) fail("--max-hops needs a non-negative integer");
  const dir = argv[0];
  if (dir === undefined) fail("chain needs a directory");
  const corpus = loadCorpus(dir);
  const rootForCheck = root ?? [...corpus.files.keys()].sort()[0];
  const diagnostics = [...checkCorpus(corpus, rootForCheck, maxHops)];
  const unitViolations = alsoUnits
    ? [...corpus.files.values()].flatMap((file) => {
        const outcome = countUnits(file.source, file.path);
        return outcome.ok ? outcome.violations.map((v) => ({ code: v.code, file: file.path, line: v.line, message: v.message })) : [];
      })
    : [];
  const rootName = root ?? [...corpus.files.keys()].sort()[0];
  if (rootName !== undefined && !corpus.files.has(rootName)) fail(`root ${rootName} is not a rag in ${dir}; the rags are: ${[...corpus.files.keys()].sort().join(", ")}`);
  const rootContract = rootName === undefined ? null : rootDefinition(corpus, rootName);
  const rootDefinitionFailure = requireRootDefinition && rootContract !== null && !rootContract.complete;
  const chains = [];
  if (rootName !== undefined && corpus.files.has(rootName)) {
    for (const file of [...corpus.files.values()].sort((a, b) => a.name.localeCompare(b.name))) {
      if (file.definition === null) continue;
      const hops = chainFor(corpus, rootName, file, file.definition);
      chains.push({ rag: file.name, reachable: hops !== null, hops: hops?.length ?? 0, packet: hops === null ? null : renderPacket(hops, packet) });
    }
  }
  const all = [...unitViolations, ...diagnostics];
  const partitions = rootForCheck === undefined
    ? { reachable: [], unreachable: all }
    : partitionDiagnostics(corpus, all);
  const directoryFailing = all.filter((d) => d.code !== "DD008" && d.code !== "DD011");
  const reachableFailing = partitions.reachable.filter((d) => d.code !== "DD008" && d.code !== "DD011");
  const directoryExit = directoryFailing.length === 0 ? 0 : 1;
  const reachableExit = reachableFailing.length === 0 ? 0 : 1;
  const selectedFailing = onlyReachable ? reachableFailing : directoryFailing;
  if (json) {
    process.stdout.write(`${JSON.stringify({
      root: rootName ?? null,
      packet,
      files: corpus.files.size,
      excluded: corpus.excluded,
      diagnostics: all,
      chains,
      ...(requireRootDefinition ? { rootDefinition: rootContract } : {}),
      ...(onlyReachable ? {
        reachableDiagnostics: partitions.reachable,
        notes: partitions.unreachable,
        verdicts: { directory: directoryExit, reachable: reachableExit, selected: "reachable" },
      } : {}),
    })}\n`);
  } else {
    const excluded = corpus.excluded.length === 0
      ? ""
      : `; excluded ${corpus.excluded.length} non-rag record${corpus.excluded.length === 1 ? "" : "s"}: ${corpus.excluded.map((entry) => `${entry.path} [${entry.schema}]`).join(", ")}`;
    process.stdout.write(onlyReachable
      ? `${dir}: ${corpus.files.size} rag files, root ${rootName ?? "(none)"}, ${all.length} diagnostics; directory exit ${directoryExit}, reachable exit ${reachableExit}, selected reachable${excluded}\n`
      : `${dir}: ${corpus.files.size} rag files, root ${rootName ?? "(none)"}, ${all.length} diagnostics${excluded}\n`);
    process.stdout.write(`  packet ${packet}\n`);
    const notes = new Set(partitions.unreachable);
    for (const d of all) process.stdout.write(`  ${onlyReachable && notes.has(d) ? "note " : ""}${d.code} ${d.file}${d.line === null ? "" : `:${d.line}`}: ${d.message}\n`);
    if (rootDefinitionFailure && rootContract !== null) process.stdout.write(`  root-definition ${rootName}: missing ${rootContract.missing.join(", ") || "none"}; unresolved ${rootContract.unresolved.join(", ") || "none"}\n`);
    for (const chain of chains) {
      process.stdout.write(`  chain ${rootName} -> ${chain.rag}: ${chain.reachable ? `${chain.hops} hops` : "UNREACHABLE"}\n`);
    }
  }
  return selectedFailing.length === 0 && !rootDefinitionFailure ? 0 : 1;
}

function absolutesVerb(argv: string[]): number {
  const json = has(argv, "--json");
  const subjects: string[] = [];
  for (;;) {
    const subject = flag(argv, "--subject");
    if (subject === undefined) break;
    subjects.push(subject);
  }
  if (argv.length === 0) fail("absolutes needs a directory or at least one file");
  let outcome;
  try {
    outcome = lintPaths(argv, subjects);
  } catch (error) {
    fail(`cannot read: ${error instanceof Error ? error.message : String(error)}`);
  }
  const failing = outcome.findings.filter((f) => f.failing);
  const overTheRecord = outcome.findings.filter((f) => f.overTheRecord);
  if (json) process.stdout.write(`${JSON.stringify({ files: outcome.files, examined: outcome.examined, findings: outcome.findings, failing: failing.length, overTheRecord: overTheRecord.length, unparsable: outcome.unparsable })}\n`);
  else {
    process.stdout.write(`${outcome.files.length} files, ${outcome.examined} prose sequences examined, ${outcome.findings.length} about the person and absolute, ${failing.length} unsourced and unhedged, ${overTheRecord.length} over the record\n`);
    for (const bad of outcome.unparsable) process.stdout.write(`  PARSE ${bad.path}: ${bad.messages.join("; ")}\n`);
    for (const f of outcome.findings) {
      const mark = f.failing ? "DD009" : f.overTheRecord ? "over " : "ok   ";
      process.stdout.write(`  ${mark} ${f.file}:${f.line} [${f.absolutes.join(",")}] source=${f.sourcedInProse ? "prose" : "none"} confidence=${f.hedged ? "yes" : "no"}${f.overTheRecord ? " OVER-THE-RECORD" : ""}\n         ${f.projection.slice(0, 110)}\n`);
    }
  }
  return failing.length === 0 && outcome.unparsable.length === 0 ? 0 : 1;
}

function projectVerb(argv: string[]): number {
  const path = argv[0];
  if (path === undefined) fail("project needs a file");
  let source: string;
  try {
    source = readFileSync(path, "utf8");
  } catch (error) {
    fail(`cannot read ${path}: ${error instanceof Error ? error.message : String(error)}`);
  }
  const outcome = stripDocument(source, { documentId: path as DocumentId, profile: markdownProfile });
  if (!outcome.ok) {
    for (const d of outcome.diagnostics) process.stderr.write(`${path}: ${d.code} ${d.message}\n`);
    return 1;
  }
  // The prose projection: the strip with record sequences (data for the index) removed paragraph by paragraph.
  const paragraphs = outcome.output.split(/\n{2,}/u);
  const prose = paragraphs.filter((p) => !p.trimStart().startsWith("record:"));
  process.stdout.write(`${prose.join("\n\n").replace(/\n{3,}/gu, "\n\n").trimEnd()}\n`);
  return 0;
}

function comprehendVerb(argv: string[]): number {
  const json = has(argv, "--json");
  const blind = has(argv, "--blind");
  const explain = has(argv, "--explain");
  const root = flag(argv, "--root");
  const judge = flag(argv, "--judge");
  const packet = packetMode(flag(argv, "--packet"));
  const runs = positiveInteger(flag(argv, "--runs"), 3, "--runs");
  const out = flag(argv, "--out");
  const timeout = Number(flag(argv, "--timeout-ms") ?? "600000");
  const dir = argv[0];
  if (dir === undefined) fail("comprehend needs a directory");
  if (judge === undefined) fail("comprehend needs --judge \"<shell command>\"");
  const corpus = loadCorpus(dir);
  const rootName = root ?? [...corpus.files.keys()].sort()[0];
  if (rootName === undefined) fail("empty corpus");
  if (!corpus.files.has(rootName)) fail(`root ${rootName} is not a rag in ${dir}; the rags are: ${[...corpus.files.keys()].sort().join(", ")}`);
  const record = comprehendCorpusRuns(corpus, { root: rootName, judge: { shell: judge, timeoutMs: timeout }, blind, packet, runs });
  const failed = record.outcomes.some((item) => item.blindError !== null || item.admitted === false || item.outcomes.some((outcome) => !outcome.correct || outcome.error !== null));
  if (out !== undefined) writeFileSync(out, `${JSON.stringify(record, null, 2)}\n`, "utf8");
  if (json) process.stdout.write(`${JSON.stringify(record)}\n`);
  else {
    const measurement = record.runs === 1 ? "one run is not a measurement of the corpus (X32)" : `${record.runs} runs`;
    process.stdout.write(`${dir}: ${record.items} items; ${measurement}; scores ${record.scores.join(", ")}; median ${record.median}; range ${record.range.min} to ${record.range.max}; flips ${record.flips.flipped} of ${record.flips.pairs} (${(record.flips.rate * 100).toFixed(2)}%); ${record.inadmissible} inadmissible; ${record.errors} errors\n`);
    for (const item of record.outcomes) {
      const mark = item.blindError !== null ? "ERR " : item.admitted === false ? "LEAK" : item.outcomes.some((outcome) => !outcome.correct || outcome.error !== null) ? "MISS" : "ok  ";
      const answers = item.outcomes.map((outcome) => `run ${outcome.run}: ${outcome.answer ?? outcome.error ?? "UNKNOWN"}`).join(" | ");
      process.stdout.write(`  ${mark} ${item.file}:${item.line} [${item.hops} hops] ${item.question.slice(0, 70)}\n       expected: ${item.expected}\n       answers:  ${answers}${item.blindAnswer !== null ? `\n       blind:    ${item.blindAnswer}` : ""}\n`);
      if (explain && item.packet !== null) process.stdout.write(`       packet:\n${item.packet.split("\n").map((line) => `         | ${line}`).join("\n")}\n`);
    }
  }
  return failed ? 1 : 0;
}

function approvalCheckVerb(argv: string[]): number {
  const json = has(argv, "--json");
  const minimumRuns = positiveInteger(flag(argv, "--min-runs"), DEFAULT_MINIMUM_RUNS, "--min-runs");
  const path = argv.shift();
  if (path === undefined) fail("approval-check needs a comprehension record");
  if (argv.length > 0) fail(`unexpected operand '${argv[0]}'`);
  let result;
  try {
    result = checkComprehensionRecord(path, minimumRuns);
  } catch (error) {
    fail(`cannot read ${path}: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (json) process.stdout.write(`${JSON.stringify(result)}\n`);
  else process.stdout.write(`${result.ok ? "accepted" : "refused"}: ${result.reason}\n`);
  return result.ok ? 0 : 1;
}

function experimentVerb(argv: string[]): number {
  const json = has(argv, "--json");
  const alpha = flag(argv, "--alpha") ?? "0.15";
  const inFlightArg = flag(argv, "--in-flight");
  const id = argv.shift();
  if (id === "X1") {
    const root = flag(argv, "--root") ?? process.cwd();
    const waves = flag(argv, "--waves");
    const inFlight = inFlightArg === undefined ? undefined : new Set(inFlightArg.split(",").map((agent) => agent.trim()).filter((agent) => agent !== ""));
    const reading = readX1(root, alpha, 8, waves === undefined ? undefined : new Set(waves.split(",")), inFlight);
    if (json) process.stdout.write(`${JSON.stringify({ ...reading, p: reading.pDecimal }, null, 0)}\n`);
    else {
      process.stdout.write(`X1 preamble compression — arm x complied: A ${reading.table[0]}/${reading.table[0] + reading.table[1]}, B ${reading.table[2]}/${reading.table[2] + reading.table[3]}; Fisher two-sided p = ${reading.pDecimal} (${reading.p.num}/${reading.p.den}); alpha ${alpha}; duplicate rows dropped ${reading.droppedDuplicateRows}; unread records ${reading.unreadRecords.length} (${reading.unreadRecords.flatMap((record) => record.agentIds).join(",") || "none"}); in-flight ${reading.inFlight.join(",") || "none"}; ${reading.decision}\n`);
      for (const row of reading.rows) process.stdout.write(`  ${row.state === "complied" ? "ok  " : row.state === "miss" ? "MISS" : row.state === "in-flight" ? "FLGT" : "N/U "} ${row.arm} ${row.agent}  state=${row.state} obs=${row.observationValid ? "valid" : row.observation === null ? "absent" : "invalid"} log=${row.logValid ? "valid" : row.log === null ? "absent" : "invalid"}\n`);
    }
    return 0;
  }
  if (id === "X2") {
    const p0 = flag(argv, "--p0") ?? "0.05";
    if (argv.length === 0) fail("X2 needs first-draft files");
    const reading = readX2(argv, alpha, p0);
    if (json) process.stdout.write(`${JSON.stringify({ ...reading, p: reading.pDecimal }, null, 0)}\n`);
    else {
      process.stdout.write(`X2 law without checker — ${reading.k} violating of ${reading.n} prose sequences; binomial P(X>=k | n, ${p0}) = ${reading.pDecimal}; alpha ${alpha}; ${reading.decision}\n`);
      for (const f of reading.files) process.stdout.write(`  ${f.violating}/${f.prose}  ${f.path}\n`);
    }
    return 0;
  }
  fail(`unknown experiment ${id ?? "(none)"}`);
}

function gateRateVerb(argv: string[]): number {
  const json = has(argv, "--json");
  const repo = flag(argv, "--repo") ?? process.cwd();
  const excludeExperiment = flag(argv, "--exclude-experiment");
  if (argv.length > 0) fail(`unexpected operand '${argv[0]}'`);
  let record: ReturnType<typeof readGateRate>;
  try {
    record = readGateRate(excludeExperiment === undefined ? { repo } : { repo, excludeExperiment });
  } catch (error) {
    if (error instanceof GateRateError) return fail(error.message);
    return fail(error instanceof Error ? error.message : String(error));
  }
  process.stdout.write(json ? `${JSON.stringify(record)}\n` : renderGateRate(record));
  return record.findings.length === 0 ? 0 : 1;
}

function separationVerb(argv: string[]): number {
  const json = has(argv, "--json");
  const run = flag(argv, "--run") ?? fail("separation needs --run");
  const base = flag(argv, "--base") ?? fail("separation needs --base");
  const branchA = flag(argv, "--a") ?? fail("separation needs --a");
  const branchB = flag(argv, "--b") ?? fail("separation needs --b");
  const worktreeA = flag(argv, "--worktree-a") ?? fail("separation needs --worktree-a");
  const worktreeB = flag(argv, "--worktree-b") ?? fail("separation needs --worktree-b");
  const repo = flag(argv, "--repo") ?? process.cwd();
  const out = flag(argv, "--out");
  const roleOf = (branch: string) => (branch.endsWith("build-a") ? "build-a" : "build-b");
  const receipt = separationReceipt({
    repo,
    run,
    base,
    branchA,
    branchB,
    worktreeA,
    worktreeB,
    recordA: `${worktreeA}/dialectic/${roleOf(branchA)}/${run}/build-record.rn`,
    recordB: `${worktreeB}/dialectic/${roleOf(branchB)}/${run}/build-record.rn`,
  });
  const rendered = renderReceipt(receipt);
  if (!receipt.baseIsAncestor[0] || !receipt.baseIsAncestor[1]) {
    // A receipt at a base that is not an ancestor of both builds charges them with commits they never saw; refuse to write it.
    process.stdout.write(json ? `${JSON.stringify(receipt)}\n` : rendered);
    fail(`separation refused: ${receipt.reasons.filter((r) => r.includes("is not an ancestor")).join("; ")} — pass the merge-base of the two build branches as --base`);
  }
  if (out !== undefined) writeFileSync(out, rendered, "utf8");
  process.stdout.write(json ? `${JSON.stringify(receipt)}\n` : rendered);
  return receipt.ok ? 0 : 1;
}

function citationsVerb(argv: string[]): number {
  const json = has(argv, "--json");
  const strict = has(argv, "--strict");
  const root = flag(argv, "--root");
  const dir = argv[0];
  if (dir === undefined) fail("citations needs a directory");
  const corpus = loadCorpus(dir);
  const checked = root === undefined ? undefined : reachableFrom(corpus, root);
  const report = checkCitations(corpus, checked);
  if (json) process.stdout.write(`${JSON.stringify(report)}\n`);
  else {
    for (const d of report.diagnostics) process.stdout.write(`${d.file}:${d.line}: ${d.code} ${d.message}\n`);
    for (const resolution of report.resolutions) process.stdout.write(`  resolved ${JSON.stringify(resolution.id)} -> ${resolution.kind} record ${resolution.file}:${resolution.line}\n`);
    const unresolved = report.diagnostics.filter((d) => d.code !== "DD022").length;
    process.stdout.write(`${report.uses.length} citation rags in ${report.checkedFiles.length} checked files, ${report.records.length} records in ${report.resolutionFiles.length} resolution files, ${unresolved} unresolved\n`);
  }
  return strict && report.diagnostics.some((d) => d.code !== "DD022") ? 1 : 0;
}

function verifiedVerb(argv: string[]): number {
  const json = has(argv, "--json");
  const repo = flag(argv, "--repo") ?? process.cwd();
  const integration = flag(argv, "--integration") ?? "build/dialectical-development";
  const run = argv.shift();
  if (run === undefined) fail("verified needs a run");
  if (argv.length > 0) fail(`unexpected operand '${argv[0]}'`);
  const record = verifyRun(repo, run, integration);
  if (json) process.stdout.write(`${JSON.stringify(record)}\n`);
  else {
    process.stdout.write(`${record.ok ? "verified" : "refused"}: ${run}; ${record.objects.filter((object) => object.exists).length}/${record.objects.length} commit objects present; candidate ancestor ${record.candidateAncestor ? "yes" : "NO"}\n`);
    for (const reason of record.reasons) process.stdout.write(`  ${reason}\n`);
  }
  return record.ok ? 0 : 1;
}

function engineeringTestGuardVerb(argv: string[]): number {
  const json = has(argv, "--json");
  const dir = argv.shift();
  if (dir === undefined) fail("engineering-test-guard needs a directory");
  if (argv.length > 0) fail(`unexpected operand '${argv[0]}'`);
  let report;
  try {
    report = checkEngineeringTestDiscovery(dir);
  } catch (error) {
    fail(`cannot inspect ${dir}: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (json) process.stdout.write(`${JSON.stringify(report)}\n`);
  else {
    process.stdout.write(`${report.ok ? "clean" : "violation"}: ${report.root}; scanned ${report.scanned} files; ${report.violations.length} runner-discoverable tests\n`);
    for (const violation of report.violations) process.stdout.write(`  ${violation}\n`);
  }
  return report.ok ? 0 : 1;
}

function engineeringTestLandVerb(argv: string[]): number {
  const json = has(argv, "--json");
  const staged = argv.shift();
  if (staged === undefined) fail("engineering-test-land needs a staged test file");
  if (argv.length > 0) fail(`unexpected operand '${argv[0]}'`);
  let record;
  try {
    record = landEngineeringTest(staged);
  } catch (error) {
    fail(`cannot land ${staged}: ${error instanceof Error ? error.message : String(error)}`);
  }
  process.stdout.write(json ? `${JSON.stringify(record)}\n` : `${record.staged} -> ${record.landed}\n`);
  return 0;
}

const argv = process.argv.slice(2);
const verb = argv.shift();
switch (verb) {
  case "units":
    process.exitCode = unitsVerb(argv);
    break;
  case "chain":
    process.exit(chainVerb(argv, false));
  case "check":
    process.exit(chainVerb(argv, true));
  case "comprehend":
    process.exit(comprehendVerb(argv));
  case "approval-check":
    process.exit(approvalCheckVerb(argv));
  case "absolutes":
    process.exit(absolutesVerb(argv));
  case "project":
    process.exit(projectVerb(argv));
  case "gate-rate":
    process.exit(gateRateVerb(argv));
  case "experiment":
    process.exit(experimentVerb(argv));
  case "separation":
    process.exit(separationVerb(argv));
  case "citations":
    process.exit(citationsVerb(argv));
  case "verified":
    process.exit(verifiedVerb(argv));
  case "engineering-test-guard":
    process.exit(engineeringTestGuardVerb(argv));
  case "engineering-test-land":
    process.exit(engineeringTestLandVerb(argv));
  default:
    fail(verb === undefined ? "missing verb" : `unknown verb '${verb}'`);
}
