/**
 * The spawn driver's auth preflight — the check every agent launch passes
 * before a scope is compiled, grounded, or caged.
 *
 * Contract: fleet/spawn/preflight-contract.rn.
 *
 * {<The verdict is POSITIVE: a preflight passes only when the freshly minted
 * canary token comes back in the child's stdout. Exit codes and error strings
 * are read to WRITE a good message, never to decide the verdict — so a failure
 * shape nobody has seen yet still fails closed instead of passing as
 * unrecognized. The house's dominant defect class is a green that proves
 * nothing; this inverts the usual check on purpose. ^decision
 * ^positive-verification ^fail-closed>}
 */

import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";

/**
 * Why a preflight failed. `no-canary` means the call returned without the
 * answer; `no-response` means it produced nothing at all (a hang or a killed
 * deadline), which is a different diagnosis and a different remedy.
 */
export type PreflightReason =
  | "auth-revoked"
  | "auth-missing"
  | "model-unknown"
  | "no-canary"
  | "no-response"
  | "unknown";

/**
 * What a preflight attempt produced. The launch itself is an injected port, so
 * every branch below is exercisable with hand-built (including deliberately
 * wrong) observations on a host with no credential, no network, and no box —
 * the same split `battery-native.ts` uses for kernel-denial observations.
 */
export interface PreflightObservation {
  readonly model: string;
  readonly expectedToken: string;
  readonly exitCode: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

export type PreflightVerdict =
  | { readonly ok: true; readonly model: string }
  | {
      readonly ok: false;
      readonly model: string;
      readonly reason: PreflightReason;
      /** The operator-facing line: the classified cause, in the tool's own words. */
      readonly detail: string;
    };

const CANARY_PREFIX = "SOVERAIN-PREFLIGHT-";

/**
 * {<Fresh per call, with a random component, so a stale log, a replayed
 * transcript, or a cached response cannot satisfy a later preflight. A fixed
 * token would let yesterday's output prove today's auth. ^decision
 * ^freshness>}
 */
export function makeCanary(): string {
  return `${CANARY_PREFIX}${randomBytes(8).toString("hex")}`;
}

/** The prompt whose only correct answer is the canary. */
export function canaryPrompt(token: string): string {
  return `Reply with exactly: ${token}`;
}

/**
 * {<MEASURED on soverain-hetzner, 2026-08-28, against codex 0.145.0 — the
 * markers below are substrings of real stderr, not documentation. The
 * `auth-revoked` set was reconstructed from that morning's terminal output
 * before the credential was restored (the state could not be reproduced
 * afterward); the other two were captured to files the same sitting.
 * ^evidence ^measured>}
 */
const MARKERS: readonly { readonly reason: PreflightReason; readonly needles: readonly string[] }[] =
  Object.freeze([
    {
      reason: "auth-revoked",
      needles: ["refresh_token_invalidated", "token_invalidated", "Your session has ended", "refresh token was revoked"],
    },
    { reason: "auth-missing", needles: ["Missing bearer or basic authentication"] },
    { reason: "model-unknown", needles: ["is not supported when using Codex with a ChatGPT account"] },
  ]);

/** The first stderr line carrying the matched needle, for the operator's message. */
function firstMatchingLine(stderr: string, needles: readonly string[]): string {
  for (const line of stderr.split("\n")) {
    if (needles.some((needle) => line.includes(needle))) return line.trim();
  }
  return "";
}

/**
 * {<The canary must appear in stdout as a line of its own. A bare substring
 * check would be satisfied by the ECHOED PROMPT: measured on the box, a run's
 * stdout carries only the model's answer while the prompt echo goes to stderr,
 * but a driver that merged the two streams (`2>&1`) would hand this function a
 * transcript containing "Reply with exactly: <token>" and a naive check would
 * pass on a call the model never answered. Requiring the token to stand alone
 * on its line survives that mistake. ^decision ^anti-vacuity ^evidence>}
 */
function answered(stdout: string, token: string): boolean {
  return stdout.split("\n").some((line) => line.trim() === token);
}

/** Codex's own failure convention, present in every measured failure shape. */
function errorShaped(stderr: string): boolean {
  return stderr.split("\n").some((line) => line.trimStart().startsWith("ERROR"));
}

/**
 * PURE. Classifies one attempt.
 *
 * {<The ANSWER decides, first and alone: a line-alone canary in stdout is a
 * pass regardless of what stderr says and regardless of the exit code. Error
 * markers run only on the no-answer path, to write the message — this is
 * contract §3 taken literally, and it closes a real false negative the earlier
 * markers-first ordering had. The measured MISSING fixture shows codex
 * retrying ("Reconnecting... 5/5"), so a transient 401 on an early attempt
 * followed by a successful echo leaves a needle in stderr AND a valid token in
 * stdout; under markers-first that working credential was reported as revoked,
 * and a preflight that cries wolf gets switched off. ^decision ^ordering
 * ^false-negative ^why>}
 */
export function classifyPreflight(observation: PreflightObservation): PreflightVerdict {
  const { model, stderr, stdout, expectedToken } = observation;

  if (answered(stdout, expectedToken)) return { ok: true, model };

  for (const marker of MARKERS) {
    if (marker.needles.some((needle) => stderr.includes(needle))) {
      return {
        ok: false,
        model,
        reason: marker.reason,
        detail: firstMatchingLine(stderr, marker.needles),
      };
    }
  }

  // Nothing recognized and no answer: fail closed, and say which it was.
  // {<`unknown` is reserved for a run that FAILED in an unseen way, so it is
  // keyed on codex's own error convention — a line beginning `ERROR`, present
  // in all three measured failure shapes and absent from the success banner —
  // rather than on stderr being non-empty. A successful run's stderr always
  // carries a banner, so "stderr said something" would have classified every
  // answerless-but-healthy run as an unrecognized failure and buried the one
  // reason an operator can act on. ^decision ^evidence>}
  if (errorShaped(stderr)) {
    return {
      ok: false,
      model,
      reason: "unknown",
      detail: stderr.trim().split("\n").pop() ?? `exit ${String(observation.exitCode)}`,
    };
  }
  if (observation.exitCode === null) {
    return {
      ok: false,
      model,
      reason: "no-response",
      detail: `the call produced no verdict before its deadline (exit ${String(observation.exitCode)})`,
    };
  }
  return {
    ok: false,
    model,
    reason: "no-canary",
    detail:
      stdout.trim() === "" && stderr.trim() === ""
        ? `the call produced no output at all (exit ${String(observation.exitCode)})`
        : `the call returned without the canary on a line of its own (exit ${String(observation.exitCode)})`,
  };
}

/**
 * {<Guidance is DATA, so one text serves the console, the ledger row, and the
 * approval desk. It names the act and never proposes a different model: under
 * the plan's terra-smoke constraint, substituting a model to make a launch
 * appear to succeed is the specific prohibited behaviour. ^decision ^one-text
 * ^prohibition>}
 */
export function preflightGuidance(reason: PreflightReason, model: string, user: string): string {
  switch (reason) {
    case "auth-revoked":
      return (
        `The stored credential exists but the server has invalidated it, so no ${model} call can succeed. ` +
        `Note that \`codex login status\` will still report a healthy login — it reads the stored file and never asks the server. ` +
        `A human must run \`codex login\` on the box; agents may not enter credentials.`
      );
    case "auth-missing":
      return (
        `The invoking user \`${user}\` has no credential of its own, so ${model} was called unauthenticated. ` +
        `The account credential is root-owned by design, and an executor reads only its own bounded auth cache; ` +
        `until that cache exists for \`${user}\`, launches as \`${user}\` cannot authenticate.`
      );
    case "model-unknown":
      return (
        `The model id \`${model}\` is not served to this account. ` +
        `Confirm the id with a one-prompt call before any batch uses it; do not fall back to another model.`
      );
    case "no-canary":
      return (
        `The ${model} call returned without answering the canary, so nothing proves the credential works. ` +
        `Treat this as a failed launch, not a quiet success — check that stdout and stderr are captured separately, ` +
        `since a merged transcript carries the echoed prompt and can look like an answer.`
      );
    case "no-response":
      return (
        `The ${model} call produced no output before its deadline — a hang or a killed process, not a rejection. ` +
        `Nothing was learned about the credential; re-run the preflight before concluding anything about auth, ` +
        `and check reachability of the model endpoint from this host.`
      );
    case "unknown":
      return (
        `The ${model} call failed in a shape this preflight has not seen before, so it fails closed. ` +
        `Record the stderr verbatim and add it to the measured shapes rather than widening the pass condition.`
      );
  }
}

/** How the preflight actually launches a child. Injected so tests need no process. */
export interface PreflightRunner {
  (argv: readonly string[], token: string): { exitCode: number | null; stdout: string; stderr: string };
}

/**
 * {<The deadline is law, not an incident of the implementation: a preflight
 * that can hang is the exact opposite of failing loudly, so the runner is
 * bounded and a killed run classifies `no-response` rather than being mistaken
 * for a rejection. ^constraint ^deadline>}
 */
export const PREFLIGHT_DEADLINE_MS = 180_000;

/**
 * {<The default runner captures stdout and stderr SEPARATELY and never merges
 * them — merging is what would let the echoed prompt masquerade as an answer —
 * and appends the canary prompt as the FINAL argv element, so a caller
 * supplying custom argv must leave the prompt position last.
 * ^constraint ^streams ^argv>}
 */
export const defaultRunner: PreflightRunner = (argv, token) => {
  const run = spawnSync(argv[0]!, [...argv.slice(1), canaryPrompt(token)], {
    encoding: "utf8",
    timeout: PREFLIGHT_DEADLINE_MS,
  });
  // {<A spawn that never starts sets `error` and leaves `status` undefined —
  // measured on the box as `EACCES: permission denied, posix_spawn 'codex'`
  // when the executor identity could not execute the binary. Dropping it, as
  // an earlier draft did, reported an exec-permission failure as "the call
  // returned without the canary, check your streams" — the wrong diagnosis for
  // the wrong layer, which is the exact failure this component exists to
  // refuse. It is surfaced as an ERROR line so it classifies `unknown` and
  // carries its real cause. ^hazard ^evidence ^why>}
  const spawnError = run.error === undefined ? "" : `ERROR: ${String(run.error)}\n`;
  return {
    exitCode: typeof run.status === "number" ? run.status : null,
    stdout: run.stdout ?? "",
    stderr: `${spawnError}${run.stderr ?? ""}`,
  };
};

/**
 * Runs one preflight for one model id. The driver calls this BEFORE scope
 * compilation, `harkd ground`, and any `launcher` invocation; on a failed
 * verdict it refuses to launch and exits non-zero.
 */
export function preflight(
  model: string,
  options: { readonly argv?: readonly string[]; readonly runner?: PreflightRunner } = {},
): PreflightVerdict {
  const token = makeCanary();
  const argv = options.argv ?? ["codex", "exec", "-m", model, "--skip-git-repo-check"];
  const runner = options.runner ?? defaultRunner;
  const result = runner(argv, token);
  return classifyPreflight({ model, expectedToken: token, ...result });
}
