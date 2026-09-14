import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { PROMPT_VERSION } from "../../../packages/sprint-core/src/index.ts";
import { HALT_FILE, JUDGMENTS_DIR, PROGRAM_DIR, REQUESTS_DIR } from "./cycle.ts";
import { currentSpine, readRequestFiles, type JudgmentProvenanceFile } from "./ratchet.ts";

/**
 * The judge route — a loop OUTSIDE the run, over the request files a cycle already wrote.
 *
 * {<Why it is not sprint-core's command judge. cycle.ts never reads SPRINT_JUDGE and never calls
 * judgeFromEnv or commandJudge: line 358 sets the provider to the literal "recorded". So the shell
 * line program.rn §6 recorded as the owner's act enabled nothing — the seam was not unverified, it
 * was unwired. Wiring it would also have delivered a judge with sixty seconds, an empty environment,
 * no tools and no sight of the spine's numbers, whose malformed reply run.ts files as BLOCKED rather
 * than as an abstain. This loop instead answers open requests between cycles, exactly where a
 * hand-dispatched agent answers them today, and the next cycle records its judgments through the
 * recorded judge with no sprint-core change at all. ^contract ^outside-the-run ^why>}
 *
 * {<The model returns, the loop writes. The judge is given Read, Grep and Glob — the three tools the
 * documentation says need no permission rule — and returns its object on stdout; this module parses
 * it, validates it and writes judgments/<stem>.json. Validation and provenance therefore live in
 * code rather than in a prompt's good behaviour, and the route needs no write permission at all.
 * The price is that the judge cannot write a commission, so the prompt asks a failing judge to name
 * in its rationale the commission it would have written. ^contract ^model-returns-loop-writes>}
 *
 * {<A rejection is not an abstain. A non-zero exit, an unparseable envelope, prose with no object,
 * an unknown verdict or a third key writes NO file and is reported as a rejection. Recording an
 * abstain there would be a done-state without the artifact that makes it true — the corpus's own
 * completion-state lie — and it would also pollute the ratchet, since an abstain is a verdict that
 * counts as judged. An open request stays open. ^contract ^rejection-is-not-an-abstain>}
 */

export const PROGRAM_RN = `${PROGRAM_DIR}/program.rn`;
export const JUDGE_TIMEOUT_MS = 900_000;
/** The adapter string stamped on every judgment this loop writes; a dispatched agent's is `session`. */
export const ADAPTER = "command";

export interface OpenRequest {
  stem: string;
  noun: string;
  key: string;
  /** Repository-relative path of the request file. */
  file: string;
}

/**
 * Requests still owed to a judge: no judgment file, and asked of the spine the chain pins today.
 * Both halves are the ratchet's own definition of `blocked`, reused rather than re-derived, so the
 * loop can never answer a question the ratchet does not count as open.
 */
export function openRequests(root: string): OpenRequest[] {
  return readRequestFiles(root)
    .filter((r) => !existsSync(join(root, JUDGMENTS_DIR, `${r.stem}.json`)))
    .filter((r) => r.spineDigest === currentSpine(root, r.noun))
    .map((r) => ({ stem: r.stem, noun: r.noun, key: r.key, file: `${REQUESTS_DIR}/${r.stem}.rn` }));
}

/** The fenced block of program.rn §7 — the prompt cycle 1's judges were dispatched with, verbatim. */
export function judgePromptTemplate(root: string): string {
  const source = readFileSync(join(root, PROGRAM_RN), "utf8");
  const marker = source.indexOf("## 7 —");
  if (marker === -1) throw new Error(`${PROGRAM_RN}: no section 7 heading`);
  const open = source.indexOf("\n```\n", marker);
  const close = source.indexOf("\n```\n", open + 5);
  if (open === -1 || close === -1) throw new Error(`${PROGRAM_RN}: section 7 has no fenced prompt`);
  return source.slice(open + 5, close + 1);
}

export interface Edit {
  /** The first characters of the line this edit replaces. A line that no longer starts this way is a hard error. */
  readonly anchor: string;
  readonly replacement: string;
}

/**
 * {<Four lines of §7 assume a judge with a write tool. Each is replaced by anchor, and a missing
 * anchor THROWS rather than passing the original through: a silently unedited prompt would tell a
 * read-only judge to write a file it cannot write, and the run would fail as a rejection whose cause
 * was in this module. ^contract ^fail-loud ^anchors>}
 */
export const HEADLESS_EDITS: readonly Edit[] = Object.freeze([
  {
    anchor: "Answer the tissue's question with ONE JSON object written to the path",
    replacement:
      'Answer the tissue\'s question by emitting, as your ENTIRE reply, ONE JSON object with exactly two keys and nothing else: {"verdict": "pass" | "fail" | "abstain", "rationale": "<your reasoning>"}. Do NOT write any file: this route is headless and read-only, and the loop that called you copies the request\'s key and writes research/stack-sprints/judgments/<stem>.json itself. The verdict cannot override the deterministic gate; it can only pass, fail or abstain. FAIL means the reading is a real problem by the tissue\'s own bar — a finding. PASS means the stack clears this bar today. ABSTAIN means the spine did not settle the question; then your rationale must say what reading would. Say, in the rationale, which facts you checked beyond the summary and what they showed.',
  },
  {
    anchor: "If you FAIL, write ONE commission brief",
    replacement:
      "You CANNOT write a commission on this route, because you have no write tool. If you FAIL, name the commission you would have written on one rationale line beginning `SPRINT-COMMISSION-WOULD-BE: `, carrying its id (<noun>-<slug>), its hypothesis in one sentence, the change to try, the predicted delta with sign and unit, and the executor; a later session writes the brief from that line. Do not begin a line with `SPRINT-COMMISSION: `, which claims a brief that does not exist. Prefer the smallest experiment whose result the spine can see.",
  },
  {
    anchor: "Boundary: write only the judgment file",
    replacement:
      "Boundary: you write NOTHING. You hold Read, Grep and Glob and nothing else; every other tool is denied and will not be granted, so do not retry one. Do not run cycle.ts or chains.ts. The standing preamble's observation and log files cannot be written on this route either — put what you would have logged into the rationale, and the loop stamps this run's provenance into the judgment file it writes for you.",
  },
  {
    anchor: "Your final message:",
    replacement:
      "Your entire reply is the JSON object: no preamble, no code fence, no commentary before or after it, and no third key. If the evidence does not settle the question, emit verdict abstain with a rationale saying what reading would.",
  },
]);

/** Every anchor replaced, or a throw naming the first anchor that no longer matches a line. */
export function applyEdits(template: string, edits: readonly Edit[]): string {
  const lines = template.split("\n");
  for (const edit of edits) {
    const i = lines.findIndex((l) => l.startsWith(edit.anchor));
    if (i === -1) throw new Error(`judge prompt anchor not found: ${JSON.stringify(edit.anchor)} — program.rn §7 changed; update HEADLESS_EDITS`);
    lines[i] = edit.replacement;
  }
  return lines.join("\n");
}

/** The §7 prompt, edited for a read-only judge, with this dispatch appended. */
export function renderJudgePromptFor(template: string, request: OpenRequest, root: string): string {
  return [
    applyEdits(template, HEADLESS_EDITS).trimEnd(),
    "",
    "---",
    "",
    "DISPATCH — this run, filled in by research/stack-sprints/harness/judge-run.ts",
    "",
    `Worktree (read every path relative to this directory): ${root}`,
    `Request file: ${request.file}`,
    `Sprint: ${request.noun}`,
    `Judgment stem: ${request.stem}`,
    "Route: headless, read-only. Reply with the JSON object and nothing else.",
    "",
  ].join("\n");
}

export interface SpawnResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

export type SpawnJudge = (command: string, args: readonly string[], opts: { cwd: string; timeoutMs: number }) => SpawnResult;

/**
 * {<The environment is INHERITED, unlike sprint-core's command judge, which passes an empty one and
 * so forces its adapter to reconstruct HOME and PATH before it can find the binary. This loop is not
 * sprint-core, and the credential the CLI reads lives in the login session it is started from.
 * ^decision ^inherited-environment>}
 */
export const systemSpawn: SpawnJudge = (command, args, opts) => {
  const proc = Bun.spawnSync([command, ...args], { cwd: opts.cwd, env: process.env, timeout: opts.timeoutMs, stdout: "pipe", stderr: "pipe" });
  const decoder = new TextDecoder();
  return { exitCode: proc.exitCode ?? 1, stdout: decoder.decode(proc.stdout), stderr: decoder.decode(proc.stderr) };
};

/**
 * The LAST balanced brace-delimited object in a text, or null. Braces inside JSON strings do not
 * count, and neither does an escaped quote. Never parse the whole stdout: the envelope is itself an
 * object, so a whole-stdout parse reads the wrapper and calls a good judgment malformed.
 */
export function extractLastObject(text: string): string | null {
  let depth = 0;
  let start = -1;
  let inString = false;
  let escaped = false;
  let last: string | null = null;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{") {
      if (depth === 0) start = i;
      depth++;
    } else if (ch === "}") {
      if (depth === 0) continue;
      depth--;
      if (depth === 0 && start >= 0) last = text.slice(start, i + 1);
    }
  }
  return last;
}

export interface Reply {
  verdict: "pass" | "fail" | "abstain";
  rationale: string;
}

export type ParseResult = { ok: true; value: Reply } | { ok: false; reason: string };

const VERDICTS = new Set(["pass", "fail", "abstain"]);

/**
 * The envelope, then the object, then exactly the two keys.
 *
 * {<`key` is tolerated when it equals the request's key and rejected when it does not. The spec this
 * build follows says "exactly the two keys"; sprint-core's own arktype schema rejects extra keys the
 * same way, and the research record named that strictness as a REASON the in-run path was unfit. A
 * judge that echoes the key it was given has said nothing new, and rejecting it would spend the
 * owner's one real call on a triviality and contaminate want two's falsifier — which asks whether a
 * headless judge's ANSWER is the right shape, not whether this parser is generous. Reverse this if a
 * judgment ever arrives whose echoed key disagrees with the request; that is already a rejection.
 * ^decision ^tolerated-key ^reversal>}
 */
export function parseReply(stdout: string, key: string): ParseResult {
  let envelope: unknown;
  try {
    envelope = JSON.parse(stdout);
  } catch {
    return { ok: false, reason: "stdout is not the JSON envelope --output-format json documents" };
  }
  if (typeof envelope !== "object" || envelope === null) return { ok: false, reason: "the envelope is not an object" };
  const result = (envelope as Record<string, unknown>)["result"];
  if (typeof result !== "string") return { ok: false, reason: "the envelope carries no `result` string" };
  const objectText = extractLastObject(result);
  if (objectText === null) return { ok: false, reason: "the reply text holds no JSON object" };
  let parsed: unknown;
  try {
    parsed = JSON.parse(objectText);
  } catch {
    return { ok: false, reason: "the reply's last brace-delimited span is not JSON" };
  }
  if (typeof parsed !== "object" || parsed === null) return { ok: false, reason: "the reply object is not an object" };
  const obj = parsed as Record<string, unknown>;
  const extra = Object.keys(obj).filter((k) => k !== "verdict" && k !== "rationale" && k !== "key");
  if (extra.length > 0) return { ok: false, reason: `the reply carries key(s) the judgment shape has no room for: ${extra.join(", ")}`};
  if ("key" in obj && obj["key"] !== key) return { ok: false, reason: "the reply echoes a key that is not the request's" };
  if (typeof obj["verdict"] !== "string" || !VERDICTS.has(obj["verdict"])) return { ok: false, reason: `verdict ${JSON.stringify(obj["verdict"] ?? null)} is not pass, fail or abstain` };
  if (typeof obj["rationale"] !== "string" || obj["rationale"].trim().length === 0) return { ok: false, reason: "the reply carries no rationale" };
  return { ok: true, value: { verdict: obj["verdict"] as Reply["verdict"], rationale: obj["rationale"] } };
}

/** The shape ratchet.ts reads back, imported rather than re-declared so the writer and the reader cannot drift. */
export type Provenance = JudgmentProvenanceFile;

/**
 * {<`promptVersion` names sprint-core's judgment protocol, imported by name so the two never drift;
 * `promptDigest` names THESE bytes, which are program.rn §7's edited prompt and not sprint-core's
 * template. The pair says both what kind of judgment this is and exactly what was asked.
 * ^contract ^provenance>}
 */
export function provenance(promptSent: string, model: string, agent: string, at: string): Provenance {
  return {
    adapter: ADAPTER,
    model,
    promptDigest: createHash("sha256").update(promptSent, "utf8").digest("hex"),
    promptVersion: PROMPT_VERSION,
    at,
    agent,
  };
}

export interface JudgeRunOptions {
  root: string;
  /**
   * Where program.rn §7 is read from. Defaults to `root`, because the tree being judged is normally
   * the program's own; a test judges a fixture tree with this repository's prompt.
   */
  promptRoot?: string;
  command?: string;
  limit?: number;
  stem?: string;
  dryRun?: boolean;
  model?: string;
  agent?: string;
  spawn?: SpawnJudge;
  now?: () => string;
}

export interface JudgeRunReport {
  halted: boolean;
  /** Open requests found, before the limit. */
  considered: number;
  spawned: number;
  /** Repository-relative judgment paths written. */
  written: string[];
  rejected: { stem: string; reason: string }[];
  rendered: { stem: string; prompt: string }[];
  dryRun: boolean;
  /** The `--stem` that selected no open request, or null: a named stem that matched nothing is said out loud. */
  stemNotOpen: string | null;
}

/**
 * {<`--limit` is a count, not a hope. `Number("one")` is NaN, `Math.max(0, NaN)` is NaN and
 * `slice(0, NaN)` processes nothing, so a mistyped flag printed "1 open, 0 spawned" and exited 0 as
 * if the loop had chosen to spawn nothing — a silent edge the 2026-09-09 gate found. A count that
 * cannot be read is refused with a message and exit 2. ^contract ^refuse-a-count-you-cannot-read>}
 */
export function parseLimit(raw: string | undefined): { ok: true; value: number } | { ok: false; message: string } {
  if (raw === undefined) return { ok: true, value: 1 };
  return /^\d+$/.test(raw) ? { ok: true, value: Number(raw) } : { ok: false, message: `--limit must be a non-negative integer, got ${JSON.stringify(raw)}` };
}

export function runJudge(opts: JudgeRunOptions): JudgeRunReport {
  const root = resolve(opts.root);
  // A command naming a path is resolved against the caller's cwd, not the spawn's: the spawn runs in
  // `root`, so `--command research/.../fake-judge.sh` from the repository root would otherwise miss.
  // A bare name is left alone for the PATH lookup, which is how `claude` is found.
  const command = opts.command === undefined ? "claude" : opts.command.includes("/") ? resolve(opts.command) : opts.command;
  const limit = opts.limit ?? 1;
  const dryRun = opts.dryRun ?? false;
  const model = opts.model ?? "opus";
  const agent = opts.agent ?? "judge-run";
  const spawn = opts.spawn ?? systemSpawn;
  const now = opts.now ?? (() => new Date().toISOString().replace(/\.\d{3}Z$/, "Z"));
  const report: JudgeRunReport = { halted: false, considered: 0, spawned: 0, written: [], rejected: [], rendered: [], dryRun, stemNotOpen: null };

  if (existsSync(join(root, HALT_FILE))) {
    report.halted = true;
    return report;
  }

  const all = openRequests(root);
  report.considered = all.length;
  const selected = opts.stem !== undefined ? all.filter((r) => r.stem === opts.stem) : all;
  // A stem that names nothing is a typo, not a decision to do nothing: it is reported, never assumed.
  if (opts.stem !== undefined && selected.length === 0) report.stemNotOpen = opts.stem;
  const template = judgePromptTemplate(resolve(opts.promptRoot ?? root));

  for (const request of selected.slice(0, Math.max(0, limit))) {
    const prompt = renderJudgePromptFor(template, request, root);
    if (dryRun) {
      report.rendered.push({ stem: request.stem, prompt });
      continue;
    }
    const args = [
      "-p",
      prompt,
      "--model",
      model,
      "--output-format",
      "json",
      "--permission-mode",
      "dontAsk",
      "--allowedTools",
      "Read,Grep,Glob",
      "--add-dir",
      root,
      "--max-turns",
      "40",
    ];
    report.spawned++;
    const result = spawn(command, args, { cwd: root, timeoutMs: JUDGE_TIMEOUT_MS });
    if (result.exitCode !== 0) {
      report.rejected.push({ stem: request.stem, reason: `the command exited ${result.exitCode}: ${result.stderr.trim().slice(0, 400) || "(no stderr)"}` });
      continue;
    }
    const parsed = parseReply(result.stdout, request.key);
    if (!parsed.ok) {
      report.rejected.push({ stem: request.stem, reason: parsed.reason });
      continue;
    }
    const judgment = { key: request.key, verdict: parsed.value.verdict, rationale: parsed.value.rationale, provenance: provenance(prompt, model, agent, now()) };
    mkdirSync(join(root, JUDGMENTS_DIR), { recursive: true });
    writeFileSync(join(root, JUDGMENTS_DIR, `${request.stem}.json`), JSON.stringify(judgment, null, 2) + "\n", "utf8");
    report.written.push(`${JUDGMENTS_DIR}/${request.stem}.json`);
  }
  return report;
}

function flag(argv: readonly string[], name: string): string | undefined {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] !== undefined && !argv[i + 1]!.startsWith("--") ? argv[i + 1] : undefined;
}

if (import.meta.main) {
  const argv = process.argv.slice(2);
  const here = resolve(import.meta.dir, "..", "..", "..");
  const root = resolve(flag(argv, "root") ?? here);
  // The prompt is THIS program's §7, wherever `--root` points: judging a scratch tree still asks the
  // question this program authored. `--prompt-root` overrides it for a fork that authored its own.
  const promptRoot = resolve(flag(argv, "prompt-root") ?? here);
  // `flag` returns undefined for `--limit --dry-run` as well as for an absent flag, so a present
  // `--limit` with no readable value is passed on as the empty string and refused rather than defaulted.
  const limit = parseLimit(argv.includes("--limit") ? (flag(argv, "limit") ?? "") : undefined);
  if (!limit.ok) {
    console.error(limit.message);
    process.exit(2);
  }
  const report = runJudge({
    root,
    promptRoot,
    command: flag(argv, "command"),
    limit: limit.value,
    stem: flag(argv, "stem"),
    dryRun: argv.includes("--dry-run"),
    model: flag(argv, "model"),
    agent: flag(argv, "agent"),
  });

  if (report.halted) {
    console.log(`halted: ${HALT_FILE} exists; nothing was spawned`);
    process.exit(0);
  }
  if (report.considered === 0) {
    console.log("no open requests on the spines the chains pin today");
    process.exit(0);
  }
  if (report.stemNotOpen !== null) {
    console.log(`stem not open: ${report.stemNotOpen}`);
    process.exit(1);
  }
  for (const r of report.rendered) {
    console.log(`--- ${r.stem} — rendered prompt, ${r.prompt.length} bytes, nothing spawned ---`);
    console.log(r.prompt);
  }
  for (const p of report.written) console.log(`judged -> ${p}`);
  for (const r of report.rejected) console.log(`rejected: ${r.stem} ${r.reason}`);
  console.log(`${report.considered} open, ${report.spawned} spawned, ${report.written.length} judged, ${report.rejected.length} rejected${report.dryRun ? " (dry run)" : ""}`);
  process.exit(report.rejected.length > 0 ? 1 : 0);
}
