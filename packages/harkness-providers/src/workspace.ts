/**
 * {<The workspace kind. An agent CLI is handed a worktree and a prompt and its
 * result is read out of the tree as a diff — `generate(prompt) -> string` is
 * simply the wrong shape for it. ^module ^workspace ^two-kinds>}
 *
 * {<The prompt travels as the final positional argument rather than on stdin.
 * That is not a preference: the supervised launch seam passes no `input` to
 * `spawnSync`, so stdin cannot reach the child through the audited path, and
 * dropping the prompt silently would be worse than putting it in argv.
 * ^decision ^stdin-gap ^source(harkness-run-spawn-ts)>}
 *
 * {<A diff is read with `add -A -N` before `diff`, because a builder's new files
 * are untracked and an untracked file is invisible to a plain diff. The
 * intent-to-add marks are a mutation of a throwaway worktree's index and of
 * nothing else. ^diff ^untracked-files>}
 */
import type { Tier } from "@soverain/harkness-protocol/tier";

import { agentArgv, modelFor, type Family, type ProviderDescriptor } from "./catalog.js";
import type { Launcher } from "./launcher.js";

export interface WorkspaceAsk {
  readonly tier: Tier;
  readonly cwd: string;
  readonly prompt: string;
  readonly timeoutMs: number;
}

export type WorkspaceReply =
  | { readonly kind: "done"; readonly diff: string; readonly stdout: string; readonly modelId: string }
  | {
      readonly kind: "refused" | "timeout" | "error";
      readonly reason: string;
      readonly modelId: string;
    };

export interface WorkspaceProvider {
  readonly id: string;
  readonly family: Family;
  /** {<Asynchronous for every kind, because one kind is a blocking subprocess and
   * another is a loop of awaited round trips, and pretending they share a shape
   * would mean lying in one of them. ^method ^honest-shapes>} */
  run(ask: WorkspaceAsk): Promise<WorkspaceReply>;
}

export interface DiffReader {
  read(cwd: string, timeoutMs: number): { readonly ok: true; readonly diff: string } | { readonly ok: false; readonly reason: string };
}

/**
 * {<A diff read through the same audited launch seam as the agent itself, so
 * there is no second, unaudited way for this package to reach a subprocess. The
 * environment the child sees is the launch seam's own allowlist, which contains
 * no `GIT_*` name at all — the hazard that an absolute `GIT_DIR` outranks cwd
 * during repository discovery is closed by construction here.
 * ^function ^one-spawn-path ^git-env-hazard>}
 */
export function gitDiffReader(launcher: Launcher): DiffReader {
  return Object.freeze({
    read(cwd: string, timeoutMs: number) {
      const marked = launcher.launch({
        command: "git",
        args: ["--no-pager", "add", "-A", "-N", "."],
        stdin: "",
        cwd,
        timeoutMs,
      });
      if (marked.kind === "denied") return { ok: false as const, reason: marked.reason };
      const shown = launcher.launch({
        command: "git",
        args: ["--no-pager", "diff", "--no-ext-diff", "--no-color"],
        stdin: "",
        cwd,
        timeoutMs,
      });
      if (shown.kind === "denied") return { ok: false as const, reason: shown.reason };
      if (shown.timedOut) return { ok: false as const, reason: "reading the diff timed out" };
      if (shown.exitCode !== 0) return { ok: false as const, reason: `git diff exited ${String(shown.exitCode)}: ${shown.stderr}` };
      return { ok: true as const, diff: shown.stdout };
    },
  });
}

/** {<A reader that answers from a fixture, for a suite with no git and no tree. ^function ^offline>} */
export function recordedDiffReader(diff: string): DiffReader {
  return Object.freeze({
    read() {
      return { ok: true as const, diff };
    },
  });
}

export interface AgentCliOptions {
  readonly descriptor: ProviderDescriptor;
  readonly launcher: Launcher;
  readonly diffReader: DiffReader;
}

/**
 * {<One adapter for all three agent CLIs, because they differ only in argv,
 * which the catalog builds. A denial, a timeout and a non-zero exit are three
 * different results and are reported as three different results.
 * ^function ^agent-cli>}
 */
export function agentCliProvider(options: AgentCliOptions): WorkspaceProvider {
  const { descriptor, launcher, diffReader } = options;
  return Object.freeze({
    id: descriptor.id,
    family: descriptor.family,
    async run(ask: WorkspaceAsk): Promise<WorkspaceReply> {
      const modelId = modelFor(descriptor, ask.tier);
      if (descriptor.binary === undefined) {
        return { kind: "error", reason: `${descriptor.id} declares no binary and cannot serve a workspace move`, modelId };
      }
      let args: readonly string[];
      try {
        args = agentArgv(descriptor, ask.tier, ask.prompt);
      } catch (error) {
        return { kind: "error", reason: error instanceof Error ? error.message : String(error), modelId };
      }
      const outcome = launcher.launch({
        command: descriptor.binary,
        args,
        stdin: "",
        cwd: ask.cwd,
        timeoutMs: ask.timeoutMs,
      });
      if (outcome.kind === "denied") return { kind: "refused", reason: outcome.reason, modelId };
      if (outcome.timedOut) return { kind: "timeout", reason: `${descriptor.id} exceeded ${String(ask.timeoutMs)}ms`, modelId };
      if (outcome.exitCode !== 0) {
        return {
          kind: "error",
          reason: `${descriptor.id} exited ${String(outcome.exitCode)}: ${outcome.stderr.slice(0, 2_000)}`,
          modelId,
        };
      }
      const diff = diffReader.read(ask.cwd, ask.timeoutMs);
      if (!diff.ok) return { kind: "error", reason: diff.reason, modelId };
      return { kind: "done", diff: diff.diff, stdout: outcome.stdout, modelId };
    },
  });
}
