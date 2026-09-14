import { describe, expect, test } from "bun:test";
import { descriptorFor } from "../src/catalog.js";
import { launchKey, recordedLauncher, type Launch, type LaunchOutcome, type Launcher } from "../src/launcher.js";
import { agentCliProvider, gitDiffReader, recordedDiffReader } from "../src/workspace.js";
import { mockLauncher, mockWorkspaceProvider } from "../src/mock.js";

/**
 * Nothing in this file spawns anything. Every launcher is recorded or captured,
 * which is what "a recorded-fixture test per adapter running offline" means, and
 * it is also why no test here hands a child an environment at all — the one
 * seam that would (test-preload.ts's GIT_* filter) is never reached.
 */
function capturing(outcome: LaunchOutcome): { launcher: Launcher; seen: Launch[] } {
  const seen: Launch[] = [];
  const launcher: Launcher = {
    kind: "mock",
    launch(launch: Launch): LaunchOutcome {
      seen.push(launch);
      return outcome;
    },
  };
  return { launcher, seen };
}

const ran = (stdout: string): LaunchOutcome => ({ kind: "ran", exitCode: 0, stdout, stderr: "", timedOut: false });

describe("the agent-CLI adapter", () => {
  const claude = descriptorFor("claude")!;
  const ask = { tier: "builder" as const, cwd: "/tmp/ws", prompt: "add a test", timeoutMs: 5_000 };

  test("the argv it actually launches with carries --safe-mode and no bypass of any kind", async () => {
    const { launcher, seen } = capturing(ran("done"));
    const provider = agentCliProvider({ descriptor: claude, launcher, diffReader: recordedDiffReader("diff --git a/x b/x\n") });
    const reply = await provider.run(ask);
    expect(reply.kind).toBe("done");
    expect(seen).toHaveLength(1);
    const args = seen[0]!.args;
    expect(args).toContain("--safe-mode");
    expect(args).not.toContain("--bare");
    expect(args).not.toContain("--dangerously-skip-permissions");
    expect(args).not.toContain("--dangerously-bypass-approvals-and-sandbox");
    expect(args.some((arg) => arg.includes("dangerous") || arg.includes("bypass") || arg.includes("yolo"))).toBe(false);
    expect(seen[0]!.command).toBe("claude");
    expect(seen[0]!.cwd).toBe("/tmp/ws");
  });

  test("the prompt travels in argv and not on stdin, because the audited seam has no stdin", async () => {
    const { launcher, seen } = capturing(ran("done"));
    await agentCliProvider({ descriptor: claude, launcher, diffReader: recordedDiffReader("") }).run(ask);
    expect(seen[0]!.stdin).toBe("");
    expect(seen[0]!.args.at(-1)).toBe("add a test");
  });

  test("a replayed fixture produces the diff, with no binary and no network present", async () => {
    const launch: Launch = {
      command: "claude",
      args: ["--print", "--safe-mode", "--model", "claude-opus-5", "--output-format", "text", "add a test"],
      stdin: "",
      cwd: "/tmp/ws",
      timeoutMs: 5_000,
    };
    const launcher = recordedLauncher([{ key: launchKey(launch), outcome: ran("wrote one file") }]);
    const reply = await agentCliProvider({ descriptor: claude, launcher, diffReader: recordedDiffReader("+ a line\n") }).run(ask);
    expect(reply).toEqual({ kind: "done", diff: "+ a line\n", stdout: "wrote one file", modelId: "claude-opus-5" });
  });

  test("a denied preflight is reported as a refusal and never thrown", async () => {
    const launcher = mockLauncher({ kind: "denied", reason: "proc.exec denied" });
    const reply = await agentCliProvider({ descriptor: claude, launcher, diffReader: recordedDiffReader("") }).run(ask);
    expect(reply.kind).toBe("refused");
    if (reply.kind !== "done") expect(reply.reason).toContain("proc.exec denied");
  });

  test("a timeout, a non-zero exit and a failed diff are three different results", async () => {
    const timedOut = await agentCliProvider({
      descriptor: claude,
      launcher: mockLauncher({ kind: "ran", exitCode: null, stdout: "", stderr: "", timedOut: true }),
      diffReader: recordedDiffReader(""),
    }).run(ask);
    expect(timedOut.kind).toBe("timeout");

    const failed = await agentCliProvider({
      descriptor: claude,
      launcher: mockLauncher({ kind: "ran", exitCode: 2, stdout: "", stderr: "boom", timedOut: false }),
      diffReader: recordedDiffReader(""),
    }).run(ask);
    expect(failed.kind).toBe("error");

    const undiffable = await agentCliProvider({
      descriptor: claude,
      launcher: mockLauncher(ran("ok")),
      diffReader: { read: () => ({ ok: false, reason: "no repository here" }) },
    }).run(ask);
    expect(undiffable.kind).toBe("error");
    if (undiffable.kind !== "done") expect(undiffable.reason).toBe("no repository here");
  });

  test("each of the three agent CLIs gets argv of its own shape", async () => {
    for (const id of ["claude", "codex", "gemini"]) {
      const { launcher, seen } = capturing(ran(""));
      await agentCliProvider({ descriptor: descriptorFor(id)!, launcher, diffReader: recordedDiffReader("") }).run(ask);
      expect(seen[0]!.command).toBe(id);
      expect(seen[0]!.args.at(-1)).toBe("add a test");
    }
  });

  test("a provider with no binary answers with an error rather than launching nothing", async () => {
    const reply = await agentCliProvider({
      descriptor: descriptorFor("openrouter")!,
      launcher: mockLauncher(ran("")),
      diffReader: recordedDiffReader(""),
    }).run(ask);
    expect(reply.kind).toBe("error");
  });
});

describe("the diff reader", () => {
  test("it marks untracked files intent-to-add before diffing, through the same launch seam", async () => {
    const { launcher, seen } = capturing(ran("+ new file\n"));
    const read = gitDiffReader(launcher).read("/tmp/ws", 1_000);
    expect(read.ok).toBe(true);
    expect(seen.map((launch) => launch.args[1])).toEqual(["add", "diff"]);
    expect(seen.every((launch) => launch.command === "git")).toBe(true);
    expect(seen.every((launch) => Object.keys(launch).includes("stdin"))).toBe(true);
  });

  test("a denial while reading the diff becomes a reason and not an exception", async () => {
    const read = gitDiffReader(mockLauncher({ kind: "denied", reason: "no" })).read("/tmp/ws", 10);
    expect(read).toEqual({ ok: false, reason: "no" });
  });
});

describe("the mock provider is a first-class citizen", () => {
  test("it serves a workspace ask with no launcher at all", async () => {
    const reply = await mockWorkspaceProvider("+ x\n").run({ tier: "builder", cwd: "/tmp", prompt: "p", timeoutMs: 1 });
    expect(reply).toEqual({ kind: "done", diff: "+ x\n", stdout: "", modelId: "mock-builder" });
  });
});
