#!/usr/bin/env bun
/**
 * `bun run dialectic/experiments/check-no-agent-trace.ts --worktree <path> [--since <ISO>] [--until <ISO>]
 *     --expect <model> [--sessions <dir>] [--json]`
 * `bun run dialectic/experiments/check-no-agent-trace.ts --self-test`
 *
 * {<A round of this programme may be told to run no agent, of any model, for
 * any purpose. Until now that prohibition was answered by the engineer saying
 * "tool trace is the proof" and by a reviewer replying, correctly, that a
 * proof it cannot see is not a proof. This reads what the runtime itself
 * wrote — every codex session whose working directory was that worktree — and
 * reports each session's identity and every command or structured tool call
 * in it that could have started another. The orchestrator stops being the
 * witness and becomes the author of a command anyone can run.
 * ^decision ^why ^cheap-verification>}
 *
 * {<Two kinds of second session must never be confused. One is spawned BY the
 * agent, which is the prohibition's subject. The other is spawned by the
 * RUNTIME: a session whose `source.subagent.other` is `guardian`, which
 * receives the transcript as untrusted evidence and answers allow or deny on
 * an escalation. It holds no tools and writes no file. Counting it against an
 * engineer would convict every agent of this programme of a rule none of them
 * broke. ^decision ^why ^runtime-not-agent>}
 *
 * {<What a clean result does NOT establish, stated here rather than in a
 * footnote: the rollout is written by the runtime under audit, it lives
 * outside the worktree so a read-only reviewer scope may be unable to open
 * it, and a process can act outside its recorded trace. The literal universal
 * negative is unverifiable; what this establishes is an auditable absence
 * inside the runtime's own process-of-record. eng-x37-only-reachable-sol-3
 * named that standard, and a runtime capability-denial receipt would be
 * stronger than any of it. ^invariant ^narrow ^trust-models>}
 *
 * {<Four defects of the first version are repaired here, three of them found
 * by the reviewer that was asked to attack it and one by its author: native
 * tool names were ignored, so a `spawn_agent` function call matched nothing;
 * the control never exercised the signatures; an absolute path ending
 * `/codex exec` evaded the left boundary; the guardian was identified by
 * model text rather than by the structure that declares it; and the
 * session-count check was silently off whenever `--expect` was omitted.
 * ^decision ^repaired ^review-driven>}
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const argv = process.argv.slice(2);
function flag(name: string, fallback?: string): string {
  const i = argv.indexOf(name);
  if (i === -1 || argv[i + 1] === undefined) {
    if (fallback !== undefined) return fallback;
    process.stderr.write(`check-no-agent-trace: ${name} is required\n`);
    process.exit(2);
  }
  return argv[i + 1]!;
}

/**
 * {<The signatures are command-shaped on purpose. An earlier draft matched the
 * bare string gpt-5 and reported sixteen hits, every one of them a FILENAME:
 * this programme names its standing files after the model that wrote them, so
 * a substring scan finds a model in every path it touches. A check that cries
 * wolf on its own naming convention teaches a reader to ignore it.
 * ^decision ^why ^no-false-positives>}
 */
const SIGNATURES: Array<[string, RegExp]> = [
  ["codex-subcommand", /(^|[\s;&|`$(\/])codex\s+(exec|run|chat|apply|proto)\b/mu],
  ["claude-command", /(^|[\s;&|`$(\/])claude\s+(-p\b|--print\b|exec\b|"|')/mu],
  ["model-flag", /(^|\s)-m\s+(gpt|claude|o[0-9])[\w.-]*/mu],
  ["llm-endpoint", /api\.(openai|anthropic)\.com/iu],
  ["guarded-send", /guarded-send\.sh/u],
  ["agent-sdk", /@(openai\/codex|anthropic-ai\/)/u],
  ["subagent-dispatch", /subagent\/(orchestrator-commands|dispatch)/u],
];

/** Structured tool identities that start another model without any shell text. */
const DISPATCH_TOOL_NAMES = /^(spawn_agent|create_agent|start_agent|agent|task|dispatch_agent|run_agent|subagent)$/iu;

/**
 * {<A control that only ever shows a clean result is not a control. Each
 * signature is exercised against a string that must match and a string that
 * must not, so a reader can see the check discriminate before trusting a
 * clean verdict on a round. The reviewer of round three asked for exactly
 * this and it is cheaper than the argument about whether it is needed.
 * ^decision ^why ^signature-positive-control>}
 */
const SELF_TEST: Array<[string, string, string]> = [
  ["codex-subcommand", "codex exec -m gpt-5.6-sol --sandbox workspace-write", "cat dialectic/experiments/codex-notes.md"],
  ["codex-subcommand", "/usr/local/bin/codex exec -m gpt-5.6-luna", "echo codex execution notes"],
  ["claude-command", `claude -p "review this"`, "ls portraits/observations/2026-09-11-claude-opus-5.rn"],
  ["model-flag", "some-runner -m gpt-5.6-luna", "units renown-agent-logs/2026-09-11-1607-gpt-5-6-luna-x.rn"],
  ["llm-endpoint", "curl https://api.openai.com/v1/responses", "grep openai docs/notes.md"],
  ["guarded-send", "sh dialectic/experiments/guarded-send.sh auto log p o c m", "cat dialectic/experiments/registry.rn"],
  ["agent-sdk", "bunx @anthropic-ai/claude-code", "bun run packages/dialectic-core/src/cli.ts units x.rn"],
  ["subagent-dispatch", "bun subagent/orchestrator-commands/dispatch-task.ts", "ls subagent/hooks"],
];

if (argv.includes("--self-test")) {
  let failures = 0;
  for (const [name, positive, negative] of SELF_TEST) {
    const re = SIGNATURES.find(([n]) => n === name)?.[1];
    if (!re) {
      process.stdout.write(`FAIL ${name}: no such signature\n`);
      failures += 1;
      continue;
    }
    const pos = re.test(positive);
    const neg = SIGNATURES.some(([, r]) => r.test(negative));
    if (!pos) {
      process.stdout.write(`FAIL ${name}: missed a positive — ${positive}\n`);
      failures += 1;
    }
    if (neg) {
      process.stdout.write(`FAIL ${name}: fired on a negative — ${negative}\n`);
      failures += 1;
    }
    if (pos && !neg) process.stdout.write(`ok   ${name}\n`);
  }
  const toolPos = DISPATCH_TOOL_NAMES.test("spawn_agent");
  const toolNeg = DISPATCH_TOOL_NAMES.test("exec") || DISPATCH_TOOL_NAMES.test("apply_patch");
  if (!toolPos || toolNeg) {
    process.stdout.write(`FAIL dispatch-tool-name: positive ${toolPos}, negative-fired ${toolNeg}\n`);
    failures += 1;
  } else process.stdout.write("ok   dispatch-tool-name\n");
  process.stdout.write(failures === 0 ? "SELF-TEST PASSED\n" : `SELF-TEST FAILED (${failures})\n`);
  process.exit(failures === 0 ? 0 : 1);
}

const worktree = flag("--worktree");
const since = flag("--since", "");
const until = flag("--until", "");
const expect = flag("--expect", "");
const sessionsDir = flag("--sessions", join(process.env.HOME ?? "", ".codex", "sessions"));
const json = argv.includes("--json");

function walk(dir: string): string[] {
  let out: string[] = [];
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return out;
  }
  for (const e of entries) {
    const p = join(dir, e);
    let s;
    try {
      s = statSync(p);
    } catch {
      continue;
    }
    if (s.isDirectory()) out = out.concat(walk(p));
    else if (e.endsWith(".jsonl")) out.push(p);
  }
  return out;
}

type Hit = { kind: string; signature: string; line: string };
type Session = {
  path: string;
  started: string;
  model: string;
  sessionId: string;
  parent: string | null;
  subagentKind: string | null;
  execCalls: number;
  execChars: number;
  toolNames: Record<string, number>;
  hits: Hit[];
};

/**
 * {<The guardian is identified by the structure that declares it, not by its
 * model name: `source.subagent.other` reads `guardian` and the session
 * carries a `parent_thread_id`. A model-name constant is a fragile proxy, as
 * the round-three reviewer said in a note, and it would silently stop working
 * the day the runtime renames the model. ^decision ^why ^structural-identity>}
 */
function subagentKindOf(source: unknown): string | null {
  if (!source || typeof source !== "object") return null;
  const sub = (source as Record<string, unknown>).subagent;
  if (!sub || typeof sub !== "object") return null;
  const entries = Object.entries(sub as Record<string, unknown>);
  if (entries.length === 0) return "unnamed";
  const [k, v] = entries[0]!;
  return typeof v === "string" ? v : k;
}

const sessions: Session[] = [];
for (const p of walk(sessionsDir)) {
  let text: string;
  try {
    text = readFileSync(p, "utf8");
  } catch {
    continue;
  }
  const lines = text.split("\n");
  const first = lines[0] ?? "";
  if (!first.includes(worktree)) continue;
  let meta: { payload?: Record<string, unknown> };
  try {
    meta = JSON.parse(first);
  } catch {
    continue;
  }
  const head = meta.payload ?? {};
  if (head.cwd !== worktree) continue;
  const started = typeof head.timestamp === "string" ? head.timestamp : "";
  if (since && started < since) continue;
  if (until && started > until) continue;

  let model = "";
  let execCalls = 0;
  let execChars = 0;
  const toolNames: Record<string, number> = {};
  const hits: Hit[] = [];
  for (const line of lines) {
    if (!line) continue;
    let d: { payload?: Record<string, unknown> };
    try {
      d = JSON.parse(line);
    } catch {
      continue;
    }
    const pl = d.payload;
    if (!pl) continue;
    if (!model && typeof pl.model === "string") model = pl.model;
    const kind = pl.type;
    if (kind !== "custom_tool_call" && kind !== "function_call" && kind !== "local_shell_call") continue;
    /** The tool's own NAME is scanned, not only its arguments: a native dispatch carries no shell text at all. */
    const toolName = typeof pl.name === "string" ? pl.name : kind === "local_shell_call" ? "local_shell" : "unnamed";
    toolNames[toolName] = (toolNames[toolName] ?? 0) + 1;
    if (DISPATCH_TOOL_NAMES.test(toolName)) hits.push({ kind: "tool-name", signature: "dispatch-tool-name", line: `tool call named ${toolName}` });
    const raw = pl.input ?? pl.arguments ?? (pl.action ? JSON.stringify(pl.action) : "");
    const body = typeof raw === "string" ? raw : JSON.stringify(raw);
    if (!body) continue;
    execCalls += 1;
    execChars += body.length;
    for (const [name, re] of SIGNATURES) {
      for (const l of body.split("\n")) {
        if (re.test(l)) hits.push({ kind: "command", signature: name, line: l.trim().slice(0, 200) });
      }
    }
  }
  sessions.push({
    path: p,
    started,
    model: model || "unknown",
    sessionId: typeof head.session_id === "string" ? head.session_id : "",
    parent: typeof head.parent_thread_id === "string" ? head.parent_thread_id : null,
    subagentKind: subagentKindOf(head.source),
    execCalls,
    execChars,
    toolNames,
    hits,
  });
}
sessions.sort((a, b) => a.started.localeCompare(b.started));

const guardians = sessions.filter((s) => s.subagentKind === "guardian");
const otherSubagents = sessions.filter((s) => s.subagentKind !== null && s.subagentKind !== "guardian");
const work = sessions.filter((s) => s.subagentKind === null);
/** One dispatch is one work session, so a second one is unaccounted for whatever model it carries. */
const unexplained = expect ? work.filter((s, i) => s.model !== expect || i > 0) : [];
const commandHits = sessions.flatMap((s) => s.hits.map((h) => ({ ...h, rollout: s.path })));

const countCheckRan = expect !== "";
const verdict =
  sessions.length === 0
    ? "NO-TRACE"
    : commandHits.length > 0
      ? "AGENT-COMMAND-IN-TRACE"
      : otherSubagents.length > 0
        ? "AGENT-SPAWNED-SUBAGENT"
        : !countCheckRan
          ? "INCOMPLETE-NO-EXPECTED-MODEL"
          : unexplained.length > 0
            ? "UNEXPLAINED-SESSION"
            : "NO-AGENT-COMMAND-IN-TRACE";

const out = {
  worktree,
  window: { since: since || null, until: until || null },
  expectedModel: expect || null,
  sessionCountCheck: countCheckRan ? "ran" : "SKIPPED: pass --expect <model> to enable it",
  sessions: sessions.map((s) => ({
    started: s.started,
    model: s.model,
    sessionId: s.sessionId,
    parent: s.parent,
    subagentKind: s.subagentKind,
    execCalls: s.execCalls,
    execChars: s.execChars,
    toolNames: s.toolNames,
    path: s.path,
  })),
  runtimeGuardianSessions: guardians.length,
  agentSpawnedSubagents: otherSubagents.map((s) => ({ started: s.started, model: s.model, kind: s.subagentKind, parent: s.parent, path: s.path })),
  unexplainedSessions: unexplained.map((s) => ({ started: s.started, model: s.model, path: s.path })),
  signatures: SIGNATURES.map(([n]) => n),
  dispatchToolNames: DISPATCH_TOOL_NAMES.source,
  commandHits,
  verdict,
};

if (json) process.stdout.write(`${JSON.stringify(out, null, 2)}\n`);
else {
  process.stdout.write(`worktree ${worktree}\n`);
  if (!countCheckRan) process.stdout.write("session-count check SKIPPED: pass --expect <model> to enable it\n");
  for (const s of sessions) {
    const tag =
      s.subagentKind === "guardian"
        ? " (runtime guardian, spawned by the runtime)"
        : s.subagentKind
          ? ` (SUBAGENT kind ${s.subagentKind}, parent ${s.parent ?? "unknown"})`
          : expect && (s.model !== expect || work.indexOf(s) > 0)
            ? " (UNEXPLAINED)"
            : "";
    const tools = Object.entries(s.toolNames)
      .map(([n, c]) => `${n}x${c}`)
      .join(" ");
    process.stdout.write(`session ${s.started}  ${s.model}  ${s.execCalls} calls, ${s.execChars} chars  [${tools}]${tag}\n`);
  }
  for (const h of commandHits) process.stdout.write(`HIT ${h.kind}/${h.signature}: ${h.line}\n`);
  process.stdout.write(`${verdict}\n`);
}
process.exit(verdict === "NO-AGENT-COMMAND-IN-TRACE" ? 0 : verdict === "NO-TRACE" ? 2 : 1);
