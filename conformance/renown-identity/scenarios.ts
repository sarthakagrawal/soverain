/**
 * `@soverain/conformance` — the R2 identity fan-in scenario checkers (§6.2.2).
 *
 * Contract: specs/contracts/r2-interfaces.rn §6.2.2 (the seven end-to-end
 * scenarios), §2.2 (the freeze rule and its two exemptions), §2.3 (history
 * bindings), §2.4–§2.5 (the recorded judge, the append/insert write
 * discipline, audit honesty), §6.3 (the demo these checkers back).
 * Fixtures: `conformance/fixtures/renown-identity/` — entity-corpus,
 * receipts, judge, drift-vocabulary `[ADR-0008]`.
 *
 * Every checker returns `null` when its pin holds and a human-readable
 * counterexample string otherwise — the M1 `propositions.ts` convention every
 * conformance checker file in this repo follows (`conformance/renown-algebra/
 * oracle.ts` is the closest R2 precedent). Each one also carries its **vacuity
 * guard**: a scenario whose corpus produced no occurrences, no findings, or no
 * judgment would satisfy its own assertions trivially, so the evidence the
 * assertions range over is checked to exist before they are read.
 *
 * Scenarios are built in **temp git repos, commit by commit** — never a
 * fixture-with-history, never the development repo. `git` is spawned with a
 * `PATH`/`HOME`-only environment (the writ §1 pin-2 discipline): no ambient
 * `GIT_DIR`/`GIT_INDEX_FILE` can redirect a scratch commit into the repository
 * this suite runs from, and identity rides `-c` flags on each invocation.
 * `bun test`'s preload sanitizes the same variables for suites that spawn git
 * directly; this module does not depend on that, so it is equally safe driven
 * from `checkpoints/r2-demo.sh` outside the test runner.
 *
 * The two pre-committed suites (`./scenarios.test.ts`, red-phase authored
 * before this module, and `./scenarios-composition.test.ts`) state the same
 * seven obligations self-containedly; this module is the reusable surface the
 * demo drives — `main()` runs all seven and reports every counterexample.
 */
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROUTER = fileURLToPath(new URL("../../packages/renown-index/src/cli.ts", import.meta.url));
const ENTITY_CORPUS = fileURLToPath(new URL("../fixtures/renown-identity/entity-corpus/", import.meta.url));
const RECEIPTS = fileURLToPath(new URL("../fixtures/renown-identity/receipts/", import.meta.url));
const JUDGE_FIXTURES = fileURLToPath(new URL("../fixtures/renown-identity/judge/", import.meta.url));
const VOCAB = fileURLToPath(new URL("../fixtures/renown-identity/drift-vocabulary.json", import.meta.url));

// ─── Card constants, byte-shared with the recorded judge fixtures ────────────
// The recorded provider keys on the sha256 of the canonical request JSON, and
// `cardSource` is part of that request — so a byte of drift here is an RI006
// fixture miss, not a silent behaviour change (§2.4.1).

export const CARD_GAUGE_V1 = "# e_gauge\n\n{<Gauge, the pressure instrument line. ^def-v1(active)>}\n";

export const CARD_GAUGE_MID_EDIT = `# e_gauge

Current definition:

{<Gauge, the pressure instrument line for submarine hulls only. ^def-v2(active)>}

History:

{<Gauge, the pressure instrument line. ^def-v1(superseded_by(def-v2),edit(narrow))>}
`;

export const CARD_GAUGE_CLARIFIED =
  "# e_gauge\n\n{<Gauge, the pressure-instrument product line. ^def-v2(active)>}\n\n{<Gauge, the pressure instrument line. ^def-v1(superseded_by(def-v2),edit(clarify))>}\n";

export const CARD_DIAL_MID_EDIT = `# e_dial

Current definition:

{<Dial, any circular indicator face, analog or digital. ^def-v2(active)>}

History:

{<Dial, the analog indicator face. ^def-v1(superseded_by(def-v2),edit(widen))>}
`;

export const CARD_PIPE_V1 = "# e_pipe\n\n{<Pipe, the combined conduit registry. ^def-v1(active)>}\n";

export const CARD_PIPE_FROZEN =
  "# e_pipe\n\n{<Pipe, the combined conduit registry before the split. ^def-v1(edit(split),drift(referent-split[0.9](judge(model-x_2026-08))))>}\n\nJudgments:\n\n{<Successors. ^split-into(e_pipe-a,e_pipe-b,effective(def-v1))>}\n";

// ─── Envelope shapes read by the checkers (the frozen §2.5 surfaces) ─────────

export interface ReportOccurrence {
  readonly ragId: string;
  readonly document: string;
  readonly binding: string | null;
  readonly basis: string | null;
  readonly class: string | null;
  readonly reason: string | null;
}

export interface ReportEnvelope {
  readonly schema: string;
  readonly bindingBasis: string;
  readonly handles: readonly { readonly handle: string; readonly occurrences: readonly ReportOccurrence[] }[];
}

export interface AuditFinding {
  readonly kind: string;
  readonly severity: string;
  readonly handle: string;
  readonly path: string;
}

export interface AuditEnvelope {
  readonly receipts: { readonly records: number; readonly malformed: number; readonly files: number } | null;
  readonly informedUseRate: number | null;
  readonly note?: string;
  readonly rawUses: { readonly count: number; readonly judged: number; readonly backlog: readonly { readonly ragId: string }[] };
  readonly frozenHandleViolations: number;
  readonly findings: readonly AuditFinding[];
}

export interface JudgeEnvelope {
  readonly accepted: boolean;
  readonly written: boolean;
  readonly annotations: readonly string[];
  readonly rejections: readonly { readonly code: string; readonly message: string }[];
}

export interface IdentityQueryEnvelope {
  readonly base: { readonly matches: readonly { readonly span: { readonly path: string } }[] };
  readonly identity: { readonly classFilter: { readonly excludedUnbound: number } | null };
}

// ─── Process seams ───────────────────────────────────────────────────────────

export interface RunResult {
  readonly code: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

/**
 * `PATH`/`HOME` only (writ §1 pin 2). Every `GIT_*` variable is dropped:
 * `GIT_DIR` and `GIT_INDEX_FILE` outrank `cwd` during repository discovery, so
 * a hook-invoked run that inherited them would build these scenarios' commits
 * inside the development repository instead of the scratch one.
 */
function gitEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  const path = process.env["PATH"];
  const home = process.env["HOME"];
  if (path !== undefined) env["PATH"] = path;
  if (home !== undefined) env["HOME"] = home;
  return env;
}

/** Identity rides `-c` flags, never the ambient environment; signing is off so a signed-by-default host cannot block a scenario. */
function git(cwd: string, ...args: readonly string[]): string {
  const out = spawnSync(
    "git",
    ["-c", "user.name=r2", "-c", "user.email=r2@example.invalid", "-c", "commit.gpgsign=false", ...args],
    { cwd, encoding: "utf8", env: gitEnv() },
  );
  if (out.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${out.stderr}`);
  return out.stdout;
}

/** The §2.8 vocabulary layer plus the scenario's declarations — one `renown/registry@2` file. */
export function registryFor(declarations: Readonly<Record<string, unknown>>): string {
  const vocabulary = JSON.parse(readFileSync(VOCAB, "utf8")) as Record<string, unknown>;
  return JSON.stringify({ ...vocabulary, ...declarations });
}

// ─── The scenario repo ───────────────────────────────────────────────────────

export interface ScenarioRepo {
  readonly root: string;
  readonly home: string;
  readonly db: string;
  /** Write one corpus file, creating its directory. */
  write(relative: string, text: string): void;
  read(relative: string): string;
  /** Stage everything and commit — the scenarios are built commit by commit. */
  commit(message: string): void;
  /** `renown <args>` through the real router, against this repo's own `SOVERAIN_HOME`. */
  run(args: readonly string[]): RunResult;
  index(): void;
  /** The same corpus with its history removed — §2.2's no-git exemption path. */
  detachHistory(): ScenarioRepo;
}

/**
 * A scratch corpus in `os.tmpdir()`: its own git repository (unless
 * `git: false`), its own `SOVERAIN_HOME`, its own index database. Nothing here
 * touches `~/.renown` or the development repository.
 */
export function openScenarioRepo(prefix: string, options?: { readonly git?: boolean }): ScenarioRepo {
  const root = mkdtempSync(join(tmpdir(), `${prefix}-`));
  if (options?.git !== false) git(root, "init", "-b", "main");
  mkdirSync(join(root, "entities"), { recursive: true });
  mkdirSync(join(root, "docs"), { recursive: true });
  return attachRepo(root, mkdtempSync(join(tmpdir(), `${prefix}-home-`)));
}

/** The §6.2.2.4 corpus: the pre-committed no-git entity corpus, copied to scratch. */
export function openEntityCorpus(prefix: string): ScenarioRepo {
  const root = mkdtempSync(join(tmpdir(), `${prefix}-`));
  cpSync(ENTITY_CORPUS, root, { recursive: true });
  return attachRepo(root, mkdtempSync(join(tmpdir(), `${prefix}-home-`)));
}

function attachRepo(root: string, home: string): ScenarioRepo {
  const db = join(home, "scenario.db");
  const repo: ScenarioRepo = {
    root,
    home,
    db,
    write(relative: string, text: string): void {
      const absolute = join(root, relative);
      mkdirSync(dirname(absolute), { recursive: true });
      writeFileSync(absolute, text);
    },
    read(relative: string): string {
      return readFileSync(join(root, relative), "utf8");
    },
    commit(message: string): void {
      git(root, "add", "-A");
      git(root, "commit", "-m", message);
    },
    run(args: readonly string[]): RunResult {
      const out = spawnSync(process.execPath, [ROUTER, ...args], {
        encoding: "utf8",
        env: { ...process.env, SOVERAIN_HOME: home },
      });
      return { code: out.status, stdout: out.stdout ?? "", stderr: out.stderr ?? "" };
    },
    index(): void {
      // Exit 1 is a *diagnostics* index (a corpus may hold planted lint
      // material by design); anything else is an environment failure.
      const out = repo.run(["index", root, "--db", db]);
      if (out.code !== 0 && out.code !== 1) throw new Error(`index failed: ${out.stderr}`);
    },
    detachHistory(): ScenarioRepo {
      const copy = mkdtempSync(join(tmpdir(), "ri-scenario-nogit-"));
      cpSync(root, copy, { recursive: true });
      rmSync(join(copy, ".git"), { recursive: true, force: true });
      return attachRepo(copy, mkdtempSync(join(tmpdir(), "ri-scenario-nogit-home-")));
    },
  };
  return repo;
}

// ─── Reading helpers ─────────────────────────────────────────────────────────

function parseEnvelope<T>(where: string, out: RunResult): { readonly ok: true; readonly value: T } | { readonly ok: false; readonly why: string } {
  const text = out.stdout.trim();
  if (text === "") {
    return { ok: false, why: `${where}: no envelope on stdout (exit ${String(out.code)}): ${out.stderr.trim()}` };
  }
  try {
    return { ok: true, value: JSON.parse(text) as T };
  } catch (error) {
    return { ok: false, why: `${where}: stdout is not one JSON envelope (${error instanceof Error ? error.message : String(error)})` };
  }
}

function occurrenceIn(report: ReportEnvelope, handle: string, document: string): ReportOccurrence | null {
  const entry = report.handles.find((candidate) => candidate.handle === handle);
  if (entry === undefined) return null;
  return entry.occurrences.find((occurrence) => occurrence.document === document) ?? null;
}

function paths(envelope: IdentityQueryEnvelope): readonly string[] {
  return envelope.base.matches.map((match) => match.span.path).sort();
}

// ─── §6.2.2.1 clarify merge ──────────────────────────────────────────────────

/**
 * A `clarify` edit is the one edit kind that does not split identity: both
 * versions stay in one class labelled by the earliest member (§2.1 rule 4), so
 * `--identity-class def-v1` returns uses of *both* versions — while each use
 * still binds the version that was active when it was introduced (§2.3).
 */
export function checkClarifyMerge(): string | null {
  const repo = openScenarioRepo("ri-scenario-clarify");
  repo.write("renown-registry.json", registryFor({ entities: { e_gauge: { card: "entities/e_gauge.rn" } } }));
  repo.write("entities/e_gauge.rn", CARD_GAUGE_V1);
  repo.commit("card v1");
  repo.write("docs/use1.md", "{<An early gauge use. ^e_gauge>}\n");
  repo.commit("use1");
  repo.write("entities/e_gauge.rn", CARD_GAUGE_CLARIFIED);
  repo.commit("clarify to v2");
  repo.write("docs/use2.md", "{<A later gauge use. ^e_gauge>}\n");
  repo.commit("use2");
  repo.index();

  const reported = repo.run(["entities", "report", "--root", repo.root, "--db", repo.db, "--json"]);
  if (reported.code !== 0) return `entities report exited ${String(reported.code)}: ${reported.stderr.trim()}`;
  const parsed = parseEnvelope<ReportEnvelope>("entities report", reported);
  if (!parsed.ok) return parsed.why;
  const report = parsed.value;

  if (report.bindingBasis !== "git") {
    return `the scenario repo has history, so bindingBasis must be "git" (got ${JSON.stringify(report.bindingBasis)})`;
  }
  // Vacuity guard: both uses must be in the report at all, or every binding
  // assertion below ranges over nothing.
  const early = occurrenceIn(report, "e_gauge", "docs/use1.md");
  const late = occurrenceIn(report, "e_gauge", "docs/use2.md");
  if (early === null || late === null) {
    return "the report is missing one of the two planted e_gauge uses — the binding assertions would be vacuous";
  }

  if (early.binding !== "def-v1" || early.basis !== "history") {
    return `the pre-clarify use must bind def-v1 on history (got ${String(early.binding)}/${String(early.basis)})`;
  }
  if (late.binding !== "def-v2") return `the post-clarify use must bind def-v2 (got ${String(late.binding)})`;
  if (early.class !== "def-v1" || late.class !== "def-v1") {
    return `a clarify edit merges classes under the earliest label: both uses must be class def-v1 (got ${String(early.class)}/${String(late.class)})`;
  }

  const filtered = repo.run([
    "query", "--identity-class", "def-v1", "--written", "^e_gauge", "--root", repo.root, "--db", repo.db, "--json",
  ]);
  if (filtered.code !== 0) return `query --identity-class exited ${String(filtered.code)}: ${filtered.stderr.trim()}`;
  const filteredParsed = parseEnvelope<IdentityQueryEnvelope>("query --identity-class", filtered);
  if (!filteredParsed.ok) return filteredParsed.why;
  const matched = paths(filteredParsed.value);
  if (matched.length !== 2) return `--identity-class def-v1 must return both merged uses (got ${JSON.stringify(matched)})`;
  if (filteredParsed.value.identity.classFilter?.excludedUnbound !== 0) {
    return "no occurrence is unbound in this scenario, so excludedUnbound must be 0";
  }
  return null;
}

// ─── §6.2.2.2 narrow separation ──────────────────────────────────────────────

/** A `narrow` edit with no `drift(…)` is an incomplete edit: the §2.2 lint demands one. */
export function checkNarrowRequiresDrift(): string | null {
  const repo = openScenarioRepo("ri-scenario-narrow-lint");
  repo.write("renown-registry.json", registryFor({ entities: { e_gauge: { card: "entities/e_gauge.rn" } } }));
  repo.write("entities/e_gauge.rn", CARD_GAUGE_V1);
  repo.commit("card v1");
  repo.write("docs/use1.md", "{<An early gauge use. ^e_gauge>}\n");
  repo.commit("use1");
  repo.write("entities/e_gauge.rn", CARD_GAUGE_MID_EDIT);
  repo.commit("narrow to v2 without drift");
  repo.index();

  const audited = repo.run(["entities", "audit", "--root", repo.root, "--db", repo.db, "--json"]);
  if (audited.code !== 1) return `an audit carrying error findings must exit 1 (got ${String(audited.code)}): ${audited.stderr.trim()}`;
  const parsed = parseEnvelope<AuditEnvelope>("entities audit", audited);
  if (!parsed.ok) return parsed.why;
  // Vacuity guard: a lint that produced no findings at all would satisfy any
  // "the finding is present" test only by accident of the exit code.
  if (parsed.value.findings.length === 0) return "the audit reported no findings at all — the missing-drift assertion would be vacuous";
  if (!parsed.value.findings.some((finding) => finding.kind === "missing-drift" && finding.handle === "e_gauge")) {
    return `an undrifted narrow edit must lint missing-drift on e_gauge (got ${JSON.stringify(parsed.value.findings.map((f) => f.kind))})`;
  }
  return null;
}

// ─── §6.2.2.2 + .5 the judge completes the edit ──────────────────────────────

/**
 * The recorded `edit-drift` judgment applied under `--write` completes the
 * in-progress narrow: §2.4.5 *inserts* the accepted tree into the meta-tree of
 * the already-`superseded_by`-marked version, so the lint demand is discharged
 * (a free-standing appended sequence would leave `def-v1` undrifted). With the
 * edit complete, the classes separate and `--identity-class` filters on them.
 */
export function checkRecordedEditDriftWrite(): string | null {
  const repo = openScenarioRepo("ri-scenario-narrow-judge");
  repo.write("renown-registry.json", registryFor({ entities: { e_gauge: { card: "entities/e_gauge.rn" } } }));
  repo.write("entities/e_gauge.rn", CARD_GAUGE_V1);
  repo.commit("card v1");
  repo.write("docs/use1.md", "{<An early gauge use. ^e_gauge>}\n");
  repo.commit("use1");
  repo.write("entities/e_gauge.rn", CARD_GAUGE_MID_EDIT);
  repo.commit("narrow to v2");
  repo.write("docs/use2.md", "{<A later gauge use. ^e_gauge>}\n");
  repo.commit("use2");
  repo.index();

  const judged = repo.run([
    "judge", "e_gauge", "--kind", "edit-drift", "--provider", "recorded", "--fixtures", JUDGE_FIXTURES,
    "--root", repo.root, "--db", repo.db, "--write", "--json",
  ]);
  if (judged.code !== 0) return `an accepted judgment must exit 0 (got ${String(judged.code)}): ${judged.stderr.trim()}`;
  const parsed = parseEnvelope<JudgeEnvelope>("renown judge", judged);
  if (!parsed.ok) return parsed.why;
  // Vacuity guard: an accepted-but-empty judgment (the "no judgment warranted"
  // refusal) writes nothing, and every downstream assertion would then be
  // testing the unjudged card.
  if (parsed.value.annotations.length === 0) return "the recorded fixture produced no annotations — the write assertions would be vacuous";
  if (!parsed.value.accepted || !parsed.value.written) {
    return `the recorded edit-drift fixture must be accepted and written (accepted=${String(parsed.value.accepted)}, written=${String(parsed.value.written)})`;
  }
  const card = repo.read("entities/e_gauge.rn");
  if (!card.includes("scope-narrowed[0.8]")) return "the judged drift kind is not on the card after --write";
  // §2.4.5's insert, not its append: the drift tree must live inside the very
  // sequence that carries `def-v1`, not in a free-standing one after it.
  const supersededSequence = card.split("{<").find((chunk) => chunk.includes("^def-v1("));
  if (supersededSequence === undefined || !supersededSequence.includes("drift(")) {
    return "the drift tree was appended rather than inserted into def-v1's meta-tree (§2.4.5)";
  }

  repo.index();
  const audited = repo.run(["entities", "audit", "--root", repo.root, "--db", repo.db, "--json"]);
  const auditParsed = parseEnvelope<AuditEnvelope>("entities audit", audited);
  if (!auditParsed.ok) return auditParsed.why;
  if (auditParsed.value.findings.some((finding) => finding.kind === "missing-drift")) {
    return "the completed edit must discharge the missing-drift demand";
  }

  for (const [klass, expected] of [
    ["def-v1", "docs/use1.md"],
    ["def-v2", "docs/use2.md"],
  ] as const) {
    const out = repo.run(["query", "--identity-class", klass, "--written", "^e_gauge", "--root", repo.root, "--db", repo.db, "--json"]);
    const envelope = parseEnvelope<IdentityQueryEnvelope>(`query --identity-class ${klass}`, out);
    if (!envelope.ok) return envelope.why;
    const matched = paths(envelope.value);
    if (matched.length !== 1 || matched[0] !== expected) {
      return `a narrow edit separates classes: --identity-class ${klass} must return exactly [${expected}] (got ${JSON.stringify(matched)})`;
    }
  }
  return null;
}

// ─── §6.2.2.5 the validation gate ────────────────────────────────────────────

/**
 * `meaning-shifted` is not one of the six §2.8 drift kinds. The gate rejects
 * the whole response (RI007, exit 1) and the card keeps its exact bytes — a
 * judge is never trusted, and rejected output is reported, never applied.
 */
export function checkJudgeVocabularyRejection(): string | null {
  const repo = openScenarioRepo("ri-scenario-dial");
  repo.write("renown-registry.json", registryFor({ entities: { e_dial: { card: "entities/e_dial.rn" } } }));
  repo.write("entities/e_dial.rn", CARD_DIAL_MID_EDIT);
  repo.commit("dial mid-edit");

  const out = repo.run([
    "judge", "e_dial", "--kind", "edit-drift", "--provider", "recorded", "--fixtures", JUDGE_FIXTURES,
    "--root", repo.root, "--json",
  ]);
  if (out.code !== 1) return `a rejected judgment must exit 1 (got ${String(out.code)}): ${out.stderr.trim()}`;
  const parsed = parseEnvelope<JudgeEnvelope>("renown judge", out);
  if (!parsed.ok) return parsed.why;
  if (parsed.value.accepted) return "an out-of-vocabulary drift kind must not be accepted";
  // Vacuity guard: exit 1 with an empty rejection list would report nothing.
  if (parsed.value.rejections.length === 0) return "the rejection carried no reasons — the RI007 assertion would be vacuous";
  if (!parsed.value.rejections.some((rejection) => rejection.code === "RI007")) {
    return `rejections must carry RI007 (got ${JSON.stringify(parsed.value.rejections.map((r) => r.code))})`;
  }
  if (repo.read("entities/e_dial.rn") !== CARD_DIAL_MID_EDIT) return "a rejected judgment must leave the card byte-identical";
  return null;
}

// ─── §6.2.2.3 split freeze ───────────────────────────────────────────────────

function pipeRepo(): ScenarioRepo {
  const repo = openScenarioRepo("ri-scenario-pipe");
  repo.write(
    "renown-registry.json",
    registryFor({
      entities: {
        e_pipe: { card: "entities/e_pipe.rn" },
        "e_pipe-a": { card: "entities/e_pipe-a.rn" },
        "e_pipe-b": { card: "entities/e_pipe-b.rn" },
      },
    }),
  );
  repo.write("entities/e_pipe.rn", CARD_PIPE_V1);
  repo.commit("pipe v1");
  repo.write("docs/pre.md", "{<A pre-freeze pipe use. ^e_pipe>}\n");
  repo.commit("pre-freeze use");
  repo.write("entities/e_pipe.rn", CARD_PIPE_FROZEN);
  repo.write("entities/e_pipe-a.rn", "# e_pipe-a\n\n{<Pipe A, the upstream successor. ^def-v1(active)>}\n");
  repo.write("entities/e_pipe-b.rn", "# e_pipe-b\n\n{<Pipe B, the downstream successor. ^def-v1(active)>}\n");
  repo.commit("freeze via split-into");
  repo.write("docs/post.md", "{<A post-freeze pipe use. ^e_pipe>}\n");
  repo.write("docs/pinned.md", "{<A pinned post-freeze pipe use. ^e_pipe(def-v1)>}\n");
  repo.commit("post-freeze uses");
  return repo;
}

function frozenViolationPaths(repo: ScenarioRepo): { readonly ok: true; readonly paths: readonly string[]; readonly counted: number } | { readonly ok: false; readonly why: string } {
  repo.index();
  const audited = repo.run(["entities", "audit", "--root", repo.root, "--db", repo.db, "--json"]);
  if (audited.code !== 1) return { ok: false, why: `an audit with frozen-handle violations must exit 1 (got ${String(audited.code)}): ${audited.stderr.trim()}` };
  const parsed = parseEnvelope<AuditEnvelope>("entities audit", audited);
  if (!parsed.ok) return { ok: false, why: parsed.why };
  const violations = parsed.value.findings.filter((finding) => finding.kind === "frozen-handle-use");
  // Vacuity guard: three uses of a frozen handle are planted; an audit that
  // saw none of them would make "exactly these two are violations" trivially
  // false-negative rather than a real exemption result.
  if (violations.length === 0) return { ok: false, why: "the audit found no frozen-handle-use at all — the exemption assertion would be vacuous" };
  return { ok: true, paths: violations.map((violation) => violation.path).sort(), counted: parsed.value.frozenHandleViolations };
}

/** Exemption (a): with git, only a use whose introduction commit is ancestor-or-equal of the freeze commit is exempt — a pin does not buy exemption. */
export function checkSplitFreezeWithGit(): string | null {
  const outcome = frozenViolationPaths(pipeRepo());
  if (!outcome.ok) return outcome.why;
  if (outcome.counted !== 2) return `frozenHandleViolations must be 2 (got ${String(outcome.counted)})`;
  const expected = ["docs/pinned.md", "docs/post.md"];
  if (JSON.stringify(outcome.paths) !== JSON.stringify(expected)) {
    return `with history, exactly the two post-freeze uses violate (expected ${JSON.stringify(expected)}, got ${JSON.stringify(outcome.paths)})`;
  }
  return null;
}

/** Exemption (b): with no history to read, only the explicitly pinned use survives the quarantine — and the pre-freeze use loses its exemption honestly. */
export function checkSplitFreezeWithoutGit(): string | null {
  const outcome = frozenViolationPaths(pipeRepo().detachHistory());
  if (!outcome.ok) return outcome.why;
  if (outcome.counted !== 2) return `frozenHandleViolations must be 2 (got ${String(outcome.counted)})`;
  const expected = ["docs/post.md", "docs/pre.md"];
  if (JSON.stringify(outcome.paths) !== JSON.stringify(expected)) {
    return `without history, exactly the two unpinned uses violate (expected ${JSON.stringify(expected)}, got ${JSON.stringify(outcome.paths)})`;
  }
  if (outcome.paths.includes("docs/pinned.md")) return "the explicitly pinned use must survive the no-git quarantine";
  return null;
}

// ─── §6.2.2.4 raw-use quarantine ─────────────────────────────────────────────

/**
 * Audit honesty end to end: no receipts directory means `null` and the pinned
 * note (never a fabricated 0), the fixture receipts produce a real rate with
 * the malformed line counted and never fatal, and a recorded `binds` judgment
 * clears exactly one entry from the raw-use backlog.
 */
export function checkRawUseQuarantine(): string | null {
  const repo = openEntityCorpus("ri-scenario-raw");
  repo.index();

  const bareOut = repo.run(["entities", "audit", "--root", repo.root, "--db", repo.db, "--json"]);
  const bare = parseEnvelope<AuditEnvelope>("entities audit (no receipts)", bareOut);
  if (!bare.ok) return bare.why;
  // Vacuity guard: the whole scenario is about raw uses; a corpus that indexed
  // none of them would pass the receipts assertions with an empty universe.
  if (bare.value.rawUses.count === 0) return "the entity corpus produced no raw uses — every receipts assertion would be vacuous";
  if (bare.value.receipts !== null) return "with no .renown/receipts/ the audit must report receipts: null, never a fabricated zero";
  if (bare.value.informedUseRate !== null) return "with no receipts there is no informed-use rate to report";
  if (bare.value.note !== "no receipts recorded (write-time service not yet in use)") {
    return `the honest pre-R3 note is pinned (got ${JSON.stringify(bare.value.note)})`;
  }

  mkdirSync(join(repo.root, ".renown", "receipts"), { recursive: true });
  cpSync(join(RECEIPTS, "valid.jsonl"), join(repo.root, ".renown", "receipts", "valid.jsonl"));
  cpSync(join(RECEIPTS, "mixed.jsonl"), join(repo.root, ".renown", "receipts", "mixed.jsonl"));

  const withOut = repo.run(["entities", "audit", "--root", repo.root, "--db", repo.db, "--json"]);
  const withReceipts = parseEnvelope<AuditEnvelope>("entities audit (receipts)", withOut);
  if (!withReceipts.ok) return withReceipts.why;
  const summary = withReceipts.value.receipts;
  if (summary === null || summary.records !== 3 || summary.malformed !== 1 || summary.files !== 2) {
    return `the fixture receipts are 3 records + 1 malformed line across 2 files (got ${JSON.stringify(summary)})`;
  }
  if (withReceipts.value.informedUseRate !== 0.5) {
    return `three of six handle uses are receipted, so the rate is 0.5 (got ${String(withReceipts.value.informedUseRate)})`;
  }
  if (withReceipts.value.rawUses.count !== 3 || withReceipts.value.rawUses.judged !== 1) {
    return `the receipted audit leaves 3 raw uses, 1 already judged (got ${JSON.stringify(withReceipts.value.rawUses)})`;
  }

  const contextsFile = join(repo.home, "contexts.json");
  writeFileSync(
    contextsFile,
    JSON.stringify([
      { document: "docs/notes.md", excerpt: "The pinned assessment of the original conglomerate.", occurrenceId: "docs/notes.md#b144-155" },
    ]),
  );
  const judged = repo.run([
    "judge", "e_acme-corp", "--kind", "raw-use-binds", "--contexts", contextsFile, "--provider", "recorded",
    "--fixtures", JUDGE_FIXTURES, "--root", repo.root, "--db", repo.db, "--write", "--json",
  ]);
  if (judged.code !== 0) return `the recorded binds judgment must exit 0 (got ${String(judged.code)}): ${judged.stderr.trim()}`;

  repo.index();
  const afterOut = repo.run(["entities", "audit", "--root", repo.root, "--db", repo.db, "--json"]);
  const after = parseEnvelope<AuditEnvelope>("entities audit (after binds)", afterOut);
  if (!after.ok) return after.why;
  if (after.value.rawUses.judged !== 2) return `the binds judgment must raise judged to 2 (got ${String(after.value.rawUses.judged)})`;
  const backlog = after.value.rawUses.backlog.map((entry) => entry.ragId);
  if (JSON.stringify(backlog) !== JSON.stringify(["docs/field-log.md#b165-176"])) {
    return `exactly the judged occurrence leaves the backlog (got ${JSON.stringify(backlog)})`;
  }
  return null;
}

// ─── The checker table (§6.2.2.1–.5) ─────────────────────────────────────────

export interface ScenarioCheck {
  readonly name: string;
  readonly section: string;
  run(): string | null;
}

export const SCENARIO_CHECKS: readonly ScenarioCheck[] = Object.freeze([
  { name: "clarify merge", section: "§6.2.2.1", run: checkClarifyMerge },
  { name: "narrow requires drift", section: "§6.2.2.2", run: checkNarrowRequiresDrift },
  { name: "the judge completes the narrow edit", section: "§6.2.2.2+.5", run: checkRecordedEditDriftWrite },
  { name: "judge vocabulary rejection", section: "§6.2.2.5", run: checkJudgeVocabularyRejection },
  { name: "split freeze with history", section: "§6.2.2.3", run: checkSplitFreezeWithGit },
  { name: "split freeze without history", section: "§6.2.2.3", run: checkSplitFreezeWithoutGit },
  { name: "raw-use quarantine", section: "§6.2.2.4", run: checkRawUseQuarantine },
]);

export interface ScenarioFailure {
  readonly name: string;
  readonly section: string;
  readonly counterexample: string;
}

/** Every scenario, in contract order; a checker that throws is reported as its own failure rather than aborting the sweep. */
export function runScenarios(): readonly ScenarioFailure[] {
  const failures: ScenarioFailure[] = [];
  for (const check of SCENARIO_CHECKS) {
    let counterexample: string | null;
    try {
      counterexample = check.run();
    } catch (error) {
      counterexample = `threw: ${error instanceof Error ? error.message : String(error)}`;
    }
    if (counterexample !== null) failures.push({ name: check.name, section: check.section, counterexample });
  }
  return failures;
}

/** The `checkpoints/r2-demo.sh` entry point: one line per scenario, exit 1 on any counterexample. */
export function main(): number {
  const failures = runScenarios();
  const failed = new Set(failures.map((failure) => failure.name));
  for (const check of SCENARIO_CHECKS) {
    process.stdout.write(`${failed.has(check.name) ? "FAIL" : "ok  "}  ${check.section}  ${check.name}\n`);
  }
  for (const failure of failures) process.stderr.write(`${failure.section} ${failure.name}: ${failure.counterexample}\n`);
  return failures.length === 0 ? 0 : 1;
}

if ((import.meta as { main?: boolean }).main === true) {
  process.exitCode = main();
}
