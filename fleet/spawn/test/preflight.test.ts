/**
 * Red suite for the spawn driver's auth preflight.
 *
 * {<Contract: fleet/spawn/preflight-contract.rn. This suite was authored and
 * run RED before the implementation existed; the implementation was then
 * written while the design review of this same suite was still running, which
 * is a recorded process deviation (see the landing commit), not the intended
 * order. ^contract ^red-first ^deviation>}
 *
 * {<Fixture provenance, per shape rather than in one sweep: MISSING and
 * UNKNOWN MODEL are captured `codex` 0.145.0 stderr; SUCCESS is captured with
 * the streams separated, and its stderr half is trimmed as declared below;
 * REVOKED is RECONSTRUCTED from terminal scrollback, because that credential
 * state could not be reproduced after the re-login. ^evidence ^provenance>}
 *
 * {<The whole suite is pure: no network, no credential, no box. That is the
 * point of the classifier/port split — the half that decides can be exercised
 * with deliberately wrong observations on any host, exactly as
 * battery-native.ts does for kernel denials. ^invariant ^purity>}
 */
import { describe, expect, test } from "bun:test";

import {
  PREFLIGHT_DEADLINE_MS,
  canaryPrompt,
  classifyPreflight,
  makeCanary,
  preflight,
  preflightGuidance,
} from "../preflight.ts";
import type { PreflightObservation, PreflightRunner } from "../preflight.ts";

/**
 * MEASURED with SEPARATED streams on soverain-hetzner, 2026-08-28: a real
 * `codex exec -m gpt-5.6-terra` success writes the answer and NOTHING else to
 * stdout — byte-exact, 19 bytes, `CANARY-STREAM-TEST\n` — while the banner and
 * the echoed prompt go to stderr. An earlier fixture here put the whole
 * transcript in stdout; that was a `2>&1` terminal capture, not stdout, and it
 * would have made the line-alone answer check look untested.
 *
 * The stderr fixture below is TRIMMED, and says so: it carries the banner and
 * the echoed prompt, and omits the real run's trailing `codex` / answer /
 * `tokens used` section. Nothing consults stderr for the token, so the trim is
 * behaviourally inert — but B2 was fixture fidelity, so the trim is declared
 * rather than left for a reader to discover.
 */
function success(token: string): PreflightObservation {
  return {
    model: "gpt-5.6-terra",
    expectedToken: token,
    exitCode: 0,
    stdout: `${token}\n`,
    stderr: SUCCESS_STDERR(token),
  };
}

/** The real success stderr shape: banner, then the echoed prompt. */
function SUCCESS_STDERR(token: string): string {
  return (
    "Reading additional input from stdin...\nOpenAI Codex v0.145.0\n--------\nworkdir: /root\n" +
    "model: gpt-5.6-terra\nprovider: openai\napproval: never\nsandbox: read-only\n" +
    "reasoning effort: max\nreasoning summaries: none\nsession id: 01a04aae-4dab-75d1-9c61-e00ce354fad4\n" +
    `--------\nuser\n${canaryPrompt(token)}\n`
  );
}

/** MEASURED 2026-08-28, as `sol` whose HOME holds no .codex/auth.json. */
const MISSING_STDERR =
  "ERROR: Reconnecting... 5/5\n" +
  'ERROR: unexpected status 401 Unauthorized: Missing bearer or basic authentication in header, url: https://api.openai.com/v1/responses, cf-ray: a327092529ccb57f-PDX, request id: req_d94f1d90fa884f678dd1edf3aeb2c6bc\n';

/** MEASURED 2026-08-28 before the re-login: the stored token was revoked. */
const REVOKED_STDERR =
  "ERROR: codex_api::endpoint::responses_websocket: failed to connect to websocket: HTTP error: 401 Unauthorized, url: wss://chatgpt.com/backend-api/codex/responses\n" +
  'ERROR: codex_login::auth::manager: Failed to refresh token: 401 Unauthorized: {\n  "error": {\n    "message": "Your session has ended. Please log in again.",\n    "type": "invalid_request_error",\n    "param": null,\n    "code": "refresh_token_invalidated"\n  }\n}\n' +
  "ERROR: Your access token could not be refreshed because your refresh token was revoked. Please log out and sign in again.\n";

/** MEASURED 2026-08-28 with a deliberately fake model id. */
const UNKNOWN_MODEL_STDERR =
  'ERROR: {"type":"error","status":400,"error":{"type":"invalid_request_error","message":"The \'gpt-5.6-nonexistent-xyz\' model is not supported when using Codex with a ChatGPT account."}}\n';

describe("the canary token", () => {
  test("is fresh per call — a replayed transcript cannot satisfy a later preflight", () => {
    const a = makeCanary();
    const b = makeCanary();
    expect(a).not.toBe(b);
  });

  test("is shaped so it cannot collide with ordinary prose in a transcript", () => {
    const token = makeCanary();
    expect(token).toMatch(/^SOVERAIN-PREFLIGHT-[0-9a-f]{16}$/);
  });
});

describe("SUCCESS is positive — the token must come back", () => {
  test("exit 0 with the canary echoed passes", () => {
    const token = makeCanary();
    expect(classifyPreflight(success(token)).ok).toBe(true);
  });

  test("exit 0 with output but no answer fails as no-canary", () => {
    const token = makeCanary();
    const verdict = classifyPreflight({ ...success(token), stdout: "session id: x\n--------\nuser\nReply\ncodex\n" });
    expect(verdict.ok).toBe(false);
    if (!verdict.ok) expect(verdict.reason).toBe("no-canary");
  });

  test("the token as a PREFIX of a longer line is not an answer", () => {
    const token = makeCanary();
    const verdict = classifyPreflight({ ...success(token), stdout: `${token} — and here is some commentary\n` });
    expect(verdict.ok).toBe(false);
    if (!verdict.ok) expect(verdict.reason).toBe("no-canary");
  });

  test("a passing verdict names the model it was asked about", () => {
    const token = makeCanary();
    const verdict = classifyPreflight({ ...success(token), model: "gpt-5.6-sol" });
    expect(verdict.ok).toBe(true);
    expect(verdict.model).toBe("gpt-5.6-sol");
  });

  test("a DIFFERENT run's canary does not pass this one", () => {
    const mine = makeCanary();
    const theirs = makeCanary();
    const verdict = classifyPreflight({ ...success(theirs), expectedToken: mine });
    expect(verdict.ok).toBe(false);
  });

  test("a failed call whose echoed prompt carries the token still classifies auth-missing", () => {
    const token = makeCanary();
    const verdict = classifyPreflight({
      model: "gpt-5.6-terra",
      expectedToken: token,
      exitCode: 1,
      stdout: `user\n${canaryPrompt(token)}\n`,
      stderr: MISSING_STDERR,
    });
    expect(verdict.ok).toBe(false);
    if (!verdict.ok) expect(verdict.reason).toBe("auth-missing");
  });

  test("a MERGED-stream transcript whose only token is the echoed prompt FAILS as no-canary", () => {
    // The whole reason the answer must stand alone on its line: if a driver
    // ever captures with 2>&1, the prompt echo lands in stdout and a bare
    // substring check would pass a call the model never answered. Clean
    // stderr and exit 0 here, so nothing but the answer rule can catch it.
    const token = makeCanary();
    const verdict = classifyPreflight({
      model: "gpt-5.6-terra",
      expectedToken: token,
      exitCode: 0,
      stdout: `--------\nuser\n${canaryPrompt(token)}\ncodex\n`,
      stderr: "",
    });
    expect(verdict.ok).toBe(false);
    if (!verdict.ok) expect(verdict.reason).toBe("no-canary");
  });

  test("retry noise in stderr never vetoes a returned canary — the answer decides", () => {
    // Measured: codex retries ("Reconnecting... 5/5"), so a transient 401 on an
    // early attempt can leave an auth needle in stderr while the run still
    // answers. Classification writes the message; it never decides the verdict.
    const token = makeCanary();
    const verdict = classifyPreflight({
      model: "gpt-5.6-terra",
      expectedToken: token,
      exitCode: 0,
      stdout: `${token}\n`,
      stderr: `${MISSING_STDERR}${SUCCESS_STDERR(token)}`,
    });
    expect(verdict.ok).toBe(true);
  });
});

describe("the four measured shapes classify from their real bytes", () => {
  test("MISSING: no credential for the invoking user", () => {
    const token = makeCanary();
    const verdict = classifyPreflight({
      model: "gpt-5.6-terra", expectedToken: token, exitCode: 1, stdout: "", stderr: MISSING_STDERR,
    });
    expect(verdict.ok).toBe(false);
    if (!verdict.ok) {
      expect(verdict.reason).toBe("auth-missing");
      expect(verdict.detail).toContain("Missing bearer");
    }
  });

  test("REVOKED: the stored credential exists and the server rejected it", () => {
    const token = makeCanary();
    const verdict = classifyPreflight({
      model: "gpt-5.6-sol", expectedToken: token, exitCode: 1, stdout: "", stderr: REVOKED_STDERR,
    });
    expect(verdict.ok).toBe(false);
    if (!verdict.ok) {
      expect(verdict.reason).toBe("auth-revoked");
      // The detail must carry the machine code, which is what survives a
      // transcript reconstruction; a dropped detail is a silent regression.
      expect(verdict.detail).toMatch(/refresh_token_invalidated|session has ended/);
    }
  });

  test("REVOKED classifies from its bytes even on a SUCCESS-shaped exit code", () => {
    // The revoked case's exit code was never cleanly measured, so the
    // classifier must not depend on it in either direction.
    const token = makeCanary();
    const verdict = classifyPreflight({
      model: "gpt-5.6-sol", expectedToken: token, exitCode: 0, stdout: "", stderr: REVOKED_STDERR,
    });
    expect(verdict.ok).toBe(false);
    if (!verdict.ok) expect(verdict.reason).toBe("auth-revoked");
  });

  test("UNKNOWN MODEL: the id is not served to this account", () => {
    const token = makeCanary();
    const verdict = classifyPreflight({
      model: "gpt-5.6-nonexistent-xyz", expectedToken: token, exitCode: 1, stdout: "", stderr: UNKNOWN_MODEL_STDERR,
    });
    expect(verdict.ok).toBe(false);
    if (!verdict.ok) {
      expect(verdict.reason).toBe("model-unknown");
      expect(verdict.detail).toContain("gpt-5.6-nonexistent-xyz");
    }
  });

  test("the three failure shapes are distinguished, not collapsed into one reason", () => {
    const token = makeCanary();
    const reasons = [MISSING_STDERR, REVOKED_STDERR, UNKNOWN_MODEL_STDERR].map((stderr) => {
      const v = classifyPreflight({ model: "m", expectedToken: token, exitCode: 1, stdout: "", stderr });
      return v.ok ? "ok" : v.reason;
    });
    expect(new Set(reasons).size).toBe(3);
  });
});

describe("fail-closed on the unseen", () => {
  test("an unrecognized failure is UNKNOWN, never a pass", () => {
    const token = makeCanary();
    const verdict = classifyPreflight({
      model: "gpt-5.6-terra", expectedToken: token, exitCode: 1, stdout: "",
      stderr: "ERROR: something nobody has ever seen before\n",
    });
    expect(verdict.ok).toBe(false);
    if (!verdict.ok) expect(verdict.reason).toBe("unknown");
  });

  test("a totally silent run (no output, no error, exit 0) fails", () => {
    const token = makeCanary();
    const verdict = classifyPreflight({
      model: "gpt-5.6-terra", expectedToken: token, exitCode: 0, stdout: "", stderr: "",
    });
    expect(verdict.ok).toBe(false);
  });

  test("a spawn that never started is reported as itself, not as a stream problem", () => {
    // MEASURED on the box: an executor identity that cannot execute the binary
    // yields spawnSync error EACCES with status undefined. An earlier draft
    // dropped the error and told the operator to check stream capture — the
    // wrong layer entirely.
    const token = makeCanary();
    const verdict = classifyPreflight({
      model: "gpt-5.6-terra", expectedToken: token, exitCode: null, stdout: "",
      stderr: "ERROR: Error: EACCES: permission denied, posix_spawn 'codex'\n",
    });
    expect(verdict.ok).toBe(false);
    if (!verdict.ok) {
      expect(verdict.reason).toBe("unknown");
      expect(verdict.detail).toContain("EACCES");
    }
  });

  test("a timeout-shaped null exit code is no-response, NOT no-canary", () => {
    // The distinction is the whole point: `no-canary` tells the operator to
    // check stream capture, which is the wrong advice for a hang. A regression
    // that collapses the two reclassifies every timeout into wrong guidance.
    const token = makeCanary();
    const verdict = classifyPreflight({
      model: "gpt-5.6-terra", expectedToken: token, exitCode: null, stdout: "", stderr: "",
    });
    expect(verdict.ok).toBe(false);
    if (!verdict.ok) {
      expect(verdict.reason).toBe("no-response");
      expect(preflightGuidance(verdict.reason, verdict.model, "sol")).toContain("deadline");
    }
  });

  test("the deadline is a pinned constant, not an incidental", () => {
    // A preflight that can hang is the opposite of failing loudly, so the
    // bound is part of the contract's pinned invocation rather than a value
    // any later edit may quietly relax.
    expect(PREFLIGHT_DEADLINE_MS).toBe(180_000);
  });
});

const REASONS = ["auth-revoked", "auth-missing", "model-unknown", "no-canary", "no-response", "unknown"] as const;

describe("guidance is data, and names the act", () => {
  test("every reason yields distinct guidance — not one generic string reused", () => {
    const texts = REASONS.map((r) => preflightGuidance(r, "gpt-5.6-terra", "sol"));
    expect(new Set(texts).size).toBe(REASONS.length);
    for (const text of texts) expect(text.length).toBeGreaterThan(40);
  });

  test("the revoked guidance carries the incident's actual lesson — status lies", () => {
    const text = preflightGuidance("auth-revoked", "gpt-5.6-terra", "sol");
    expect(text).toContain("codex login status");
    expect(text).toContain("codex login");
  });

  test("the MISSING guidance names the invoking user, since that is the whole diagnosis", () => {
    expect(preflightGuidance("auth-missing", "gpt-5.6-terra", "sol")).toContain("sol");
  });

  test("guidance never names a model other than the one that failed", () => {
    for (const reason of REASONS) {
      const text = preflightGuidance(reason, "gpt-5.6-terra", "sol");
      for (const mentioned of text.match(/gpt-5\.6-[a-z-]+/g) ?? []) {
        expect(mentioned).toBe("gpt-5.6-terra");
      }
    }
  });
});

describe("the wiring — preflight() must consume what the runner actually returned", () => {
  function capturing(reply: (token: string) => { exitCode: number | null; stdout: string; stderr: string }) {
    const seen: string[] = [];
    const runner: PreflightRunner = (_argv, token) => {
      seen.push(token);
      return reply(token);
    };
    return { runner, seen };
  }

  test("the token the runner is asked to echo is the token the verdict requires", () => {
    let handed = "";
    const runner: PreflightRunner = (_argv, token) => {
      handed = token;
      return { exitCode: 0, stdout: `${token}\n`, stderr: "" };
    };
    const verdict = preflight("gpt-5.6-terra", { runner });
    expect(verdict.ok).toBe(true);
    expect(handed).toMatch(/^SOVERAIN-PREFLIGHT-[0-9a-f]{16}$/);
  });

  test("a silent runner fails — preflight cannot fabricate its own observation", () => {
    const { runner } = capturing(() => ({ exitCode: 0, stdout: "", stderr: "" }));
    expect(preflight("gpt-5.6-terra", { runner }).ok).toBe(false);
  });

  test("a runner echoing a DIFFERENT token fails — the verdict is bound to this call", () => {
    const { runner } = capturing(() => ({ exitCode: 0, stdout: `${makeCanary()}\n`, stderr: "" }));
    expect(preflight("gpt-5.6-terra", { runner }).ok).toBe(false);
  });

  test("two calls hand the runner two different tokens", () => {
    const { runner, seen } = capturing((token) => ({ exitCode: 0, stdout: `${token}\n`, stderr: "" }));
    preflight("gpt-5.6-terra", { runner });
    preflight("gpt-5.6-terra", { runner });
    expect(seen).toHaveLength(2);
    expect(seen[0]).not.toBe(seen[1]);
  });

  test("the DEFAULT runner surfaces a spawn that never started, with its real cause", () => {
    // Exercises defaultRunner itself, not a hand-built observation: a missing
    // binary makes spawnSync set `error` and leave `status` undefined, and the
    // runner must carry that into stderr or the operator gets told to check
    // stream capture for what is really an exec failure. Hermetic — no
    // network, no box, no credential.
    const verdict = preflight("gpt-5.6-terra", { argv: ["soverain-no-such-binary-xyz"] });
    expect(verdict.ok).toBe(false);
    if (!verdict.ok) {
      expect(verdict.reason).toBe("unknown");
      expect(verdict.detail).toMatch(/ENOENT|not found|no such file/i);
    }
  });

  test("the runner is given the model's argv, and the prompt demands exactly the token", () => {
    let argvSeen: readonly string[] = [];
    const runner: PreflightRunner = (argv, token) => {
      argvSeen = argv;
      return { exitCode: 0, stdout: `${token}\n`, stderr: "" };
    };
    preflight("gpt-5.6-terra", { runner });
    expect(argvSeen).toEqual(["codex", "exec", "-m", "gpt-5.6-terra", "--skip-git-repo-check"]);
    expect(canaryPrompt("TOK")).toBe("Reply with exactly: TOK");
  });
});
