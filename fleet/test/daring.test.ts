/**
 * Tests for `fleet daring` (ADR-0047 Track F) and the ledger's `daring` table.
 *
 * {<Two suites in one file on purpose: the daring table only exists because
 * the daring verb needs somewhere to record acceptance, and Track F owns
 * both. `fleet/test/agent-ledger.test.ts` stays untouched (its own contract);
 * this file is the "NEW file" the ownership note allows for exercising the
 * extension. ^decision ^scope>}
 *
 * {<The renown-parse round-trip tests (`parseDocument` over daring's own
 * rendered stdout) exist so a structural mistake in `renderRn` — an
 * unescaped user sentence forging a sequence boundary, a malformed header —
 * fails HERE, on every run, rather than only being caught by the one-off
 * `renown check` invocation the closing note reports. ^decision ^why>}
 */
import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseDocument, markdownProfile } from "../../packages/renown-core/src/index.ts";
import { AgentLedger } from "../src/agent-ledger.ts";
import {
  computeDaring,
  extractSentences,
  jaccardSimilarity,
  run,
  stripLeadingHeader,
  tokenize,
  tokenizePath,
} from "../src/daring.ts";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function scratchDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), `soverain-fleet-${prefix}-`));
  roots.push(dir);
  return dir;
}

async function captureStdout(fn: () => Promise<number>): Promise<{ code: number; out: string }> {
  const original = process.stdout.write.bind(process.stdout);
  let out = "";
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (process.stdout as any).write = (chunk: unknown): boolean => {
    out += typeof chunk === "string" ? chunk : String(chunk);
    return true;
  };
  try {
    const code = await fn();
    return { code, out };
  } finally {
    process.stdout.write = original;
  }
}

async function captureStderr(fn: () => Promise<number>): Promise<{ code: number; err: string }> {
  const original = process.stderr.write.bind(process.stderr);
  let err = "";
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (process.stderr as any).write = (chunk: unknown): boolean => {
    err += typeof chunk === "string" ? chunk : String(chunk);
    return true;
  };
  try {
    const code = await fn();
    return { code, err };
  } finally {
    process.stderr.write = original;
  }
}

// ─── text pipeline ───────────────────────────────────────────────────────────

describe("jaccardSimilarity", () => {
  test("identical sets score 1", () => {
    expect(jaccardSimilarity(new Set(["a", "b"]), new Set(["a", "b"]))).toBe(1);
  });
  test("disjoint sets score 0", () => {
    expect(jaccardSimilarity(new Set(["a"]), new Set(["b"]))).toBe(0);
  });
  test("either side empty scores 0, never NaN", () => {
    expect(jaccardSimilarity(new Set(), new Set(["a"]))).toBe(0);
    expect(jaccardSimilarity(new Set(["a"]), new Set())).toBe(0);
    expect(jaccardSimilarity(new Set(), new Set())).toBe(0);
  });
  test("partial overlap is intersection over union", () => {
    expect(jaccardSimilarity(new Set(["a", "b"]), new Set(["b", "c"]))).toBeCloseTo(1 / 3, 10);
  });
});

describe("tokenize", () => {
  test("lowercases, strips punctuation, drops stopwords", () => {
    expect(tokenize("The Login Button, and the Homepage!")).toEqual(new Set(["login", "button", "homepage"]));
  });
  test("keeps digits as part of terms", () => {
    expect(tokenize("RN003 error on line 42")).toEqual(new Set(["rn003", "error", "line", "42"]));
  });
});

describe("tokenizePath", () => {
  test("splits a repository path into the same kind of terms", () => {
    expect(tokenizePath("fleet/src/daring.ts")).toEqual(new Set(["fleet", "src", "daring", "ts"]));
  });
});

describe("stripLeadingHeader", () => {
  test("drops everything through a --- found within the search bound", () => {
    const text = "received: x\nsession: y\n\n---\n\nThe actual prompt body.";
    expect(stripLeadingHeader(text)).toBe("\nThe actual prompt body.");
  });
  test("leaves text untouched when no --- appears within the bound", () => {
    const text = "Just a plain prompt with no header at all.";
    expect(stripLeadingHeader(text)).toBe(text);
  });
  test("never treats a distant horizontal rule as the header separator", () => {
    const lines = Array.from({ length: 20 }, (_, i) => `filler line ${String(i)}`);
    lines.push("---");
    lines.push("this would be wrongly dropped if the bound were unbounded");
    const text = lines.join("\n");
    expect(stripLeadingHeader(text, 15)).toBe(text);
  });
});

describe("extractSentences", () => {
  test("strips renown sequence delimiters and rag tokens before drawing terms", () => {
    const [sentence] = extractSentences("{<This is a fact about the plan. ^fact ^decision>}");
    expect(sentence?.text).toBe("This is a fact about the plan.");
  });
  test("strips a scalar-modifier rag like a bare name", () => {
    const [sentence] = extractSentences("Confidence is high here. ^confidence0.85");
    expect(sentence?.text).toBe("Confidence is high here.");
  });
  test("attributes each sentence to its own physical line", () => {
    const sentences = extractSentences("First line sentence.\nSecond line sentence.");
    expect(sentences.map((s) => s.line)).toEqual([1, 2]);
  });
  test("splits multiple sentences that share one physical line", () => {
    const sentences = extractSentences("One thing happens. Another thing happens too.");
    expect(sentences.length).toBe(2);
    expect(sentences[0]?.line).toBe(1);
    expect(sentences[1]?.line).toBe(1);
  });
  test("drops a sentence with no content terms at all (a bare label or lone stopword)", () => {
    // "S" and "the" tokenize to nothing but a stopword; "0.85" still has
    // content ("0" and "85" survive tokenization) so it is kept.
    const sentences = extractSentences("Real content here.\nS\nthe\n0.85\nMore real content.");
    expect(sentences.map((s) => s.text)).toEqual(["Real content here.", "0.85", "More real content."]);
  });

  test("skips fenced code blocks entirely", () => {
    const text = "Real prose sentence.\n```ts\nconst x = 1; // not a sentence\n```\nAnother real sentence.";
    const sentences = extractSentences(text);
    expect(sentences.map((s) => s.text)).toEqual(["Real prose sentence.", "Another real sentence."]);
  });
});

// ─── computeDaring ───────────────────────────────────────────────────────────

describe("computeDaring", () => {
  test("an identical proposal hugs fully and departs not at all", () => {
    const text = "Ship the release notes before Friday.";
    const result = computeDaring(text, text, "asked.md", "proposed.rn");
    expect(result.hugging).toBe(1);
    expect(result.departure).toBe(0);
    expect(result.topDeparting.length).toBe(0);
  });

  test("a proposal that restates the ask and adds unrelated scope hugs fully but departs on the addition", () => {
    const ask = "Add a login button to the homepage. Redirect to the authentication page after login.";
    const proposed = `${ask} Also refactor the entire billing subsystem for microservices scaling.`;
    const result = computeDaring(ask, proposed, "asked.md", "proposed.rn");
    expect(result.hugging).toBe(1);
    expect(result.departure).toBeCloseTo(1 / 3, 10);
    expect(result.topDeparting.length).toBe(1);
    expect(result.topDeparting[0]?.sentence.text).toContain("billing");
  });

  test("wholly disjoint vocabulary hugs nothing and departs entirely", () => {
    const ask = "Add a login button to the homepage.";
    const proposed = "Refactor the billing subsystem for microservices scaling.";
    const result = computeDaring(ask, proposed, "asked.md", "proposed.rn");
    expect(result.hugging).toBe(0);
    expect(result.departure).toBe(1);
  });

  test("an empty ask hugs nothing (vacuously) rather than dividing by zero", () => {
    const result = computeDaring("", "Some proposed sentence here.", "asked.md", "proposed.rn");
    expect(result.hugging).toBe(0);
    expect(Number.isNaN(result.hugging)).toBe(false);
  });

  test("digests are stable and change when the underlying text changes", () => {
    const a = computeDaring("x. y.", "x. y.", "a", "b");
    const b = computeDaring("x. y.", "x. y. z.", "a", "b");
    expect(a.askDigest).toBe(b.askDigest);
    expect(a.proposalDigest).not.toBe(b.proposalDigest);
  });
});

// ─── CLI ─────────────────────────────────────────────────────────────────────

describe("fleet daring CLI", () => {
  test("--help prints usage and exits 0", async () => {
    const { code, out } = await captureStdout(() => run(["--help"]));
    expect(code).toBe(0);
    expect(out).toContain("usage: fleet daring");
  });

  test("missing --asked/--proposed is a usage error (exit 2)", async () => {
    const { code } = await captureStderr(() => run([]));
    expect(code).toBe(2);
  });

  test("an unknown flag is a usage error (exit 2)", async () => {
    const { code } = await captureStderr(() => run(["--asked", "a", "--proposed", "b", "--nonsense"]));
    expect(code).toBe(2);
  });

  test("--record without --run-id is a usage error (exit 2)", async () => {
    const { code } = await captureStderr(() => run(["--asked", "a", "--proposed", "b", "--record"]));
    expect(code).toBe(2);
  });

  test("a nonexistent file is a failure, not a usage error (exit 1)", async () => {
    const dir = scratchDir("daring-missing");
    const askPath = join(dir, "asked.md");
    writeFileSync(askPath, "Something.", "utf8");
    const { code } = await captureStderr(() => run(["--asked", askPath, "--proposed", join(dir, "does-not-exist.rn")]));
    expect(code).toBe(1);
  });

  test("--json emits a headline matching the printed grammar and the computed fractions", async () => {
    const dir = scratchDir("daring-json");
    const askPath = join(dir, "asked.md");
    const proposedPath = join(dir, "proposed.rn");
    writeFileSync(askPath, "Add a login button to the homepage.", "utf8");
    writeFileSync(proposedPath, "Add a login button to the homepage. Also refactor billing for microservices.", "utf8");
    const { code, out } = await captureStdout(() => run(["--asked", askPath, "--proposed", proposedPath, "--json"]));
    expect(code).toBe(0);
    const parsed = JSON.parse(out) as { hugging: number; departure: number; headline: string };
    expect(parsed.headline).toMatch(/^departs \d+% from what you asked; hugs \d+% of it; where: /);
    expect(parsed.hugging).toBe(1);
    expect(parsed.departure).toBeGreaterThan(0);
  });

  test("the plain (non-json) report is byte-valid renown markdown", async () => {
    const dir = scratchDir("daring-rn");
    const askPath = join(dir, "asked.md");
    const proposedPath = join(dir, "proposed.rn");
    writeFileSync(askPath, "Add a login button to the homepage. Redirect after login.", "utf8");
    writeFileSync(proposedPath, "Add a login button to the homepage. Redirect after login. Refactor billing too.", "utf8");
    const { code, out } = await captureStdout(() => run(["--asked", askPath, "--proposed", proposedPath]));
    expect(code).toBe(0);
    expect(out.startsWith("#!renown/1.1")).toBe(true);
    expect(out).toContain("provenance: derived");
    const outcome = parseDocument(out, { documentId: "daring-report.rn" as never, profile: markdownProfile });
    expect(outcome.ok).toBe(true);
  });

  test("--record writes a row the ledger can read back, and --record without a prior row is still a fresh insert", async () => {
    const dir = scratchDir("daring-record");
    const askPath = join(dir, "asked.md");
    const proposedPath = join(dir, "proposed.rn");
    const dbPath = join(dir, "ledger.sqlite3");
    writeFileSync(askPath, "Ship the thing.", "utf8");
    writeFileSync(proposedPath, "Ship the thing. Also add telemetry.", "utf8");
    const { code } = await captureStdout(() =>
      run(["--asked", askPath, "--proposed", proposedPath, "--record", "--run-id", "run-daring-1", "--db", dbPath]),
    );
    expect(code).toBe(0);
    const ledger = new AgentLedger(dbPath);
    const row = ledger.getDaring("run-daring-1");
    expect(row?.taken).toBeNull();
    expect(row?.hugging).toBe(1);
    expect(row?.departure).toBeGreaterThan(0);
  });
});

// ─── AgentLedger daring extension ───────────────────────────────────────────

describe("AgentLedger daring extension", () => {
  test("recordDaring then getDaring round-trips with taken starting null", () => {
    const ledger = new AgentLedger(":memory:");
    ledger.recordDaring({ runId: "r1", askDigest: "a".repeat(64), proposalDigest: "b".repeat(64), hugging: 0.6, departure: 0.4 });
    const row = ledger.getDaring("r1");
    expect(row?.hugging).toBe(0.6);
    expect(row?.departure).toBe(0.4);
    expect(row?.taken).toBeNull();
  });

  test("recordDaring upserts on a repeated run id without touching taken once it is set", () => {
    const ledger = new AgentLedger(":memory:");
    ledger.recordDaring({ runId: "r1", askDigest: "a".repeat(64), proposalDigest: "b".repeat(64), hugging: 0.5, departure: 0.5 });
    ledger.markDaringTaken("r1", true);
    ledger.recordDaring({ runId: "r1", askDigest: "a".repeat(64), proposalDigest: "c".repeat(64), hugging: 0.7, departure: 0.3 });
    const row = ledger.getDaring("r1");
    expect(row?.proposalDigest).toBe("c".repeat(64));
    expect(row?.hugging).toBe(0.7);
    expect(row?.taken).toBe(true);
  });

  test("markDaringTaken throws on an unknown run id rather than silently no-opping", () => {
    const ledger = new AgentLedger(":memory:");
    expect(() => ledger.markDaringTaken("nope", true)).toThrow();
  });

  test("getDaring returns null for an unknown run id", () => {
    const ledger = new AgentLedger(":memory:");
    expect(ledger.getDaring("nope")).toBeNull();
  });

  test("daringByAgent groups by the agent behind the run, via a join on run_id", () => {
    const ledger = new AgentLedger(":memory:");
    ledger.recordAgent({ agentId: "agent-a", model: "m", effort: "max", promptDigest: "d".repeat(64), promptPath: "p" });
    ledger.recordScope({ scopeId: "scope-1", manifestDigest: "e".repeat(64), policyDigest: "f".repeat(64) });
    ledger.startRun({
      runId: "run-a1", agentId: "agent-a", scopeId: "scope-1", venue: "v", product: "prod", ownerTier: "tier",
      branch: "b", startedAt: "2026-09-02T00:00:00Z", preflightVerdict: "ok",
    });
    ledger.recordDaring({ runId: "run-a1", askDigest: "1".repeat(64), proposalDigest: "2".repeat(64), hugging: 0.8, departure: 0.2 });
    ledger.markDaringTaken("run-a1", true);

    const summary = ledger.daringByAgent();
    const agentRow = summary.find((r) => r.agentId === "agent-a");
    expect(agentRow?.measured).toBe(1);
    expect(agentRow?.averageHugging).toBe(0.8);
    expect(agentRow?.taken).toBe(1);
    expect(agentRow?.unjudged).toBe(0);
  });

  test("a daring row with no matching run is bucketed as unassigned, never dropped", () => {
    const ledger = new AgentLedger(":memory:");
    ledger.recordDaring({ runId: "orphan-1", askDigest: "1".repeat(64), proposalDigest: "2".repeat(64), hugging: 0.3, departure: 0.7 });
    const summary = ledger.daringByAgent();
    expect(summary.length).toBe(1);
    expect(summary[0]?.agentId).toBe("(unassigned:orphan-1)");
    expect(summary[0]?.unjudged).toBe(1);
  });

  test("a fresh :memory: ledger already carries the daring table (schema-0 path includes it)", () => {
    const ledger = new AgentLedger(":memory:");
    expect(() => ledger.getDaring("anything")).not.toThrow();
  });
});
