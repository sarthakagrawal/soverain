import { describe, expect, test } from "bun:test";
import {
  InterlockError,
  LIVE_INTERLOCK_ENV,
  launchKey,
  liveAllowed,
  recordedLauncher,
  supervisedLauncher,
  type Launch,
} from "../src/launcher.js";
import { liveFetcher, recordedFetcher, requestKey } from "../src/fetcher.js";
import { escapeRenownReply, needsEscaping } from "../src/escape.js";

/**
 * Every test in this package passes an explicit env, which OPTS OUT of
 * test-preload.ts's GIT_* sanitisation — so it sanitises itself. Nothing here
 * spawns, but the habit is the point: a suite that hands a child an env it built
 * must build it from nothing rather than from the ambient environment.
 */
const HERMETIC: Readonly<Record<string, string>> = Object.freeze({ PATH: "/usr/bin:/bin", HOME: "/nonexistent" });

const launch: Launch = {
  command: "/opt/homebrew/bin/some-agent",
  args: ["--print", "hello"],
  stdin: "",
  cwd: "/tmp/workspace",
  timeoutMs: 1_000,
};

describe("the launch seam", () => {
  test("no GIT_ variable reaches a hermetic environment this suite builds", () => {
    for (const name of Object.keys(HERMETIC)) expect(name.startsWith("GIT_")).toBe(false);
  });

  test("the key ignores the binary's directory, so a fixture survives a different install", () => {
    const elsewhere: Launch = { ...launch, command: "/usr/local/bin/some-agent" };
    expect(launchKey(elsewhere)).toBe(launchKey(launch));
  });

  test("the key relativises workspace paths, so a fixture survives a different temp dir", () => {
    const here: Launch = { ...launch, args: ["--cwd", "/tmp/workspace/src"], cwd: "/tmp/workspace" };
    const there: Launch = { ...launch, args: ["--cwd", "/var/x/src"], cwd: "/var/x" };
    expect(launchKey(here)).toBe(launchKey(there));
  });

  test("a different prompt is a different call", () => {
    expect(launchKey({ ...launch, stdin: "a" })).not.toBe(launchKey({ ...launch, stdin: "b" }));
  });

  test("a recorded launcher replays a fixture and refuses an unrecorded call by naming its key", () => {
    const outcome = { kind: "ran" as const, exitCode: 0, stdout: "ok", stderr: "", timedOut: false };
    const launcher = recordedLauncher([{ key: launchKey(launch), outcome }]);
    expect(launcher.launch(launch)).toEqual(outcome);
    const missing = launcher.launch({ ...launch, args: ["--print", "other"] });
    expect(missing.kind).toBe("denied");
    if (missing.kind === "denied") expect(missing.reason).toContain("no recorded launch for");
  });

  test("a real process is impossible without the interlock", () => {
    expect(liveAllowed({})).toBe(false);
    expect(liveAllowed({ [LIVE_INTERLOCK_ENV]: "1" })).toBe(true);
    const scope = { manifest: { workspace: { canonicalRoot: "/tmp/workspace" } } } as never;
    expect(() => supervisedLauncher({ scope, broker: {} as never, processEnv: {} })).toThrow(InterlockError);
  });
});

describe("the fetch seam", () => {
  const request = { url: "http://localhost:1234/v1/chat/completions", headers: {}, body: "{}", timeoutMs: 10 };

  test("the fixture key never includes headers, because that is where the key lives", () => {
    const withSecret = { ...request, headers: { authorization: "Bearer sk-not-a-real-key" } };
    expect(requestKey(withSecret)).toBe(requestKey(request));
  });

  test("a recorded fetcher replays, and an unrecorded call comes back as status zero", async () => {
    const fetcher = recordedFetcher([{ key: requestKey(request), response: { status: 200, body: "{}" } }]);
    expect(await fetcher.fetch(request)).toEqual({ status: 200, body: "{}" });
    const missing = await fetcher.fetch({ ...request, body: "{\"x\":1}" });
    expect(missing.status).toBe(0);
  });

  test("a live fetcher refuses to exist without the interlock", () => {
    expect(() => liveFetcher({})).toThrow(InterlockError);
  });
});

describe("renown escaping at the one point untrusted text enters a document", () => {
  test("all four active tokens are escaped, and the backslash goes first", () => {
    expect(escapeRenownReply("a\\b")).toBe("a\\\\b");
    expect(escapeRenownReply("{< ^rag >}")).toBe("\\{< \\^rag \\>}");
  });

  test("an escaped reply leaves no unescaped delimiter or caret behind", () => {
    const raw = "{<^x>}";
    expect(needsEscaping(raw)).toBe(true);
    const escaped = escapeRenownReply(raw);
    expect(/(?<!\\)\{</.test(escaped)).toBe(false);
    expect(/(?<!\\)\^/.test(escaped)).toBe(false);
  });

  test("plain prose is left alone", () => {
    expect(escapeRenownReply("nothing special here")).toBe("nothing special here");
    expect(needsEscaping("nothing special here")).toBe(false);
  });
});
