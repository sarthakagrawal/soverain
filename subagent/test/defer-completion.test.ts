/**
 * Red-phase suite for the harness defect of DECISIONS.md 2026-08-14 — the
 * kill-race flavor of the completion-state lie: `record-attempt` (running
 * inside pre-commit) marks the final subtask — and therefore the task —
 * completed BEFORE git writes the commit object. Both dispatchers treat
 * DB-completed as final, and their finalize paths immediately
 * `await killJules(pid)` — killing the executor's process group while its
 * `git commit` sits between pre-commit and the ref move. Result: DB success
 * with branch-ahead 0 (task 5b1253d2, third lie instance; the
 * verifyBranchAdvanced guard converts the silent loss into a preserved
 * worktree, but every hit costs a manual recovery ritual — and the R3 epoch
 * dispatches seven tasks on a serial dependency chain).
 *
 * Target design (dispatcher-side; SUCCESS path only):
 * `subagent/spawn-jules.ts` exports
 *   waitForJulesExit(pid: number, graceMs: number, pollMs?: number): Promise<boolean>
 * — a pure liveness wait with no DB dependency and NO kill side effect:
 * poll `isJulesAlive`-style (default pollMs 500) until the process exits
 * (resolve true, promptly — within about one poll of the exit) or the grace
 * expires (resolve false, process untouched). BOTH dispatchers'
 * success paths await it (grace 120_000) BEFORE their killJules call, so an
 * executor whose tests already passed gets to land its commit and exit
 * naturally; on false (grace exhausted) they kill as today, and the
 * downstream branch-ahead guard still catches unlanded commits.
 * Failure/timeout paths keep the immediate kill.
 *
 * The helper is reached through the module namespace so the suite is red
 * (failing tests, not a load error) while the export does not exist yet —
 * the branch-ahead.test.ts pattern. Behavioral tests spawn real short-lived
 * processes via Bun.spawn (`sleep` is portable and signal-clean); timing
 * assertions use CI-generous bounds — loose upper bounds well under bun's
 * per-test timeout, sub-grace lower bounds — never tight ms windows.
 * Dispatcher wiring uses readFileSync source pins, the house pattern for
 * "this file wires that seam" (a full dispatch is unspawnable in-test).
 *
 * 6 tests, all red at authoring: the export does not exist and neither
 * dispatcher references it.
 */
import { describe, test, expect } from "bun:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as SJ from "../spawn-jules.ts";

const { isJulesAlive } = SJ;

const DISPATCH_TASK = fileURLToPath(new URL("../orchestrator-commands/dispatch-task.ts", import.meta.url));
const ORCHESTRATE = fileURLToPath(new URL("../orchestrator-commands/orchestrate.ts", import.meta.url));

/** The helper under test, reached through the namespace so the suite is red
 * (failing tests, not a load error) while the export does not exist yet. */
const waitForJulesExit = (SJ as Record<string, unknown>)["waitForJulesExit"] as (
  pid: number,
  graceMs: number,
  pollMs?: number,
) => Promise<boolean>;

describe("waitForJulesExit — the success-path grace wait (DECISIONS 2026-08-14 kill-race)", () => {
  test("spawn-jules.ts exports the helper", () => {
    expect(typeof (SJ as Record<string, unknown>)["waitForJulesExit"]).toBe("function");
  });

  test("a process that exits on its own resolves true well within the grace", async () => {
    // The healthy dispatch shape: executor finishes committing and exits;
    // the wait must hand control back promptly, not sit out the full grace.
    const proc = Bun.spawn(["sleep", "0.2"]);
    try {
      expect(isJulesAlive(proc.pid)).toBe(true); // vacuity: a real, live process
      const start = Date.now();
      const exited = await waitForJulesExit(proc.pid, 10_000);
      const elapsed = Date.now() - start;
      expect(exited).toBe(true);
      // Loose CI-safe bound — the pin is "nowhere near the 10s grace".
      expect(elapsed).toBeLessThan(3_000);
      // True must mean actually gone: guards an implementation that
      // resolves true without ever looking at the pid.
      expect(isJulesAlive(proc.pid)).toBe(false);
    } finally {
      proc.kill();
      await proc.exited;
    }
  });

  test("a process that outlives the grace resolves false — after the grace, and unharmed", async () => {
    // The hung-executor shape: grace expires, the helper reports false and
    // the DISPATCHER decides to kill. The helper itself never signals.
    const proc = Bun.spawn(["sleep", "30"]);
    try {
      expect(isJulesAlive(proc.pid)).toBe(true);
      const start = Date.now();
      const exited = await waitForJulesExit(proc.pid, 800, 100);
      const elapsed = Date.now() - start;
      expect(exited).toBe(false);
      // Vacuity guard: it genuinely waited the grace out (no instant false)…
      expect(elapsed).toBeGreaterThanOrEqual(700);
      // …and did not hang far beyond it.
      expect(elapsed).toBeLessThan(4_000);
      // Pure observation: the survivor is untouched — the kill remains the
      // caller's move, after the wait. This is what keeps the helper a
      // directly-testable seam with no side effects.
      expect(isJulesAlive(proc.pid)).toBe(true);
    } finally {
      proc.kill();
      await proc.exited;
    }
  });

  test("an already-dead pid resolves true immediately", async () => {
    // The executor may have exited before finalize even runs; the wait must
    // cost ~nothing, not a poll-loop's worth of grace.
    const proc = Bun.spawn(["sleep", "0"]);
    expect(await proc.exited).toBe(0); // vacuity: a real process ran and was reaped
    const start = Date.now();
    const exited = await waitForJulesExit(proc.pid, 5_000);
    const elapsed = Date.now() - start;
    expect(exited).toBe(true);
    expect(elapsed).toBeLessThan(1_500); // nowhere near the 5s grace
  });

  test("resolution tracks the actual exit within about one poll", async () => {
    // pollMs is honored as the observation cadence: exit at ~500ms with a
    // 100ms poll must resolve shortly after the exit. Bounds are deliberately
    // loose (CI-safe) — the lower bound proves it observed the process's
    // ~500ms life rather than resolving true early; the upper bound proves
    // it did not keep polling long after the death.
    const proc = Bun.spawn(["sleep", "0.5"]);
    try {
      const start = Date.now();
      const exited = await waitForJulesExit(proc.pid, 10_000, 100);
      const elapsed = Date.now() - start;
      expect(exited).toBe(true);
      expect(elapsed).toBeGreaterThanOrEqual(350);
      expect(elapsed).toBeLessThan(2_500);
      expect(isJulesAlive(proc.pid)).toBe(false);
    } finally {
      proc.kill();
      await proc.exited;
    }
  });
});

describe("dispatcher wiring — the success path waits before it kills (source pins)", () => {
  test("both dispatchers import waitForJulesExit from ../spawn-jules and call it before their first killJules call", () => {
    // STRUCTURAL PIN, not behavioral: a full dispatch is unspawnable in-test
    // (it would insert a task, provision a worktree, and spawn a live claude
    // process), so the seam is pinned the branch-ahead way — the import, the
    // call, and the ordering that puts the wait ahead of the kill. In both
    // files the FIRST `killJules(` call site is the finalize-path kill that
    // today races `git commit` (dispatch-task.ts finalize; orchestrate.ts
    // finalizeTask); the success-only conditioning is behavioral and lives
    // in the implementer's contract, not in this pin.
    for (const path of [DISPATCH_TASK, ORCHESTRATE]) {
      const source = readFileSync(path, "utf8");
      // Imported from the single owner, alongside the existing spawn seam.
      expect(
        /import\s*\{[^}]*\bwaitForJulesExit\b[^}]*\}\s*from\s*["']\.\.\/spawn-jules(\.ts)?["']/.test(source),
      ).toBe(true);
      // Called (paren distinguishes the call site from the import line)…
      const waitCall = source.indexOf("waitForJulesExit(");
      expect(waitCall).toBeGreaterThan(-1);
      // …BEFORE the first kill call site: waiting after the kill would be
      // exactly the defect with extra steps.
      const killCall = source.indexOf("killJules(");
      expect(killCall).toBeGreaterThan(-1);
      expect(waitCall).toBeLessThan(killCall);
    }
  });
});
