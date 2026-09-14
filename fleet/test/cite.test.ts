import { describe, expect, test, afterEach } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { run } from "../src/cite.ts";
import { REPO_ROOT } from "../src/util.ts";

/**
 * `fleet cite` is tested two ways: against the REAL corpus (read-only,
 * `--repo REPO_ROOT`, exactly `fleet/test/prompts-immutable.test.ts`'s own
 * precedent for content that is inherently about the actual repository — the
 * whole point of this verb is to scan the corpus that exists, not a
 * hermetic stand-in for it), and against disposable scratch git repos for
 * the synthetic edge cases the real corpus does not happen to exercise
 * (`fleet/test/attest.test.ts`'s pattern). Neither mode writes to the real
 * repository.
 */

// ─── helpers ────────────────────────────────────────────────────────────────

async function captureStdout(fn: () => Promise<number>): Promise<{ code: number; out: string }> {
  const original = process.stdout.write.bind(process.stdout);
  let out = "";
  process.stdout.write = ((chunk: string | Uint8Array) => {
    out += typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8");
    return true;
  }) as typeof process.stdout.write;
  try {
    const code = await fn();
    return { code, out };
  } finally {
    process.stdout.write = original;
  }
}

async function citeJson(repo: string, args: readonly string[]): Promise<{ code: number; body: any }> {
  const { code, out } = await captureStdout(() => run(["--repo", repo, "--json", ...args]));
  return { code, body: JSON.parse(out) };
}

function realBlobAt(path: string): string {
  return execFileSync("git", ["-C", REPO_ROOT, "rev-parse", `HEAD:${path}`], { encoding: "utf8" }).trim();
}

function citationsOfKind(body: any, kind: string): any[] {
  return body.citations.filter((c: any) => c.kind === kind);
}

// ─── against the real corpus (read-only) ───────────────────────────────────

describe("fleet cite: real corpus documents", () => {
  const PORTRAIT_1208 = "portraits/sarthak-2026-09-04-1208.rn";

  test("the 1208 portrait's ^source(prompt-1208) resolves via 'stem' to the dated prompt file, pinned to its real HEAD blob", async () => {
    const { body } = await citeJson(REPO_ROOT, [PORTRAIT_1208]);
    const sources = citationsOfKind(body, "source");
    expect(sources).toHaveLength(6); // lines 22,26,30,34,38,42 in the file, hand-counted
    for (const c of sources) {
      expect(c.token).toBe("prompt-1208");
      expect(c.resolution).toBe("stem");
      expect(c.resolvedPath).toBe("prompts/2026-09-04-1208-recursive-types-and-visa-like-grounded-types.md");
      expect(c.pinnable).toBe(true);
      expect(c.blob).toBe(realBlobAt("prompts/2026-09-04-1208-recursive-types-and-visa-like-grounded-types.md"));
    }
  });

  test("the 1208 portrait's 11-entry 'sources:' header line is split, notes and trailing prose captured, all 11 resolve to real HEAD blobs", async () => {
    const { body } = await citeJson(REPO_ROOT, [PORTRAIT_1208]);
    const entries = citationsOfKind(body, "sources-entry");
    expect(entries).toHaveLength(11);
    for (const e of entries) {
      expect(e.resolution).toBe("exact");
      expect(e.blob).not.toBeNull();
      expect(e.blob).toBe(realBlobAt(e.resolvedPath));
    }
    // The last entry carries trailing prose with no parentheses at all
    // ("portraits/sarthak-2026-09-04-0427.rn and the five sittings before
    // it") — this file's own extension of attest.ts's "first token, kept
    // only if path-like" rule must split it into path + note, not treat the
    // whole clause as one unresolvable token.
    const last = entries[entries.length - 1];
    expect(last.token).toBe("portraits/sarthak-2026-09-04-0427.rn");
    expect(last.note).toBe("and the five sittings before it");
  });

  test("^cites(...) atoms in the 1208 portrait are all unresolved: none of its five nicknames appear in its own 'sources:' line", async () => {
    const { body } = await citeJson(REPO_ROOT, [PORTRAIT_1208]);
    const cites = citationsOfKind(body, "cites");
    expect(cites).toHaveLength(5);
    expect(cites.map((c: any) => c.token).sort()).toEqual(
      ["opus-corpus-sorts", "opus-corpus-sorts", "opus-lifts", "sonnet-census-auteur", "sonnet-census-derived"].sort(),
    );
    for (const c of cites) {
      expect(c.resolution).toBe("unresolved");
      expect(c.resolvedPath).toBeNull();
    }
  });

  test("^quote(sarthak) in the 1208 portrait is reported as a SUBJECT with no path — a person is not a file, and the 0427 portrait is a document ABOUT him, not the source the quotation came from", async () => {
    const { body } = await citeJson(REPO_ROOT, [PORTRAIT_1208]);
    const quotes = citationsOfKind(body, "quote");
    expect(quotes).toHaveLength(5); // one line (38) carries ^source only, no ^quote
    for (const c of quotes) {
      expect(c.token).toBe("sarthak");
      expect(c.resolution).toBe("subject");
      expect(c.resolvedPath).toBeNull();
      expect(c.pinnable).toBe(false);
    }
  });

  test("the 1208 portrait's overall counts: 27 citation tokens, of which 5 are ^quote subjects that cannot resolve; of the 22 resolvable, 17 resolve and pin and 5 ^cites nicknames are honest gaps", async () => {
    const { body } = await citeJson(REPO_ROOT, [PORTRAIT_1208]);
    expect(body.counts.citationTokens).toBe(27);
    expect(body.counts.unresolved).toBe(5);
    expect(body.counts.ambiguous).toBe(0);
    expect(body.counts.subjects).toBe(5);
    expect(body.counts.proseOrPlaceholder).toBe(0);
    expect(body.counts.resolvable).toBe(22);
    expect(body.counts.resolvedOfResolvable).toBe(17);
    expect(body.counts.resolvedToRealFile).toBe(17);
    expect(body.counts.pinnable).toBe(17);
    // Every resolvable token is accounted for: resolved + unresolved + ambiguous.
    expect(body.counts.resolvedOfResolvable + body.counts.unresolved + body.counts.ambiguous).toBe(body.counts.resolvable);
    expect(body.counts.documentsWithSourcesHeader).toBe(1);
    expect(body.counts.topSchemas).toEqual([{ schema: "soverain/portrait@1", count: 1 }]);
    expect(body.documents[0].recordKind).toBe("portrait");
  });

  const OBSERVATION_2255 = "portraits/observations/2026-09-02-2255-opus-5-category-theory.rn";

  test("the category-theory observation: ^source(noir-proposal) is unresolved because 'noir-proposal' never appears in its own 'sources:' line — the design note's own stated failure case, confirmed against the real file", async () => {
    const { body } = await citeJson(REPO_ROOT, [OBSERVATION_2255]);
    const sources = citationsOfKind(body, "source");
    const noirProposal = sources.filter((c: any) => c.token === "noir-proposal");
    expect(noirProposal).toHaveLength(3);
    for (const c of noirProposal) {
      expect(c.resolution).toBe("unresolved");
      expect(c.resolvedPath).toBeNull();
    }
  });

  test("the category-theory observation: ^source(adr-0048) is ALSO unresolved — the candidate's basename is '0048-one-substrate-two-evaluators' (the 'adr' folder name is not part of the basename), so neither the stem nor the slug rung admits 'adr-0048' as a substring", async () => {
    const { body } = await citeJson(REPO_ROOT, [OBSERVATION_2255]);
    const sources = citationsOfKind(body, "source");
    const adr = sources.find((c: any) => c.token === "adr-0048");
    expect(adr.resolution).toBe("unresolved");
  });

  test("the category-theory observation: ^via(evaluation) resolves via the SLUG rung — 'evaluation' is a substring of 'noir-and-home-evaluation', uniquely among the six sources: entries", async () => {
    const { body } = await citeJson(REPO_ROOT, [OBSERVATION_2255]);
    const via = citationsOfKind(body, "via");
    expect(via).toHaveLength(3);
    for (const c of via) {
      expect(c.token).toBe("evaluation");
      expect(c.resolution).toBe("slug");
      expect(c.resolvedPath).toBe("reviews/noir-and-home-evaluation.rn");
    }
  });

  test("the category-theory observation: the directory entry 'conformance/memoir/records/' has no single blob and is classified external, not exact", async () => {
    const { body } = await citeJson(REPO_ROOT, [OBSERVATION_2255]);
    const entries = citationsOfKind(body, "sources-entry");
    const dir = entries.find((c: any) => c.token === "conformance/memoir/records/");
    expect(dir.resolution).toBe("external");
    expect(dir.blob).toBeNull();
    expect(dir.pinnable).toBe(false);
  });

  test("the category-theory observation's overall counts match a hand count: 17 tokens, of which 4 are ^quote(sarthak) subjects; 9 of the 13 resolvable ones resolve, 4 are unresolved (3 noir-proposal + 1 adr-0048)", async () => {
    const { body } = await citeJson(REPO_ROOT, [OBSERVATION_2255]);
    expect(body.counts.citationTokens).toBe(17);
    expect(body.counts.subjects).toBe(4);
    expect(body.counts.resolvable).toBe(13);
    expect(body.counts.resolvedOfResolvable).toBe(9);
    expect(body.counts.resolvedToRealFile).toBe(9);
    expect(body.counts.pinnable).toBe(8); // the directory entry resolves but is not pinnable
    expect(body.counts.unresolved).toBe(4);
  });

  test("t1-does-the-corpus-become-definitions.rn has no 'sources:' header at all — the word appears only inside backticked prose mid-line, never at the start of a line — and zero rag citations", async () => {
    const { body } = await citeJson(REPO_ROOT, ["design-questions/t1-does-the-corpus-become-definitions.rn"]);
    expect(body.documents[0].hasSourcesHeader).toBe(false);
    expect(body.documents[0].schema).toBe("soverain/design-question@1");
    expect(body.documents[0].recordKind).toBe("design-question");
    expect(body.citations).toHaveLength(0);
    expect(body.counts.citationTokens).toBe(0);
  });

  const PORTRAIT_2330 = "portraits/sarthak-2026-09-02-2330.rn";

  test("the 2330 composite portrait's single 'sources:' entry is a shell brace-expansion shorthand naming 15 files at once, not a literal path — it resolves to no real blob and is classified external", async () => {
    const { body } = await citeJson(REPO_ROOT, [PORTRAIT_2330]);
    const entries = citationsOfKind(body, "sources-entry");
    expect(entries).toHaveLength(1);
    expect(entries[0].token).toBe("portraits/composite-review/agent-{1,2,3,4,5}/{self-model,updated-model,report-for-sarthak}.rn");
    expect(entries[0].resolution).toBe("external");
    expect(entries[0].blob).toBeNull();
    expect(entries[0].pinned).toBeNull();
  });

  test("the 2330 portrait: all six ^quote occurrences are subjects with no path — the brace-expansion entry ends in 'sarthak', so the old slug ladder resolved five of them to a path that does not exist; this is the regression that fix guards", async () => {
    const { body } = await citeJson(REPO_ROOT, [PORTRAIT_2330]);
    const quotes = citationsOfKind(body, "quote");
    expect(quotes).toHaveLength(6);
    for (const c of quotes) {
      expect(c.resolution).toBe("subject");
      expect(c.resolvedPath).toBeNull();
      expect(c.blob).toBeNull();
      expect(c.pinnable).toBe(false);
    }
    expect(quotes.filter((c: any) => c.token === "sarthak")).toHaveLength(5);
    expect(quotes.find((c: any) => c.token !== "sarthak").token).toBe("the-first-portrait");

    // The 'resolves' vs 'pinnable' gap those two counts exist to surface is now
    // carried by the one sources-entry alone: a path claim that names no blob.
    expect(body.counts.subjects).toBe(6);
    expect(body.counts.resolvable).toBe(1);
    expect(body.counts.resolvedToRealFile).toBe(1);
    expect(body.counts.pinnable).toBe(0);
    expect(body.counts.resolvedToRealFile).toBeGreaterThan(body.counts.pinnable);
  });

  test("the 1752 renown-agent-log mentions '^quote(sarthak)' and '^source(<name>)' four times, but only inside backtick code spans describing the convention — astDocument correctly emits ZERO rag occurrences for it, proving citation extraction is AST-based, not a text grep that would have manufactured four false citations", async () => {
    const { body } = await citeJson(REPO_ROOT, ["renown-agent-logs/2026-09-02-1752-fable-noir-evaluation.rn"]);
    expect(body.documents[0].schema).toBe("soverain/renown-agent-log@1");
    expect(body.documents[0].recordKind).toBe("agent-log");
    expect(body.documents[0].hasSourcesHeader).toBe(false);
    expect(body.citations).toHaveLength(0);
  });

  test("a whole-corpus scan (no file operand) covers over 1,000 real .rn documents and exits 0", async () => {
    const { code, body } = await citeJson(REPO_ROOT, []);
    expect(code).toBe(0);
    expect(body.documents.length).toBeGreaterThan(1000);
    expect(body.head).toMatch(/^[0-9a-f]{40}$/);
  }, 20_000);

  const TYPE_THEORY_OBSERVATION = "portraits/observations/2026-09-02-2255-opus-5-type-theory.rn";

  test("the type-theory observation's 'sources:' line separates its first two entries with ', ' rather than '|' — the path is still recovered clean, with no comma glued to its basename, and pins a real blob", async () => {
    const { body } = await citeJson(REPO_ROOT, [TYPE_THEORY_OBSERVATION]);
    const entries = citationsOfKind(body, "sources-entry");
    const evaluation = entries.find((e: any) => e.resolvedPath === "reviews/noir-and-home-evaluation.rn");
    expect(evaluation).toBeDefined();
    expect(evaluation.token).toBe("reviews/noir-and-home-evaluation.rn");
    expect(evaluation.resolution).toBe("exact");
    expect(evaluation.blob).toBe(realBlobAt("reviews/noir-and-home-evaluation.rn"));
    // The prose that used to be glued to the path via the comma ("which
    // quotes ... at c-018, c-023, c-032 and c-069") must not corrupt it —
    // no sources-entry in this document names a path with a trailing comma.
    for (const e of entries) if (e.resolvedPath !== null) expect(e.resolvedPath.endsWith(",")).toBe(false);
  });

  test("the type-theory observation: all five ^via(evaluation) rag citations join to the CLEAN evaluation path and pin its real blob — before the fix, the comma-corrupted candidate's basename still matched the 'slug' rung (the comma survives extension-stripping), so the join silently succeeded onto a path that could never pin", async () => {
    const { body } = await citeJson(REPO_ROOT, [TYPE_THEORY_OBSERVATION]);
    const via = citationsOfKind(body, "via");
    expect(via).toHaveLength(5);
    const realBlob = realBlobAt("reviews/noir-and-home-evaluation.rn");
    for (const c of via) {
      expect(c.resolvedPath).toBe("reviews/noir-and-home-evaluation.rn");
      expect(c.blob).toBe(realBlob);
      expect(c.pinnable).toBe(true);
    }
  });

  const RECURSIVE_TYPES_REVIEW = "design/recursive-types/REVIEW-OF-TYPE-ANALYSIS.rn";

  test("the recursive-types review's 'sources:' line has two genuine comma-separated lists inside one '|'-delimited segment each ('DISPATCH.rn, CONTEXT.rn, STEELMAN.rn, triage.rn' and 'types.ts, ground.ts, scope.ts') — the first item of each recovers its real path and blob; the bare trailing filenames (no directory) honestly stay external rather than falsely resolving", async () => {
    const { body } = await citeJson(REPO_ROOT, [RECURSIVE_TYPES_REVIEW]);
    const entries = citationsOfKind(body, "sources-entry");

    const dispatch = entries.find((e: any) => e.token === "reviews/svrn3-math/DISPATCH.rn");
    expect(dispatch.resolution).toBe("exact");
    expect(dispatch.blob).toBe(realBlobAt("reviews/svrn3-math/DISPATCH.rn"));

    const types = entries.find((e: any) => e.token === "packages/harkness-core/src/types.ts");
    expect(types.resolution).toBe("exact");
    expect(types.blob).toBe(realBlobAt("packages/harkness-core/src/types.ts"));

    for (const bareName of ["CONTEXT.rn", "STEELMAN.rn", "triage.rn", "ground.ts", "scope.ts"]) {
      const entry = entries.find((e: any) => e.token === bareName);
      expect(entry).toBeDefined();
      expect(entry.resolution).toBe("external");
      expect(entry.blob).toBeNull();
    }

    for (const e of entries) if (e.resolvedPath !== null) expect(e.resolvedPath.endsWith(",")).toBe(false);
  });

  test("no citation anywhere in the whole corpus resolves to a path with a trailing comma — the corpus-wide regression guard for the comma-separated 'sources:' convention found in ~47 documents (mostly 2026-09-02/09-04 portrait observations)", async () => {
    const { body } = await citeJson(REPO_ROOT, []);
    const commaSuffixed = body.citations.filter((c: any) => c.resolvedPath !== null && c.resolvedPath.endsWith(","));
    expect(commaSuffixed).toEqual([]);
  }, 20_000);
});

// ─── synthetic fixtures (scratch git repos) ────────────────────────────────

describe("fleet cite: synthetic fixtures", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  function scratchRepo(): string {
    const dir = mkdtempSync(join(tmpdir(), "soverain-fleet-cite-"));
    dirs.push(dir);
    execFileSync("git", ["-C", dir, "init", "-q"]);
    execFileSync("git", ["-C", dir, "config", "user.email", "test@example.org"]);
    execFileSync("git", ["-C", dir, "config", "user.name", "Test"]);
    return dir;
  }

  function commitAll(repo: string, message: string): void {
    execFileSync("git", ["-C", repo, "add", "-A"]);
    execFileSync("git", ["-C", repo, "commit", "-q", "-m", message], {
      env: { ...process.env, GIT_AUTHOR_NAME: "Test", GIT_AUTHOR_EMAIL: "test@example.org", GIT_COMMITTER_NAME: "Test", GIT_COMMITTER_EMAIL: "test@example.org" },
    });
  }

  function writeDoc(repo: string, relPath: string, text: string): void {
    const abs = join(repo, relPath);
    mkdirSync(join(abs, ".."), { recursive: true });
    writeFileSync(abs, text, "utf8");
  }

  test("ambiguous: two candidates share the winning rung, so the atom is 'ambiguous' rather than guessed", async () => {
    const repo = scratchRepo();
    writeDoc(repo, "notes/alpha-one.rn", "#!renown/1.1\n{<a note. ^fact>}\n");
    writeDoc(repo, "notes/alpha-two.rn", "#!renown/1.1\n{<a note. ^fact>}\n");
    writeDoc(
      repo,
      "target.rn",
      "#!renown/1.1\n{<record: note\nschema: soverain/note@1\nsources: notes/alpha-one.rn | notes/alpha-two.rn\n^note>}\n\n" +
        "{<a claim about something. ^fact ^source(alpha)>}\n",
    );
    commitAll(repo, "seed ambiguous fixture");

    const { body } = await citeJson(repo, [join(repo, "target.rn")]);
    const source = citationsOfKind(body, "source")[0];
    expect(source.token).toBe("alpha");
    expect(source.resolution).toBe("ambiguous");
    expect(source.resolvedPath).toBeNull();
    expect(body.counts.ambiguous).toBe(1);
  });

  test("placeholder atoms ('<path>', '<name>') in a 'sources:' header are excluded from the resolvable denominator, not counted as unresolved — real precedent: FORMAT.rn-style records publish their schema with '<angle-bracket>' fill-in slots, and `^source(<file>)` itself is NOT legal renown grammar (confirmed during development: the renown parser rejects a literal '<' / '...' inside a rag argument as RN007 'malformed tag token'), so a placeholder can only ever appear in the free-text 'sources:' line, never as an actual rag atom", async () => {
    const repo = scratchRepo();
    writeDoc(
      repo,
      "target.rn",
      "#!renown/1.1\n{<record: note\nschema: soverain/note@1\nsources: <path> | ... | notes/real.rn\n^note>}\n",
    );
    writeDoc(repo, "notes/real.rn", "#!renown/1.1\n{<a note. ^fact>}\n");
    commitAll(repo, "seed placeholder fixture");

    const { body } = await citeJson(repo, [join(repo, "target.rn")]);
    const entries = citationsOfKind(body, "sources-entry");
    expect(entries).toHaveLength(3);
    expect(entries[0].resolution).toBe("placeholder");
    expect(entries[1].resolution).toBe("placeholder");
    expect(entries[2].resolution).toBe("exact");
    for (const e of [entries[0], entries[1]]) {
      expect(e.resolvedPath).toBeNull();
      expect(e.blob).toBeNull();
    }
    expect(body.counts.unresolved).toBe(0);
    expect(body.counts.ambiguous).toBe(0);
    // The claim this test's title makes — placeholders leave the RESOLVABLE
    // denominator — is only held by reading that denominator.
    expect(body.counts.proseOrPlaceholder).toBe(2);
    expect(body.counts.resolvable).toBe(1);
    expect(body.counts.resolvedOfResolvable).toBe(1);
    expect(body.counts.resolvable).toBe(body.counts.citationTokens - body.counts.subjects - body.counts.proseOrPlaceholder);
  });

  test("a prose 'sources:' entry with no '/' and no extension is classified prose, not treated as a broken path", async () => {
    const repo = scratchRepo();
    writeDoc(repo, "target.rn", "#!renown/1.1\n{<record: note\nschema: soverain/note@1\nsources: git log | the session summary handed to this agent at dispatch\n^note>}\n");
    commitAll(repo, "seed prose fixture");

    const { body } = await citeJson(repo, [join(repo, "target.rn")]);
    const entries = citationsOfKind(body, "sources-entry");
    expect(entries).toHaveLength(2);
    for (const e of entries) {
      expect(e.resolution).toBe("prose");
      expect(e.resolvedPath).toBeNull();
      expect(e.blob).toBeNull();
    }
    expect(entries[0].token).toBe("git log");
    expect(entries[1].token).toBe("the session summary handed to this agent at dispatch");
    // Prose leaves the resolvable denominator too, and a document whose every
    // citation is prose has NOTHING that could resolve — the summary must say
    // so rather than dividing by zero.
    expect(body.counts.proseOrPlaceholder).toBe(2);
    expect(body.counts.resolvable).toBe(0);
    expect(body.counts.resolvedOfResolvable).toBe(0);

    const { out } = await captureStdout(() => run(["--repo", repo, join(repo, "target.rn")]));
    expect(out).toContain("resolution among the 0 token(s) that could resolve: 0 (n/a).");
  });

  test("backtick-quoting around a 'sources:' path is stripped before resolution", async () => {
    const repo = scratchRepo();
    writeDoc(repo, "notes/real.rn", "#!renown/1.1\n{<a note. ^fact>}\n");
    writeDoc(repo, "target.rn", "#!renown/1.1\n{<record: note\nschema: soverain/note@1\nsources: `notes/real.rn`\n^note>}\n");
    commitAll(repo, "seed backtick fixture");

    const { body } = await citeJson(repo, [join(repo, "target.rn")]);
    const entry = citationsOfKind(body, "sources-entry")[0];
    expect(entry.token).toBe("notes/real.rn");
    expect(entry.resolution).toBe("exact");
    expect(entry.blob).not.toBeNull();
  });

  test("two paths separated by ', ' instead of '|' within one segment both resolve — the convention found in the wild (design/recursive-types/REVIEW-OF-TYPE-ANALYSIS.rn's 'sources:' line) is a second real separator, not a typo to reject", async () => {
    const repo = scratchRepo();
    writeDoc(repo, "notes/alpha.rn", "#!renown/1.1\n{<a note. ^fact>}\n");
    writeDoc(repo, "notes/beta.rn", "#!renown/1.1\n{<a note. ^fact>}\n");
    writeDoc(repo, "target.rn", "#!renown/1.1\n{<record: note\nschema: soverain/note@1\nsources: notes/alpha.rn, notes/beta.rn\n^note>}\n");
    commitAll(repo, "seed comma-separated fixture");

    const { body } = await citeJson(repo, [join(repo, "target.rn")]);
    const entries = citationsOfKind(body, "sources-entry");
    expect(entries).toHaveLength(2);
    expect(entries[0].token).toBe("notes/alpha.rn");
    expect(entries[0].resolution).toBe("exact");
    expect(entries[1].token).toBe("notes/beta.rn");
    expect(entries[1].resolution).toBe("exact");
  });

  test("a path followed by ', ' and unparenthesized trailing prose recovers the clean path instead of gluing the comma onto its basename — the exact shape that made 143 citations across the real corpus resolve to a nonexistent comma-suffixed path", async () => {
    const repo = scratchRepo();
    writeDoc(repo, "notes/real.rn", "#!renown/1.1\n{<a note. ^fact>}\n");
    writeDoc(
      repo,
      "target.rn",
      "#!renown/1.1\n{<record: note\nschema: soverain/note@1\nsources: notes/real.rn, which quotes the file at length\n^note>}\n",
    );
    commitAll(repo, "seed comma-then-prose fixture");

    const { body } = await citeJson(repo, [join(repo, "target.rn")]);
    const entries = citationsOfKind(body, "sources-entry");
    const real = entries.find((e: any) => e.token === "notes/real.rn");
    expect(real).toBeDefined();
    expect(real.resolution).toBe("exact");
    expect(real.resolvedPath).toBe("notes/real.rn"); // not "notes/real.rn," — the bug this test guards
    expect(real.blob).not.toBeNull();
    const trailingProse = entries.find((e: any) => e.resolution === "prose");
    expect(trailingProse.token).toBe("which quotes the file at length");
  });

  test("a comma INSIDE a parenthetical note is not a separator — 'notes/real.rn (his bytes, by line)' stays one entry with one note, matching the real corpus's own use of internal commas in notes", async () => {
    const repo = scratchRepo();
    writeDoc(repo, "notes/real.rn", "#!renown/1.1\n{<a note. ^fact>}\n");
    writeDoc(repo, "target.rn", "#!renown/1.1\n{<record: note\nschema: soverain/note@1\nsources: notes/real.rn (his bytes, by line)\n^note>}\n");
    commitAll(repo, "seed comma-in-parens fixture");

    const { body } = await citeJson(repo, [join(repo, "target.rn")]);
    const entries = citationsOfKind(body, "sources-entry");
    expect(entries).toHaveLength(1);
    expect(entries[0].token).toBe("notes/real.rn");
    expect(entries[0].note).toBe("his bytes, by line");
    expect(entries[0].resolution).toBe("exact");
  });

  test("a trailing parenthetical on a 'sources:' entry is captured as a note, not part of the path", async () => {
    const repo = scratchRepo();
    writeDoc(repo, "notes/real.rn", "#!renown/1.1\n{<a note. ^fact>}\n");
    writeDoc(repo, "target.rn", "#!renown/1.1\n{<record: note\nschema: soverain/note@1\nsources: notes/real.rn (sampled, not read in full)\n^note>}\n");
    commitAll(repo, "seed parenthetical fixture");

    const { body } = await citeJson(repo, [join(repo, "target.rn")]);
    const entry = citationsOfKind(body, "sources-entry")[0];
    expect(entry.token).toBe("notes/real.rn");
    expect(entry.note).toBe("sampled, not read in full");
    expect(entry.resolution).toBe("exact");
  });

  test("an absolute path outside the repo, pinned with '@ <sha>', is classified external, has no blob, and still records the author-written pin", async () => {
    const repo = scratchRepo();
    writeDoc(
      repo,
      "target.rn",
      "#!renown/1.1\n{<record: note\nschema: soverain/note@1\nsources: /Users/someone/elsewhere/notes.md @ abc1234\n^note>}\n",
    );
    commitAll(repo, "seed external-pin fixture");

    const { body } = await citeJson(repo, [join(repo, "target.rn")]);
    const entry = citationsOfKind(body, "sources-entry")[0];
    expect(entry.token).toBe("/Users/someone/elsewhere/notes.md");
    expect(entry.pinned).toBe("abc1234");
    expect(entry.resolution).toBe("external");
    expect(entry.blob).toBeNull();
    expect(entry.pinnable).toBe(false);
  });

  test("a repo-relative 'sources:' path pinned with '@ <sha>' still resolves and pinnable/pinned are independent facts", async () => {
    const repo = scratchRepo();
    writeDoc(repo, "notes/real.rn", "#!renown/1.1\n{<a note. ^fact>}\n");
    writeDoc(repo, "target.rn", "#!renown/1.1\n{<record: note\nschema: soverain/note@1\nsources: notes/real.rn @ deadbeef\n^note>}\n");
    commitAll(repo, "seed in-repo-pin fixture");

    const { body } = await citeJson(repo, [join(repo, "target.rn")]);
    const entry = citationsOfKind(body, "sources-entry")[0];
    expect(entry.token).toBe("notes/real.rn");
    expect(entry.pinned).toBe("deadbeef");
    expect(entry.resolution).toBe("exact");
    expect(entry.pinnable).toBe(true);
    expect(entry.blob).not.toBeNull();
  });

  test("--unresolved-only keeps only resolution: unresolved citations, but counts still reflect the full scan", async () => {
    const repo = scratchRepo();
    writeDoc(repo, "notes/real.rn", "#!renown/1.1\n{<a note. ^fact>}\n");
    writeDoc(
      repo,
      "target.rn",
      "#!renown/1.1\n{<record: note\nschema: soverain/note@1\nsources: notes/real.rn\n^note>}\n\n" +
        "{<a claim. ^fact ^cites(nowhere-to-be-found)>}\n",
    );
    commitAll(repo, "seed unresolved-only fixture");

    const { body } = await citeJson(repo, [join(repo, "target.rn"), "--unresolved-only"]);
    expect(body.citations).toHaveLength(1);
    expect(body.citations[0].resolution).toBe("unresolved");
    expect(body.counts.citationTokens).toBe(2); // the full-scan count, unfiltered
  });

  test("--out writes the same index to a file", async () => {
    const repo = scratchRepo();
    writeDoc(repo, "target.rn", "#!renown/1.1\n{<record: note\nschema: soverain/note@1\n^note>}\n");
    commitAll(repo, "seed out fixture");
    const outPath = join(repo, "out.json");

    const { code } = await captureStdout(() => run(["--repo", repo, "--out", outPath, join(repo, "target.rn")]));
    expect(code).toBe(0);
    const written = JSON.parse(await Bun.file(outPath).text());
    expect(written.documents).toHaveLength(1);
    expect(written.documents[0].path).toBe("target.rn");
  });

  test("two runs against the identical repo state produce byte-identical JSON apart from generatedAt", async () => {
    const repo = scratchRepo();
    writeDoc(repo, "notes/real.rn", "#!renown/1.1\n{<a note. ^fact>}\n");
    writeDoc(
      repo,
      "target.rn",
      "#!renown/1.1\n{<record: note\nschema: soverain/note@1\nsources: notes/real.rn (a note) | git log\n^note>}\n\n" +
        "{<a claim. ^fact ^source(real) ^quote(someone) ^verbatim>}\n",
    );
    commitAll(repo, "seed determinism fixture");

    const first = await citeJson(repo, []);
    const second = await citeJson(repo, []);
    delete first.body.generatedAt;
    delete second.body.generatedAt;
    expect(first.body).toEqual(second.body);
  });

  test("a file with no 'record:'/'schema:' header at all still scans without error, with null schema/recordKind", async () => {
    const repo = scratchRepo();
    writeDoc(repo, "target.rn", "#!renown/1.1\n{<a bare sequence with no record header. ^fact>}\n");
    commitAll(repo, "seed headerless fixture");

    const { body } = await citeJson(repo, [join(repo, "target.rn")]);
    expect(body.documents[0].schema).toBeNull();
    expect(body.documents[0].recordKind).toBeNull();
    expect(body.citations).toHaveLength(0);
  });

  test("--help prints usage and exits 0", async () => {
    const { code, out } = await captureStdout(() => run(["--help"]));
    expect(code).toBe(0);
    expect(out).toContain("fleet cite");
  });

  test("a nonexistent file operand is a usage error, not a crash", async () => {
    const repo = scratchRepo();
    const { code } = await captureStdout(() => run(["--repo", repo, join(repo, "does-not-exist.rn")]));
    expect(code).toBe(2);
  });

  test("citing never writes to the corpus: the target file's bytes are untouched after a run", async () => {
    const repo = scratchRepo();
    const text = "#!renown/1.1\n{<record: note\nschema: soverain/note@1\nsources: notes/real.rn\n^note>}\n";
    writeDoc(repo, "notes/real.rn", "#!renown/1.1\n{<a note. ^fact>}\n");
    writeDoc(repo, "target.rn", text);
    commitAll(repo, "seed no-mutation fixture");

    await run(["--repo", repo, join(repo, "target.rn")]);
    expect(await Bun.file(join(repo, "target.rn")).text()).toBe(text);
  });

  test("the human-readable summary names document counts, resolution counts, and top schemas", async () => {
    const repo = scratchRepo();
    writeDoc(repo, "target.rn", "#!renown/1.1\n{<record: note\nschema: soverain/note@1\nsources: notes/real.rn\n^note>}\n");
    writeDoc(repo, "notes/real.rn", "#!renown/1.1\n{<a note. ^fact>}\n");
    commitAll(repo, "seed summary fixture");

    const { out } = await captureStdout(() => run(["--repo", repo, join(repo, "target.rn")]));
    expect(out).toContain("documents scanned");
    expect(out).toContain("top schemas:");
    expect(out).toContain("soverain/note@1");
  });

  test("an EMPTY 'sources:' field captures nothing — the regex is anchored to spaces and tabs, never '\\s', which would swallow the newline and report the FOLLOWING line as a citation", async () => {
    const repo = scratchRepo();
    writeDoc(repo, "target.rn", "#!renown/1.1\n{<record: note\nschema: soverain/note@1\nsources:\nsupersedes: none\n^note>}\n");
    commitAll(repo, "seed empty-sources fixture");

    const { body } = await citeJson(repo, [join(repo, "target.rn")]);
    expect(body.citations).toHaveLength(0);
    expect(body.documents[0].hasSourcesHeader).toBe(false);
  });

  test("a very short atom never uses the slug rung: the grammar drops a trailing digit, so '^source(t1)' becomes atom 't', which would otherwise substring-match almost any basename", async () => {
    const repo = scratchRepo();
    writeDoc(repo, "notes/the-only-candidate.rn", "#!renown/1.1\n{<a note. ^fact>}\n");
    writeDoc(
      repo,
      "target.rn",
      "#!renown/1.1\n{<record: note\nschema: soverain/note@1\nsources: notes/the-only-candidate.rn\n^note>}\n\n{<a claim. ^fact ^source(t1)>}\n",
    );
    commitAll(repo, "seed short-atom fixture");

    const { body } = await citeJson(repo, [join(repo, "target.rn")]);
    const rag = citationsOfKind(body, "source");
    expect(rag).toHaveLength(1);
    expect(rag[0].token).toBe("t"); // the grammar's own truncation, confirmed
    expect(rag[0].resolution).toBe("unresolved");
    expect(rag[0].resolvedPath).toBeNull();
  });
});

// ─── the two verbs against each other ──────────────────────────────────────

describe("fleet cite over fleet new's own output", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  /**
   * {<`fleet new` and `fleet cite` shipped on one branch and had never been run
   *  against each other. The scaffolder deliberately emits a bare `sources:`
   *  line as "a true empty scaffold"; the compiler's regex read across that
   *  newline and reported the NEXT line of the template as a citation. This
   *  test is the roundtrip that would have caught it, and it runs over every
   *  template rather than a chosen one. ^decision ^why ^roundtrip>}
   */
  test("every scaffolded template yields zero citations — a fresh record cites nothing, and no template line is mistaken for a source", async () => {
    const { run: runNew } = await import("../src/new.ts");
    const schemas = ["design-note", "design-question", "plan", "portrait", "portrait-observation", "renown-agent-log", "review"];
    const repo = mkdtempSync(join(tmpdir(), "soverain-fleet-roundtrip-"));
    dirs.push(repo);
    execFileSync("git", ["-C", repo, "init", "-q"]);
    execFileSync("git", ["-C", repo, "config", "user.email", "test@example.org"]);
    execFileSync("git", ["-C", repo, "config", "user.name", "Test"]);

    for (const schema of schemas) {
      const { out } = await captureStdout(() => runNew([schema, "--slug", "roundtrip-probe", "--stdout"]));
      writeFileSync(join(repo, `${schema}.rn`), `#!renown/1.1\n${out}`, "utf8");
    }
    execFileSync("git", ["-C", repo, "add", "-A"]);
    execFileSync("git", ["-C", repo, "commit", "-q", "-m", "seed scaffolds"], {
      env: { ...process.env, GIT_AUTHOR_NAME: "Test", GIT_AUTHOR_EMAIL: "test@example.org", GIT_COMMITTER_NAME: "Test", GIT_COMMITTER_EMAIL: "test@example.org" },
    });

    const { body } = await citeJson(repo, []);
    expect(body.counts.documents).toBe(schemas.length);
    expect(body.citations.map((c: any) => `${c.document}:${String(c.line)} ${c.kind} ${c.token}`)).toEqual([]);
  });
});
