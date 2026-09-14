import { describe, expect, test } from "bun:test";
import { type Move } from "@soverain/harkness-protocol/move";
import { ProvenanceWire } from "@soverain/harkness-protocol/provenance";
import { type } from "arktype";
import { CATALOG, descriptorFor } from "../src/catalog.js";
import { CONFIG_VERSION, DEFAULT_CONFIG, descriptorsFrom, parseConfig } from "../src/config.js";
import { createRegistry, runMoves, type ProviderEntry } from "../src/registry.js";
import { buildEntries, coverage } from "../src/build.js";
import { mockChatProvider, mockFetcher, mockLauncher, mockWorkspaceProvider, refusingWorkspaceProvider } from "../src/mock.js";
import { recordedDiffReader } from "../src/workspace.js";
import type { Validator } from "../src/chat.js";

const passValidator: Validator = (value) => ({ ok: true, value });
const validators = new Map<string, Validator>([
  ["verdict@1", passValidator],
  ["workspace-summary@1", passValidator],
]);

const clock = () => "2026-09-12T00:00:00Z";

function move(overrides: Partial<Move> = {}): Move {
  return {
    moveId: "m1",
    runId: "r1",
    transport: "chat",
    tier: "judge",
    prompt: "decide",
    promptVersion: "harkness-move@1",
    expects: "verdict@1",
    caps: { timeoutMs: 60_000 },
    ...overrides,
  };
}

function entry(id: string, parts: Omit<ProviderEntry, "descriptor">): ProviderEntry {
  return { descriptor: descriptorFor(id)!, ...parts };
}

describe("the resolver", () => {
  test("it resolves a tier to a concrete model and reports what answered", () => {
    const registry = createRegistry([entry("claude", { chat: mockChatProvider("{}") })]);
    const resolved = registry.resolve({ transport: "chat", tier: "judge" });
    expect(resolved.ok).toBe(true);
    if (resolved.ok) {
      expect(resolved.servedTier).toBe("judge");
      expect(resolved.downgraded).toBe(false);
      expect(resolved.modelId.length).toBeGreaterThan(0);
      expect(resolved.adapter).toContain("agent-cli");
    }
  });

  test("a cheapest-first tier prefers the cheaper family when both can serve", () => {
    const registry = createRegistry([
      entry("claude", { chat: mockChatProvider("{}") }),
      entry("lmstudio", { chat: mockChatProvider("{}") }),
    ]);
    const resolved = registry.resolve({ transport: "chat", tier: "referee" });
    expect(resolved.ok && resolved.providerId).toBe("lmstudio");
  });

  test("a configured order overrides cost", () => {
    const registry = createRegistry(
      [entry("claude", { chat: mockChatProvider("{}") }), entry("lmstudio", { chat: mockChatProvider("{}") })],
      { ...DEFAULT_CONFIG, order: ["claude"] },
    );
    expect(registry.resolve({ transport: "chat", tier: "referee" }).ok).toBe(true);
    const resolved = registry.resolve({ transport: "chat", tier: "referee" });
    expect(resolved.ok && resolved.providerId).toBe("claude");
  });

  test("a provider is never used above the ceiling it declares", () => {
    const registry = createRegistry([entry("ollama", { chat: mockChatProvider("{}") })]);
    expect(registry.resolve({ transport: "chat", tier: "referee" }).ok).toBe(true);
    const overreach = registry.resolve({ transport: "chat", tier: "judge" });
    expect(overreach.ok).toBe(false);
    if (!overreach.ok) expect(overreach.reason).toContain("ceilings are");
  });

  test("a downgrade happens only when asked for, and says so", () => {
    const registry = createRegistry([entry("ollama", { chat: mockChatProvider("{}") })]);
    const downgraded = registry.resolve({ transport: "chat", tier: "judge", allowDowngrade: true });
    expect(downgraded.ok).toBe(true);
    if (downgraded.ok) {
      expect(downgraded.servedTier).toBe("referee");
      expect(downgraded.requestedTier).toBe("judge");
      expect(downgraded.downgraded).toBe(true);
    }
  });

  test("a child may not exceed its parent, as the delegation envelope rules", () => {
    const registry = createRegistry([entry("claude", { chat: mockChatProvider("{}") })]);
    const refused = registry.resolve({ transport: "chat", tier: "judge", parentTier: "referee" });
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.reason).toContain("exceeds the calling scope");
  });

  test("an empty registry refuses rather than throwing", () => {
    const refused = createRegistry([]).resolve({ transport: "workspace", tier: "builder" });
    expect(refused.ok).toBe(false);
  });
});

describe("runMove never throws and never downgrades in silence", () => {
  test("a chat move returns a validated value and a provenance the protocol accepts", async () => {
    const registry = createRegistry([entry("claude", { chat: mockChatProvider('{"verdict":"pass"}') })]);
    const result = await registry.runMove(move(), { validators, clock });
    expect(result.outcome).toBe("done");
    expect(result.value).toEqual({ verdict: "pass" });
    expect(ProvenanceWire(result.provenance) instanceof type.errors).toBe(false);
    expect(result.reason).toBeUndefined();
  });

  test("provenance names the tier it ran at, which is what keeps a corpus comparable", async () => {
    const registry = createRegistry([entry("claude", { chat: mockChatProvider("{}") })]);
    const result = await registry.runMove(move({ tier: "referee" }), { validators, clock });
    expect((result.provenance as { tier: string }).tier).toBe("referee");
  });

  test("an unavailable transport and tier yields a refusal with a reason, not a throw", async () => {
    const registry = createRegistry([entry("ollama", { chat: mockChatProvider("{}") })]);
    const result = await registry.runMove(move({ transport: "workspace", tier: "builder", expects: "diff@1" }), {
      validators,
      clock,
    });
    expect(result.outcome).toBe("refused");
    expect(result.reason).toBeTruthy();
    expect(result.provenance).toBeUndefined();
  });

  test("a downgraded run comes back carrying the downgrade in its reason", async () => {
    const registry = createRegistry([entry("ollama", { chat: mockChatProvider("{}") })]);
    const result = await registry.runMove(move(), { validators, clock, allowDowngrade: true });
    expect(result.outcome).toBe("done");
    expect(result.reason).toContain("served at tier referee");
    expect((result.provenance as { tier: string }).tier).toBe("referee");
  });

  test("a workspace move with no worktree is refused", async () => {
    const registry = createRegistry([entry("claude", { workspace: mockWorkspaceProvider("+ x\n") })]);
    const result = await registry.runMove(move({ transport: "workspace", tier: "builder", expects: "diff@1" }), {
      validators,
      clock,
    });
    expect(result.outcome).toBe("refused");
    expect(result.reason).toContain("no worktree");
  });

  test("a workspace move returns the diff read from the tree", async () => {
    const registry = createRegistry([entry("claude", { workspace: mockWorkspaceProvider("+ x\n", "said so") })]);
    const result = await registry.runMove(move({ transport: "workspace", tier: "builder", expects: "diff@1", versionIndex: 1 }), {
      validators,
      clock,
      worktreeFor: (index) => `/tmp/version-${String(index)}`,
    });
    expect(result.outcome).toBe("done");
    expect(result.value).toEqual({ diff: "+ x\n", stdout: "said so" });
  });

  test("a provider refusal is carried through with its provenance, because a model was reached for", async () => {
    const registry = createRegistry([entry("claude", { workspace: refusingWorkspaceProvider("preflight denied") })]);
    const result = await registry.runMove(move({ transport: "workspace", tier: "builder", expects: "diff@1" }), {
      validators,
      clock,
      worktreeFor: () => "/tmp/v0",
    });
    expect(result.outcome).toBe("refused");
    expect(result.reason).toBe("preflight denied");
    expect(result.provenance).toBeDefined();
  });

  test("a provider that throws becomes an error result, not an exception", async () => {
    const registry = createRegistry([
      entry("claude", {
        chat: {
          id: "claude",
          family: "agent-cli",
          async exchange() {
            throw new Error("exploded");
          },
          async ask() {
            throw new Error("exploded");
          },
        },
      }),
    ]);
    const result = await registry.runMove(move(), { validators, clock });
    expect(result.outcome).toBe("error");
    expect(result.reason).toBe("exploded");
  });

  test("a malformed move is an error naming the violation rather than a crash", async () => {
    const registry = createRegistry([entry("claude", { chat: mockChatProvider("{}") })]);
    const result = await registry.runMove({ ...move(), caps: { timeoutMs: 0 } }, { validators, clock });
    expect(result.outcome).toBe("error");
  });

  test("the effective deadline is the tighter of the move's cap and the provider's own", async () => {
    let seen = 0;
    const registry = createRegistry([
      entry("claude", {
        chat: {
          id: "claude",
          family: "agent-cli",
          async exchange() {
            return { kind: "ok", content: "{}", toolCalls: [], modelId: "m" };
          },
          async ask(ask) {
            seen = ask.timeoutMs;
            return { kind: "done", value: {}, raw: "{}", modelId: "m" };
          },
        },
      }),
    ]);
    await registry.runMove(move({ caps: { timeoutMs: 10 } }), { validators, clock });
    expect(seen).toBe(10);
  });

  test("many moves run under the configured cap", async () => {
    const registry = createRegistry([entry("claude", { chat: mockChatProvider("{}") })]);
    const moves = [move({ moveId: "a" }), move({ moveId: "b" }), move({ moveId: "c" })];
    const results = await runMoves(registry, moves, { validators, clock }, 2);
    expect(results.map((result) => result.moveId)).toEqual(["a", "b", "c"]);
    expect(results.every((result) => result.outcome === "done")).toBe(true);
  });
});

describe("configuration", () => {
  test("the default configuration runs offline and enables nothing anyone bills for", () => {
    expect(parseConfig(DEFAULT_CONFIG).ok).toBe(true);
    expect(descriptorsFrom(DEFAULT_CONFIG).map((d) => d.family)).toEqual(["mock"]);
  });

  test("a config names an environment variable and there is no field a key could go in", () => {
    const fields = new Set(CATALOG.flatMap((descriptor) => Object.keys(descriptor)));
    expect(fields.has("apiKey")).toBe(false);
    expect(fields.has("token")).toBe(false);
    expect(fields.has("apiKeyEnv")).toBe(true);
  });

  test("an unknown version, a duplicate provider and a bad shape are all refused with a reason", () => {
    expect(parseConfig({ ...DEFAULT_CONFIG, version: "harkness-providers@9" }).ok).toBe(false);
    const twice = parseConfig({ ...DEFAULT_CONFIG, providers: [{ id: "mock" }, { id: "mock" }] });
    expect(twice.ok).toBe(false);
    if (!twice.ok) expect(twice.reason).toContain("configured twice");
    expect(parseConfig({ version: CONFIG_VERSION, providers: [], concurrency: 0 }).ok).toBe(false);
  });

  test("per-tier model pins and per-provider timeouts override the catalog", () => {
    const parsed = parseConfig({
      version: CONFIG_VERSION,
      providers: [{ id: "lmstudio", models: { referee: "a-local-build" }, timeoutMs: 5_000, ceiling: "judge" }],
      concurrency: 1,
    });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const merged = descriptorsFrom(parsed.config)[0]!;
    expect(merged.models.referee).toBe("a-local-build");
    expect(merged.defaultTimeoutMs).toBe(5_000);
    expect(merged.ceiling).toBe("judge");
  });

  test("a disabled provider and an unknown id both produce no descriptor", () => {
    const parsed = parseConfig({
      version: CONFIG_VERSION,
      providers: [{ id: "mock", enabled: false }, { id: "a-vendor-nobody-wrote-an-adapter-for" }],
      concurrency: 1,
    });
    expect(parsed.ok && descriptorsFrom(parsed.config)).toEqual([]);
  });
});

describe("either family can serve every tier", () => {
  const oneKeyOnly = {
    version: CONFIG_VERSION,
    providers: [{ id: "openrouter" as const }],
    concurrency: 1,
  };
  const oneSubscriptionOnly = {
    version: CONFIG_VERSION,
    providers: [{ id: "claude" as const }],
    concurrency: 1,
  };

  test("a user with only a key reaches every tier on both transports, through the bridge", () => {
    const parsed = parseConfig(oneKeyOnly);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const entries = buildEntries(parsed.config, {
      validators,
      fetcher: mockFetcher({ status: 200, body: JSON.stringify({ choices: [{ message: { content: "{}" } }] }) }),
      diffReader: recordedDiffReader("+ x\n"),
      toolHandlers: new Map([["writeFile", () => "written"]]),
    });
    expect(coverage(entries)).toEqual({ workspace: ["referee", "builder", "judge"], chat: ["referee", "builder", "judge"] });
  });

  test("a user with only an authenticated binary reaches every tier on both transports", () => {
    const parsed = parseConfig(oneSubscriptionOnly);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const entries = buildEntries(parsed.config, {
      validators,
      launcher: mockLauncher({ kind: "ran", exitCode: 0, stdout: "{}", stderr: "", timedOut: false }),
      diffReader: recordedDiffReader("+ x\n"),
    });
    expect(coverage(entries)).toEqual({ workspace: ["referee", "builder", "judge"], chat: ["referee", "builder", "judge"] });
  });

  test("a key-only user actually completes a workspace move, with the diff as the evidence", async () => {
    const parsed = parseConfig(oneKeyOnly);
    if (!parsed.ok) throw new Error("config");
    const wrote: string[] = [];
    const entries = buildEntries(parsed.config, {
      validators,
      fetcher: mockFetcher({ status: 200, body: JSON.stringify({ choices: [{ message: { content: '{"done":true}' } }] }) }),
      diffReader: recordedDiffReader("+ one line\n"),
      toolHandlers: new Map([["writeFile", (args) => {
        wrote.push(args);
        return "written";
      }]]),
    });
    const registry = createRegistry(entries, parsed.config);
    const result = await registry.runMove(move({ transport: "workspace", tier: "builder", expects: "diff@1" }), {
      validators,
      clock,
      worktreeFor: () => "/tmp/v0",
    });
    expect(result.outcome).toBe("done");
    expect(result.value).toEqual({ diff: "+ one line\n", stdout: '{"done":true}' });
  });

  test("a build missing the seams a transport needs produces no entry for it, so the refusal is decided while resolving", () => {
    const parsed = parseConfig(oneKeyOnly);
    if (!parsed.ok) throw new Error("config");
    const entries = buildEntries(parsed.config, {
      validators,
      fetcher: mockFetcher({ status: 200, body: "{}" }),
    });
    expect(coverage(entries).workspace).toEqual([]);
    expect(coverage(entries).chat.length).toBe(3);
  });
});
