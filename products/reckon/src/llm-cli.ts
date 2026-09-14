/**
 * `@soverain/reckon` — the `llm-cli` runner: the first assignee that acts.
 *
 * {<It shells out to the CLIs the person is already logged into rather than
 * calling an HTTP API, and that is the whole design, not an implementation
 * detail. A subscription the person already pays for is spent by the binary on
 * their PATH; an API key is spent by a library. Choosing the binary is what
 * makes `src/billing.ts`'s pin enforceable at all — there is no client here to
 * hand a key to. ^decision ^shell-out-so-the-purse-is-the-login>}
 */
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  BILLING_SITE,
  assertNoCredentialFlags,
  assertSubscriptionOnly,
  strippedNames,
  subscriptionEnv,
} from "./billing.js";
import { stampOf } from "./note.js";
import { CodexAppServerRuntime } from "./agent-runtime.js";
import { digestOf, makeAgentEnvelope, makeDisclosureManifest } from "./agent-records.js";
import { refuse, type Availability, type Brief, type Note, type Runner } from "./runner.js";
import type { Task } from "./model.js";

/** How long one agent may take before the run is recorded as timed out. */
export const AGENT_TIMEOUT_MS = 15 * 60_000;

export interface Agent {
  readonly name: string;
  readonly bin: string;
  /**
   * The flags RECKON chooses. Guarded against credentials — unlike the brief,
   * which is the person's own words and is never inspected for key shapes.
   */
  readonly flags: readonly string[];
  /** How the brief reaches this agent. Verified per CLI, not assumed. */
  readonly deliver: "stdin" | "argv";
  /** The flag the brief follows, when it is delivered in argv. */
  readonly promptFlag?: string;
}

/**
 * {<STDIN is PREFERRED for the brief, and it is not always available. A brief
 * carries a title a person typed, so it holds quotes, newlines and anything
 * else; argv is where that becomes a quoting bug, and on a long brief an
 * argv-length limit besides. `codex exec -` reads stdin and gets it. `agy`
 * does NOT — verified by running it rather than assumed: handed the brief on
 * stdin it answers "I'm ready, how can I help", which is a CLI that read no
 * prompt at all and would have filed a note full of nothing. So delivery is a
 * property of the agent, not a rule of the runner.
 * ^decision ^stdin-where-it-is-read-argv-where-it-is-not>}
 *
 * {<`agy` is Antigravity, and it replaced the Gemini CLI here for a reason
 * worth recording: `gemini` began refusing with `IneligibleTierError` — Google
 * retired individual Code Assist for that client and asked users to migrate.
 * The subscription is the same person's; only the door changed.
 * ^decision ^agy-not-gemini-cli>}
 *
 * {<Agy receives its sandbox flag and an empty temporary directory. Codex uses
 * the pinned App Server runtime, which starts an ephemeral read-only thread
 * with no workspace roots or environments. ^decision
 * ^an-agent-answering-a-question-gets-no-repo>}
 */
const AGENTS: readonly Agent[] = [
  {
    name: "agy",
    bin: "agy",
    flags: ["--sandbox", "--print-timeout", "10m"],
    deliver: "argv",
    promptFlag: "-p",
  },
  {
    name: "codex",
    bin: "codex",
    flags: [],
    deliver: "stdin",
  },
];

export function agentsForBrief(brief: Brief): readonly Agent[] {
  return brief.assignment.agents.map((name) => {
    const agent = AGENTS.find((candidate) => candidate.name === name);
    if (agent === undefined) throw new Error(`llm-cli does not know agent ${name}`);
    return agent;
  });
}

async function onPath(bin: string): Promise<boolean> {
  return new Promise((resolve) => {
    const found = spawn("which", [bin], { stdio: "ignore" });
    found.on("error", () => { resolve(false); });
    found.on("close", (code) => { resolve(code === 0); });
  });
}

/**
 * {<The prompt is renown and ASKS FOR renown, because the answer is going into
 * the same corpus as everything else and a query cannot read prose. The
 * vocabulary is injected rather than summarised, so a rag added to
 * `assignments/vocabulary.rn` reaches the very next run.
 * ^invariant ^prompts-are-renown>}
 */
export function promptOf(brief: Brief, task: Task): string {
  const context = [
    task.project === null ? null : `project: ${task.project}`,
    task.tags.length === 0 ? null : `contexts: ${task.tags.join(", ")}`,
    task.due === null ? null : `due: ${task.due}`,
  ].filter((line): line is string => line !== null);

  return [
    `{<record: brief`,
    `schema: soverain/reckon-brief@1`,
    `task: ${task.title}`,
    ...context,
    `^brief ^reckon>}`,
    ``,
    `# The task`,
    ``,
    task.title,
    ``,
    `# What to work out`,
    ``,
    brief.assignment.brief.trim(),
    ``,
    `# How to write the answer`,
    ``,
    brief.vocabulary ?? "Rag every claim you make with `^name` written inline.",
    ``,
    `# Rules`,
    ``,
    `- Reply with the renown document and nothing else. No preamble, no fences.`,
    `- Do not read, write or run anything. This is a question, not a job.`,
    `- If you do not know something, say so in a sequence ragged \`^unknown\`.`,
  ].join("\n");
}

interface Ran {
  readonly stdout: string;
  readonly exitCode: number | null;
}

/**
 * {<Every agent runs with its working directory in a FRESH TEMP DIRECTORY, not
 * in the corpus. Both of these CLIs are coding agents that will happily read
 * and write the tree they are started in, and reckon is asking a question, not
 * commissioning an edit. The prompt says not to; the cwd is what makes it true.
 * The tree it could damage is the one holding the very task records it was
 * asked about. ^invariant ^an-agent-answering-a-question-gets-no-repo>}
 */
async function runAgent(agent: Agent, prompt: string): Promise<Ran> {
  if (agent.name === "codex") {
    const runtime = new CodexAppServerRuntime();
    const envelope = makeAgentEnvelope({
      rootTaskId: "legacy-read-only",
      nodeId: `legacy-${Date.now().toString(36)}`,
      parentNodeId: null,
      parentGoalDigest: null,
      goal: "Answer the legacy Reckon brief without tools",
      sourceScopes: [],
      tools: [],
      deadline: new Date(Date.now() + AGENT_TIMEOUT_MS).toISOString(),
      budget: { tokens: 20_000, elapsedMs: AGENT_TIMEOUT_MS },
      depth: 0,
      maxChildren: 0,
    });
    const disclosure = makeDisclosureManifest({
      taskId: envelope.rootTaskId,
      promptDigest: digestOf(prompt),
      facts: [],
      omittedClasses: ["all-private-records"],
      createdAt: new Date().toISOString(),
    });
    const result = await runtime.run({ envelope, prompt, disclosure, checkpoint: null, tools: [] });
    return { stdout: result.text, exitCode: 0 };
  }
  // {<Only the FLAGS are guarded, never the brief. The flags are reckon's own,
  //  and a credential in one would be reckon spending the wrong purse; the
  //  brief is the person's words, and refusing a task because its title says
  //  `sk-` would be a guard that punishes writing about credentials.
  //  ^invariant ^guard-the-flags-not-the-prose>}
  assertNoCredentialFlags([agent.bin, ...agent.flags]);

  const env = subscriptionEnv(process.env);
  assertSubscriptionOnly(env);

  const argv = agent.deliver === "argv"
    ? [...agent.flags, agent.promptFlag ?? "-p", prompt]
    : [...agent.flags];
  const cwd = mkdtempSync(join(tmpdir(), `reckon-${agent.name}-`));

  return new Promise<Ran>((resolve, reject) => {
    const child = spawn(agent.bin, argv, { cwd, env, stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => { child.kill("SIGKILL"); }, AGENT_TIMEOUT_MS);

    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => { stdout += chunk; });
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => { stderr += chunk; });
    child.on("error", (thrown) => { clearTimeout(timer); reject(thrown); });
    child.on("close", (code) => {
      clearTimeout(timer);
      // stderr is kept only when there is nothing else to show: an agent that
      // failed says why there, and a note saying "exit 1" and nothing else is
      // a note nobody can act on.
      resolve({ stdout: stdout.trim() === "" && stderr.trim() !== "" ? stderr : stdout, exitCode: code });
    });

    child.stdin.on("error", () => undefined);
    child.stdin.end(agent.deliver === "stdin" ? prompt : "", "utf8");
  });
}

/**
 * The runner. Both agents always fire, because comparing them over time is the
 * stated reason there are two.
 */
export const LLM_CLI: Runner = {
  name: "llm-cli",
  what: "asks the CLIs you are logged into — a subscription, never API credit",

  available: async (brief?: Brief): Promise<Availability> => {
    const missing: string[] = [];
    let selected: readonly Agent[];
    try { selected = brief === undefined ? AGENTS : agentsForBrief(brief); }
    catch (error) { return refuse(error instanceof Error ? error.message : String(error)); }
    for (const agent of selected) {
      if (agent.name === "codex") {
        const availability = await new CodexAppServerRuntime().available();
        if (!availability.ready) missing.push(availability.why ?? agent.bin);
      } else if (!(await onPath(agent.bin))) missing.push(agent.bin);
    }
    if (missing.length > 0) {
      return refuse(`${missing.join(" and ")} unavailable — install the supported CLI and log in`);
    }
    try {
      assertSubscriptionOnly(subscriptionEnv(process.env));
    } catch (thrown) {
      return refuse(thrown instanceof Error ? thrown.message : String(thrown));
    }
    return { ready: true, why: null };
  },

  run: async (brief: Brief, task: Task): Promise<readonly Note[]> => {
    const prompt = promptOf(brief, task);
    const stamp = stampOf(brief.resolvedAt);
    const stripped = strippedNames(process.env);

    const notes: Note[] = [];
    for (const agent of agentsForBrief(brief)) {
      let body: string;
      let exitCode: number | null;
      try {
        const ran = await runAgent(agent, prompt);
        exitCode = ran.exitCode;
        body = ran.stdout.trim();
        if (body === "") {
          body = `The run returned nothing on stdout. exit ${String(ran.exitCode)}.\n`;
        }
      } catch (thrown) {
        // {<A failed run is STILL A NOTE. A silent failure would make the
        //  comparison between two agents a lie: the reader would see one note
        //  and conclude the other agent had nothing to say, when it never ran.
        //  ^invariant ^a-failed-run-is-still-a-note>}
        exitCode = null;
        body = `The run could not be made.\n\n  ${thrown instanceof Error ? thrown.message : String(thrown)}\n`;
      }

      if (stripped.length > 0) {
        body += `\n{<This run was launched with ${String(stripped.length)} credential ` +
          `variable(s) stripped from its environment (${stripped.join(", ")}), because ` +
          `${BILLING_SITE} pins reckon to subscription billing. ^billing ^subscription>}\n`;
      }

      notes.push({
        runner: "llm-cli",
        agent: agent.name,
        taskId: task.id,
        stamp,
        body,
        revision: brief.revision,
        exitCode,
      });
    }
    return notes;
  },
};
