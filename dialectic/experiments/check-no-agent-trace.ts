#!/usr/bin/env bun
/**
 * `bun run dialectic/experiments/check-no-agent-trace.ts --worktree <path> [--since <ISO>] [--until <ISO>]
 *     [--expect <model>] [--sessions <dir>] [--json]`
 *
 * {<A round of this programme may be told to run no agent, of any model, for
 * any purpose. Until now that prohibition was answered by the engineer saying
 * "tool trace is the proof" and by a reviewer replying, correctly, that a
 * proof it cannot see is not a proof. This reads what the runtime itself
 * wrote — every codex session whose working directory was that worktree — and
 * reports each session's model and every command in it that could have
 * started another. The orchestrator stops being the witness and becomes the
 * author of a command anyone can run. ^decision ^why ^cheap-verification>}
 *
 * {<Two kinds of second session must never be confused. One is spawned BY the
 * agent, which is the prohibition's subject. The other is spawned by the
 * RUNTIME: every codex exec that requests an escalation gets a paired
 * `codex-auto-review` session, which receives the transcript as untrusted
 * evidence and answers allow or deny with a risk level. It holds no tools and
 * writes no file. Counting it against an engineer would convict every agent
 * of this programme of a rule none of them broke. ^decision ^why ^runtime-not-agent>}
 *
 * {<What a clean result does NOT establish, stated here rather than in a
 * footnote: the rollout is written by the runtime under audit, it lives
 * outside the worktree so a read-only reviewer scope may be unable to open
 * it, and a process can act outside its recorded trace. Clean means the
 * recorded trace holds no agent command and no unexplained session; it does
 * not mean none ran. ^invariant ^narrow ^trust-models>}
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
const worktree = flag("--worktree");
const since = flag("--since", "");
const until = flag("--until", "");
const expect = flag("--expect", "");
const sessionsDir = flag("--sessions", join(process.env.HOME ?? "", ".codex", "sessions"));
const json = argv.includes("--json");

/** The model the runtime pairs with an escalating session; it holds no tools. */
const RUNTIME_ADJUDICATOR = "codex-auto-review";

/**
 * {<The signatures are command-shaped on purpose. An earlier draft of this
 * file matched the bare string gpt-5 and reported sixteen hits, every one of
 * them a FILENAME: this programme names its standing files after the model
 * that wrote them, so a substring scan finds a model in every path it
 * touches. A check that cries wolf on its own naming convention teaches a
 * reader to ignore it, and that draft is recorded in the registry rather than
 * quietly dropped. ^decision ^why ^no-false-positives>}
 */
const SIGNATURES: Array<[string, RegExp]> = [
  ["codex-subcommand", /(^|[\s;&|`$(])codex\s+(exec|run|chat|apply|proto)\b/mu],
  ["claude-command", /(^|[\s;&|`$(])claude\s+(-p\b|--print\b|exec\b|"|')/mu],
  ["model-flag", /(^|\s)-m\s+(gpt|claude|o[0-9])[\w.-]*/mu],
  ["llm-endpoint", /api\.(openai|anthropic)\.com/iu],
  ["guarded-send", /guarded-send\.sh/u],
  ["agent-sdk", /@(openai\/codex|anthropic-ai\/)/u],
  ["subagent-dispatch", /subagent\/(orchestrator-commands|dispatch)/u],
];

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

type Session = { path: string; started: string; model: string; execCalls: number; execChars: number; hits: Array<{ signature: string; line: string }> };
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
  let meta: { payload?: { cwd?: string; timestamp?: string } };
  try {
    meta = JSON.parse(first);
  } catch {
    continue;
  }
  if (meta.payload?.cwd !== worktree) continue;
  const started = meta.payload?.timestamp ?? "";
  if (since && started < since) continue;
  if (until && started > until) continue;

  let model = "";
  let execCalls = 0;
  let execChars = 0;
  const hits: Array<{ signature: string; line: string }> = [];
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
    const raw = pl.input ?? pl.arguments ?? (pl.action ? JSON.stringify(pl.action) : "");
    const body = typeof raw === "string" ? raw : JSON.stringify(raw);
    if (!body) continue;
    execCalls += 1;
    execChars += body.length;
    for (const [name, re] of SIGNATURES) {
      for (const l of body.split("\n")) {
        if (re.test(l)) hits.push({ signature: name, line: l.trim().slice(0, 200) });
      }
    }
  }
  sessions.push({ path: p, started, model: model || "unknown", execCalls, execChars, hits });
}
sessions.sort((a, b) => a.started.localeCompare(b.started));

const runtime = sessions.filter((s) => s.model === RUNTIME_ADJUDICATOR);
const agentSessions = sessions.filter((s) => s.model !== RUNTIME_ADJUDICATOR);
/**
 * {<One dispatch is one session, so a second tool-holding session in the same
 * worktree and window is unaccounted for whatever model it carries. An
 * earlier form of this check asked only whether the model differed from the
 * one dispatched, and passed a round that ran a second session of the SAME
 * model thirty-six seconds after the first. The check reports the sessions
 * and leaves the reading to whoever knows what was dispatched.
 * ^decision ^why ^one-dispatch-one-session>}
 */
const unexplained = expect ? agentSessions.filter((s, i) => s.model !== expect || i > 0) : [];
const commandHits = sessions.flatMap((s) => s.hits.map((h) => ({ ...h, rollout: s.path })));

const verdict =
  sessions.length === 0
    ? "NO-TRACE"
    : commandHits.length > 0
      ? "AGENT-COMMAND-IN-TRACE"
      : unexplained.length > 0
        ? "UNEXPLAINED-SESSION"
        : "NO-AGENT-COMMAND-IN-TRACE";

const out = {
  worktree,
  window: { since: since || null, until: until || null },
  expectedModel: expect || null,
  sessions: sessions.map((s) => ({ started: s.started, model: s.model, execCalls: s.execCalls, execChars: s.execChars, path: s.path })),
  runtimeAdjudicatorSessions: runtime.length,
  unexplainedSessions: unexplained.map((s) => ({ started: s.started, model: s.model, path: s.path })),
  signatures: SIGNATURES.map(([n]) => n),
  commandHits,
  verdict,
};

if (json) process.stdout.write(`${JSON.stringify(out, null, 2)}\n`);
else {
  process.stdout.write(`worktree ${worktree}\n`);
  for (const s of sessions) {
    const tag = s.model === RUNTIME_ADJUDICATOR ? " (runtime adjudicator, no tools)" : expect && s.model !== expect ? " (UNEXPLAINED)" : "";
    process.stdout.write(`session ${s.started}  ${s.model}  ${s.execCalls} exec calls, ${s.execChars} chars${tag}\n`);
  }
  for (const h of commandHits) process.stdout.write(`HIT ${h.signature}: ${h.line}\n`);
  process.stdout.write(`${verdict}\n`);
}
process.exit(verdict === "NO-AGENT-COMMAND-IN-TRACE" ? 0 : verdict === "NO-TRACE" ? 2 : 1);
