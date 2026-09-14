import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { FIXTURE_SPINE, fixtureRoot, setProbeValue } from "./chains.test.ts";
import { readChain, writeChains } from "./chains.ts";
import { RunStore } from "../../../packages/sprint-core/src/index.ts";
import { CARRIED_MARKER, COMMISSIONS_DIR, HALT_FILE, JUDGMENTS_DIR, LOCAL_DIR, REQUESTS_DIR, commissionsIn, countProposalRecords, findCarry, loadJudgments, openRequests, proposalShrink, runCycle, short, shrinkWrittenText, storeRuns, viewGuard, shrinkRefusalText } from "./cycle.ts";
import { loadRegistry } from "./registry.ts";

function commission(root: string, id: string): string {
  const rel = `${COMMISSIONS_DIR}/${id}.rn`;
  mkdirSync(join(root, COMMISSIONS_DIR), { recursive: true });
  writeFileSync(
    join(root, rel),
    `#!renown/1.1\n# Commission\n\n{<record: commission\nid: ${id}\nsprint: probe\nfinding: k\nhypothesis: h\nchange: c\npredicted-delta: -1 count\nexecutor: sonnet-5\ntouches-code: no\n^commission>}\n\n\`\`\`\ndo the thing\n\`\`\`\n`,
  );
  return rel;
}

const spinePath = (root: string) => join(root, "research", "stack-sprints", "spines", "probe.ts");
const findings = (root: string) => readFileSync(join(root, "research", "stack-sprints", "findings.rn"), "utf8");

/** A second live sprint sharing the probe spine, with a ledger the store can hold no run for. */
function mirrorSprint(root: string, readings = 1): void {
  const registry = join(root, "research", "stack-sprints", "registry.rn");
  writeFileSync(
    registry,
    readFileSync(registry, "utf8") +
      [
        "{<record: sprint",
        "noun: mirror",
        "spine: research/stack-sprints/spines/probe.ts",
        "tissue: research/stack-sprints/tissues/probe.rn",
        "metric: things",
        "unit: count",
        "direction: lower",
        "bar: 0",
        "cadence: daily",
        "timeout-ms: 20000",
        "example: fixture",
        "status: live",
        "^sprint>}",
        "",
      ].join("\n"),
  );
  const ledger = join(root, "research", "stack-sprints", "readings", "mirror.rn");
  mkdirSync(join(root, "research", "stack-sprints", "readings"), { recursive: true });
  let text = "#!renown/1.1\n# Readings — mirror, appended by its spine; generated, never edited\n\n";
  for (let i = 0; i < readings; i++) {
    text += `{<record: reading\nsprint: mirror\nat: 2026-09-0${i + 1}T18:00:00Z\nmetric: things\nvalue: ${i}\nunit: count\ndirection: lower\ninputs-digest: ${String(i).repeat(64).slice(0, 64) || "0".repeat(64)}\nevidence: measured\n^reading>}\n\n`;
  }
  writeFileSync(ledger, text);
}

const views = (root: string) => ({
  proposals: readFileSync(join(root, "research", "stack-sprints", "proposals.rn"), "utf8"),
  findings: readFileSync(join(root, "research", "stack-sprints", "findings.rn"), "utf8"),
});

describe("a cycle on a fixture sprint", () => {
  test("blocks honestly without a judgment, writes a request carrying the key and the stdout summary, then fails with one and harvests the commission and the proposal", () => {
    const root = fixtureRoot();
    writeChains(root);
    const first = runCycle({ root, label: "c1" });
    expect(first.halted).toBe(false);
    const probe = first.outcomes.find((o) => o.noun === "probe")!;
    expect(probe.status).toBe("blocked");
    expect(probe.decidedBy).toBeNull();
    expect(probe.evidence).toEqual(["measured"]);
    expect(probe.requestKey).toMatch(/^[0-9a-f]{64}$/);
    expect(first.outcomes.find((o) => o.noun === "later")!.status).toBe("owed");
    const requestPath = join(root, REQUESTS_DIR, `probe-${short(probe.requestKey!)}.rn`);
    const request = readFileSync(requestPath, "utf8");
    expect(request).toContain(`key: ${probe.requestKey}`);
    expect(request).toContain("tissue-digest: ");
    expect(request).toContain("Fail when value is above zero"); // the tissue, rendered
    expect(request).toContain("record: reading-summary"); // the summary sprint-core's template omits
    expect(existsSync(join(root, LOCAL_DIR, "runs.db"))).toBe(true);
    expect(findings(root)).toContain("verdict: blocked");
    expect(findings(root)).toContain("verdict: owed");
    expect(findings(root)).toContain(`open-requests: ${short(probe.requestKey!)}`);

    // An agent answers the request.
    const rel = commission(root, "probe-try");
    writeFileSync(
      join(root, JUDGMENTS_DIR, `probe-${short(probe.requestKey!)}.json`),
      JSON.stringify({ key: probe.requestKey, verdict: "fail", rationale: `Above zero.\nSPRINT-COMMISSION: ${rel}\nSPRINT-COMMISSION: ${COMMISSIONS_DIR}/does-not-exist.rn\nSPRINT-PROPOSAL: print the row count` }),
    );
    const second = runCycle({ root, label: "c2" });
    const judged = second.outcomes.find((o) => o.noun === "probe")!;
    expect(judged.status).toBe("failed");
    expect(judged.decidedBy).toBe("judge");
    expect(judged.commissions).toEqual([rel]); // the missing brief is not a commission
    expect(judged.proposals).toEqual(["print the row count"]);
    expect(existsSync(requestPath)).toBe(true); // requests are the archive; answered ones simply stop being open
    expect(openRequests(root).get("probe")).toBeUndefined();
    expect(findings(root)).toContain("verdict: fail");
    expect(findings(root)).toContain("decided-by: judge");
    expect(findings(root)).toContain("findings: 1");
    expect(findings(root)).toContain("probe-try [sonnet-5, predicted -1 count]");
    expect(findings(root)).toContain("judged-fraction: 1/1");
    expect(readFileSync(join(root, "research", "stack-sprints", "proposals.rn"), "utf8")).toContain("text: print the row count");

    // The reading's numbers move but its evidence and its spine do not: the standing judgment is carried.
    setProbeValue(root, "2");
    const third = runCycle({ root, label: "c3" });
    const carried = third.outcomes.find((o) => o.noun === "probe")!;
    expect(carried.status).toBe("failed");
    expect(carried.decidedBy).toBe("carried");
    expect(carried.carriedFrom).toBe(probe.requestKey);
    expect(carried.requestKey).not.toBe(probe.requestKey!);
    const carriedJudgment = JSON.parse(readFileSync(join(root, JUDGMENTS_DIR, `probe-${short(carried.requestKey!)}.json`), "utf8"));
    expect(carriedJudgment.verdict).toBe("fail");
    expect(carriedJudgment.rationale.startsWith(`${CARRIED_MARKER}${short(probe.requestKey!)}`)).toBe(true);
    expect(carried.commissions).toEqual([rel]); // the original's commission rides along
    expect(openRequests(root).get("probe")).toBeUndefined();
    expect(findings(root)).toContain("decided-by: carried");
    expect(findings(root)).toContain("judged-fraction: 1/2");
    expect(findings(root)).toContain("1 carried");
    expect(loadJudgments(join(root, JUDGMENTS_DIR))).toHaveLength(2);

    // A carried judgment is never itself a carry source; the original is.
    const tissue = readFileSync(join(root, "research", "stack-sprints", "tissues", "probe.rn"), "utf8");
    const pinned = String(readChain(root, "probe")!.steps[0]!.spine.digest);
    const source = findCarry(root, "probe", ["measured"], tissue, pinned);
    expect(source!.fromKey).toBe(probe.requestKey!);
    expect(findCarry(root, "probe", ["measured"], tissue, "0".repeat(64))).toBeNull(); // another spine is another instrument

    // Different evidence is a different question: no carry, a fresh request.
    writeFileSync(spinePath(root), FIXTURE_SPINE.replace("SPRINT-EVIDENCE: measured\\n", "SPRINT-EVIDENCE: measured\\nSPRINT-EVIDENCE: bar-crossed\\n"));
    writeChains(root);
    const fourth = runCycle({ root, label: "c4" });
    const fresh = fourth.outcomes.find((o) => o.noun === "probe")!;
    expect(fresh.status).toBe("blocked");
    expect(fresh.carriedFrom).toBeNull();
    expect(openRequests(root).get("probe")).toHaveLength(1);
    expect(readdirSync(join(root, JUDGMENTS_DIR))).toHaveLength(2);
  });

  test("--no-carry leaves an identical-evidence reading blocked", () => {
    const root = fixtureRoot();
    writeChains(root);
    const first = runCycle({ root, label: "c1" });
    const key = first.outcomes[0]!.requestKey!;
    writeFileSync(join(root, JUDGMENTS_DIR, `probe-${short(key)}.json`), JSON.stringify({ key, verdict: "pass", rationale: "fine" }));
    runCycle({ root, label: "c2" });
    setProbeValue(root, "3");
    expect(runCycle({ root, label: "c3", carry: false }).outcomes[0]!.status).toBe("blocked");
    expect(runCycle({ root, label: "c4" }).outcomes[0]!).toMatchObject({ status: "passed", decidedBy: "carried" });
  });

  test("a fail-on tag in the registry fails the step at the gate, with no judge and no request", () => {
    const root = fixtureRoot(FIXTURE_SPINE.replace("SPRINT-EVIDENCE: measured\\n", "SPRINT-EVIDENCE: measured\\nSPRINT-EVIDENCE: bar-crossed\\n"), "fail-on: bar-crossed\n");
    writeChains(root);
    const out = runCycle({ root, label: "c1" }).outcomes.find((o) => o.noun === "probe")!;
    expect(out.status).toBe("failed-by-gate");
    expect(out.decidedBy).toBe("gate");
    expect(out.reason).toContain("fail-on");
    expect(out.requestKey).toBeNull();
    expect(readdirSync(join(root, REQUESTS_DIR))).toEqual([]);
    expect(findings(root)).toContain("verdict: fail");
    expect(findings(root)).toContain("decided-by: gate");
    expect(findings(root)).toContain("fail-on: bar-crossed");
    expect(findings(root)).toContain("1 decided by the gate alone");
  });

  test("a spine that prints no evidence fails the gate as a spine failure and asks no judge", () => {
    const root = fixtureRoot(`process.stdout.write("nothing here\\n");\n`);
    writeChains(root);
    const out = runCycle({ root, label: "c1" }).outcomes.find((o) => o.noun === "probe")!;
    expect(out.status).toBe("spine-failed");
    expect(out.decidedBy).toBeNull();
    expect(out.reason).toContain("gate failed");
    expect(readdirSync(join(root, REQUESTS_DIR))).toEqual([]);
    expect(findings(root)).toContain("judged-fraction: n/a");
    expect(findings(root)).toContain("verdict: spine-failed");
  });

  test("a drifted chain is refused, not rebuilt, and HALT skips everything", () => {
    const root = fixtureRoot();
    writeChains(root);
    writeFileSync(spinePath(root), FIXTURE_SPINE + "// drift\n");
    const refused = runCycle({ root, label: "c1" }).outcomes.find((o) => o.noun === "probe")!;
    expect(refused.status).toBe("refused");
    expect(refused.reason).toContain("spine bytes changed");
    mkdirSync(join(root, "research", "stack-sprints", "harness"), { recursive: true });
    writeFileSync(join(root, HALT_FILE), "");
    const halted = runCycle({ root, label: "c2" });
    expect(halted.halted).toBe(true);
    expect(halted.outcomes.every((o) => o.status === "skipped")).toBe(true);
  });

  test("only well-formed judgments load, and --only narrows the run", () => {
    const root = fixtureRoot();
    writeChains(root);
    mkdirSync(join(root, JUDGMENTS_DIR), { recursive: true });
    writeFileSync(join(root, JUDGMENTS_DIR, "bad.json"), JSON.stringify({ key: "nope", verdict: "pass", rationale: "" }));
    writeFileSync(join(root, JUDGMENTS_DIR, "worse.json"), JSON.stringify({ key: "a".repeat(64), verdict: "maybe", rationale: "" }));
    writeFileSync(join(root, JUDGMENTS_DIR, "broken.json"), "{not json");
    expect(loadJudgments(join(root, JUDGMENTS_DIR))).toEqual([]);
    const only = runCycle({ root, label: "c1", only: "later" });
    expect(only.outcomes.map((o) => o.noun)).toEqual(["later"]);
    expect(commissionsIn("x\nSPRINT-COMMISSION: a/b.rn\nSPRINT-COMMISSION: a/b.rn\nSPRINT-COMMISSION:   \nSPRINT-PROPOSAL: p")).toEqual(["a/b.rn"]);
  });

  test("an abstain is filed as its own verdict with no open request, and it never carries: the next reading asks again", () => {
    const root = fixtureRoot();
    writeChains(root);
    const first = runCycle({ root, label: "c1" });
    const key = first.outcomes[0]!.requestKey!;
    expect(readFileSync(join(root, REQUESTS_DIR, `probe-${short(key)}.rn`), "utf8")).toContain("inputs-digest: none"); // the fixture spine keeps no ledger
    writeFileSync(join(root, JUDGMENTS_DIR, `probe-${short(key)}.json`), JSON.stringify({ key, verdict: "abstain", rationale: "first reading; a second would settle it" }));
    const second = runCycle({ root, label: "c2" }).outcomes[0]!;
    expect(second).toMatchObject({ status: "abstained", decidedBy: "judge", requestKey: null, carriedFrom: null });
    expect(openRequests(root).get("probe")).toBeUndefined();
    expect(findings(root)).toContain("verdict: abstain");
    expect(findings(root)).toContain("decided-by: judge");
    expect(findings(root)).toContain("findings: 0");
    setProbeValue(root, "2");
    const third = runCycle({ root, label: "c3" }).outcomes[0]!;
    expect(third.status).toBe("blocked");
    expect(third.carriedFrom).toBeNull();
    expect(openRequests(root).get("probe")).toHaveLength(1);
  });

  test("a changed spine is a new instrument: identical evidence does not carry across a re-pin, and the old standing promotes nothing", () => {
    const root = fixtureRoot();
    writeChains(root);
    const key = runCycle({ root, label: "c1" }).outcomes[0]!.requestKey!;
    expect(readFileSync(join(root, REQUESTS_DIR, `probe-${short(key)}.rn`), "utf8")).toContain(`spine-digest: ${String(readChain(root, "probe")!.steps[0]!.spine.digest)}`);
    writeFileSync(join(root, JUDGMENTS_DIR, `probe-${short(key)}.json`), JSON.stringify({ key, verdict: "fail", rationale: "above zero" }));
    expect(runCycle({ root, label: "c2" }).outcomes[0]!).toMatchObject({ status: "failed", decidedBy: "judge" });
    writeFileSync(spinePath(root), FIXTURE_SPINE + "// a new rule\n");
    writeChains(root);
    const after = runCycle({ root, label: "c3" }).outcomes[0]!;
    expect(after.status).toBe("blocked");
    expect(after.carriedFrom).toBeNull();
    expect(openRequests(root).get("probe")).toHaveLength(1); // the old spine's answered request is not open, and an unanswered one on a retired spine would not be either
    const pinned = String(readChain(root, "probe")!.steps[0]!.spine.digest);
    expect(after.requestFile).toBe(`${REQUESTS_DIR}/probe-${short(key)}-${short(pinned)}.rn`); // same key, new spine: its own stem
    expect(existsSync(join(root, after.requestFile!))).toBe(true);
    expect(readFileSync(join(root, after.requestFile!), "utf8")).toContain(`answer: write ${JUDGMENTS_DIR}/probe-${short(key)}-${short(pinned)}.json`);
  });

  test("a carried re-run whose reading moved with the request it just wrote gets its new request written and stops: one carry per cycle", () => {
    // A spine that counts the program's own request files: the request the cycle writes moves the next reading.
    const spine = `const n = (() => { try { return require("node:fs").readdirSync("research/stack-sprints/requests").length; } catch { return 0; } })();\nprocess.stdout.write("SPRINT-EVIDENCE: measured\\n{<record: reading-summary\\nsprint: probe\\nvalue: " + n + "\\n^reading-summary>}\\n");\n`;
    const root = fixtureRoot(spine);
    writeChains(root);
    const first = runCycle({ root, label: "c1" }).outcomes[0]!; // 0 requests when it ran; blocked; writes request 1
    expect(first.status).toBe("blocked");
    writeFileSync(join(root, JUDGMENTS_DIR, `probe-${short(first.requestKey!)}.json`), JSON.stringify({ key: first.requestKey, verdict: "fail", rationale: "counted" }));
    const second = runCycle({ root, label: "c2" }).outcomes[0]!; // reads 1 request: new key, carried, re-run reads 2 requests: new key again
    expect(second.status).toBe("blocked");
    expect(second.carriedFrom).toBeNull();
    expect(second.reason).toContain("one carry per cycle");
    expect(second.requestFile).not.toBeNull();
    expect(existsSync(join(root, second.requestFile!))).toBe(true);
    expect(openRequests(root).get("probe")).toHaveLength(1); // the re-run's request is open and visible
    expect(readdirSync(join(root, REQUESTS_DIR))).toHaveLength(3);
  });

  test("fail-on names one evidence set: the gate fails only when every tag in it is present together", () => {
    const one = fixtureRoot(FIXTURE_SPINE.replace("SPRINT-EVIDENCE: measured\\n", "SPRINT-EVIDENCE: measured\\nSPRINT-EVIDENCE: bar-crossed\\n"), "fail-on: bar-crossed stale-index\n");
    writeChains(one);
    expect(runCycle({ root: one, label: "c1" }).outcomes[0]!.status).toBe("blocked");
    const both = fixtureRoot(FIXTURE_SPINE.replace("SPRINT-EVIDENCE: measured\\n", "SPRINT-EVIDENCE: measured\\nSPRINT-EVIDENCE: bar-crossed\\nSPRINT-EVIDENCE: stale-index\\n"), "fail-on: bar-crossed stale-index\n");
    writeChains(both);
    expect(runCycle({ root: both, label: "c1" }).outcomes[0]!).toMatchObject({ status: "failed-by-gate", decidedBy: "gate" });
  });
});

/**
 * B-1 of the 2026-09-09 merge gate: a one-sprint cycle in a checkout whose run store was empty
 * regenerated both committed views from that store and deleted what they held — 78 proposals to 0,
 * six findings to 0, seven sprints to not-run. The store is git-ignored and per-checkout; the views
 * are committed memory. The guard is the detector the gate asked for.
 */
describe("the view guard", () => {
  /** Kills a cycle that regenerates a committed view from a store that cannot account for the ledgers. */
  test("refuses to regenerate the views when a live sprint's ledger holds readings the store holds no run for, and leaves the committed views byte-identical", () => {
    const root = fixtureRoot();
    mirrorSprint(root);
    writeChains(root);
    const committed = { proposals: "#!renown/1.1\n# committed proposals, 78 of them\n", findings: "#!renown/1.1\n# committed findings, six of them\n" };
    writeFileSync(join(root, "research", "stack-sprints", "proposals.rn"), committed.proposals);
    writeFileSync(join(root, "research", "stack-sprints", "findings.rn"), committed.findings);

    const report = runCycle({ root, label: "guarded", only: "probe" });

    expect(report.viewsRefused).not.toBeNull();
    expect(report.viewsRefused!.unaccounted).toEqual(["mirror"]);
    expect(report.viewsRefused!.runs).toBe(1); // the one probe run this cycle made
    expect(report.viewsRefused!.readings).toBe(1); // mirror's one; the fixture spine writes no ledger of its own
    expect(views(root)).toEqual(committed);
    expect(report.outcomes.find((o) => o.noun === "probe")!.status).toBe("blocked"); // the sprint still ran
  });

  /** Kills a guard that refuses whenever the reading count exceeds the run count — which is the live tree's own shape. */
  test("regenerates the views when every live sprint with readings has a run in the store, even with more readings than runs", () => {
    const root = fixtureRoot();
    mirrorSprint(root, 5); // a ledger that travelled here from another checkout, as a committed ledger does
    writeChains(root);
    const report = runCycle({ root, label: "c1" }); // both sprints run once

    expect(report.viewsRefused).toBeNull();
    expect(views(root).findings).toContain("record: findings");
    expect(views(root).proposals).toContain("record: proposals");

    const store = new RunStore({ db: join(root, LOCAL_DIR, "runs.db"), env: process.env });
    const measured = viewGuard(root, loadRegistry(root).entries, storeRuns(store));
    store.close();
    expect(measured).toMatchObject({ ok: true, runs: 2, readings: 5, unaccounted: [] });
    expect(measured.runs).toBeLessThan(measured.readings); // the shape a bare total comparison would refuse
  });

  /** Kills a guard that counts a sprint with no ledger at all as unaccounted, which would refuse on a first cycle. */
  test("a live sprint with no readings yet is not unaccounted, and a first cycle in a fresh tree regenerates", () => {
    const root = fixtureRoot();
    writeChains(root);
    const report = runCycle({ root, label: "first" });
    expect(report.viewsRefused).toBeNull();

    const { entries } = loadRegistry(root);
    expect(viewGuard(root, entries, { total: 1, byNoun: new Map([["probe", 1]]) }).unaccounted).toEqual([]);
    mirrorSprint(root, 2); // a ledger the store cannot speak for
    const { entries: withMirror } = loadRegistry(root);
    const guard = viewGuard(root, withMirror, { total: 1, byNoun: new Map([["probe", 1]]) });
    expect(guard).toMatchObject({ ok: false, runs: 1, readings: 2, unaccounted: ["mirror"] });
  });
});

/**
 * {<The store guard above is satisfied by a full cycle in a checkout with no store — every live
 * sprint has just been run, so no sprint is unaccounted — while proposals.rn, whose rows are one
 * harvest per run that read a rationale, would fall to what this cycle alone harvested. The count
 * that closes that hole is taken on the FILE: what the committed view already holds against what
 * the render is about to write. It needs no store, so a storeless checkout, a partial store and a
 * full store all meet the same rule. ^contract ^count-on-the-file ^gate-finding-a-eight>}
 */
describe("the proposals count guard", () => {
  const proposalsPath = (root: string) => join(root, "research", "stack-sprints", "proposals.rn");

  /** A committed view written by an earlier cycle in another checkout — deliberately without a `holds:` line, as the file at HEAD is. */
  function committedProposals(n: number): string {
    const rows: string[] = [];
    for (let i = 0; i < n; i++) {
      rows.push(`{<record: proposal\nsprint: probe\nrun: run:${String(i).repeat(4)}\nspine-digest: ${"0".repeat(64)}\ntext: an earlier harvest, number ${i}\ncreated: 2026-09-08T0${i}:00:00Z\n^proposal>}\n`);
    }
    return `#!renown/1.1\n# Proposals — generated, do not edit\n\n{<record: proposals\nschema: soverain/stack-sprints-proposals@1\ngenerated: 2026-09-08T00:00:00Z\n^proposals ^generated>}\n\n${rows.join("\n")}`;
  }

  /** An agent answers the open request with a proposal, so the next cycle harvests one row. */
  function answer(root: string, key: string, text = "print the row count"): void {
    writeFileSync(join(root, JUDGMENTS_DIR, `probe-${short(key)}.json`), JSON.stringify({ key, verdict: "fail", rationale: `Above zero.\nSPRINT-PROPOSAL: ${text}` }));
  }

  /** Kills a dropped comparison: the render is smaller and the write happens anyway. */
  test("refuses to write fewer proposals than the committed file holds, and leaves its bytes unchanged", () => {
    const root = fixtureRoot();
    writeChains(root);
    const committed = committedProposals(3);
    writeFileSync(proposalsPath(root), committed);

    const report = runCycle({ root, label: "shrink", only: "probe" });

    expect(report.viewsRefused).toBeNull(); // the store guard is content: no live sprint's ledger is unaccounted
    expect(report.proposalsView).toEqual({ held: 3, writing: 0, shrinks: true, written: false });
    expect(readFileSync(proposalsPath(root), "utf8")).toBe(committed);
    expect(existsSync(join(root, "research", "stack-sprints", "findings.rn"))).toBe(true); // findings.rn reads the latest run only and is still written
    expect(shrinkRefusalText(report.proposalsView!)).toContain("findings.rn"); // the refusal says what it did write (gate 3, A-9)
  });

  /** Kills a flipped comparison: equal or larger must write. */
  test("writes when the render holds as many records as the file, or more", () => {
    const root = fixtureRoot();
    writeChains(root);
    const first = runCycle({ root, label: "c1" });
    expect(first.proposalsView).toEqual({ held: 0, writing: 0, shrinks: false, written: true });

    answer(root, first.outcomes.find((o) => o.noun === "probe")!.requestKey!);
    const second = runCycle({ root, label: "c2" });
    expect(second.proposalsView).toEqual({ held: 0, writing: 1, shrinks: false, written: true });
    expect(countProposalRecords(readFileSync(proposalsPath(root), "utf8"))).toBe(1);

    // Equal is not a shrink: the file measured against the bytes it already carries.
    expect(proposalShrink(root, readFileSync(proposalsPath(root), "utf8"))).toEqual({ held: 1, writing: 1, shrinks: false });
  });

  /** Kills a flag that is read but not obeyed. */
  test("--allow-view-shrink writes the smaller view and prints the delta from one count to the other", () => {
    const root = fixtureRoot();
    writeChains(root);
    writeFileSync(proposalsPath(root), committedProposals(2));

    const report = runCycle({ root, label: "allowed", only: "probe", allowViewShrink: true });

    expect(report.proposalsView).toEqual({ held: 2, writing: 0, shrinks: true, written: true });
    expect(countProposalRecords(readFileSync(proposalsPath(root), "utf8"))).toBe(0);
    expect(shrinkWrittenText(report.proposalsView!)).toContain("from 2 to 0");
  });

  /** Kills an over-eager guard that refuses the first render, when there is no committed file to shrink. */
  test("a checkout with no proposals.rn on disk is never a refusal", () => {
    const root = fixtureRoot();
    writeChains(root);
    expect(existsSync(proposalsPath(root))).toBe(false);

    const report = runCycle({ root, label: "first", only: "probe" });

    expect(report.proposalsView).toEqual({ held: 0, writing: 0, shrinks: false, written: true });
    expect(existsSync(proposalsPath(root))).toBe(true);
    expect(proposalShrink(root, "#!renown/1.1\n")).toEqual({ held: 0, writing: 0, shrinks: false });
  });

  /** Kills a guard that only fires on a single-sprint cycle: this is the gate's own A-8 scenario, end to end. */
  test("a full cycle in a checkout with no store is refused, though the per-sprint store guard passes it", () => {
    const root = fixtureRoot();
    mirrorSprint(root, 3); // a committed ledger that travelled here; its runs live in another checkout's store
    writeChains(root);
    const committed = committedProposals(5);
    writeFileSync(proposalsPath(root), committed);

    const report = runCycle({ root, label: "full" }); // every live sprint runs, which is what satisfies the store guard

    expect(report.viewsRefused).toBeNull(); // A-8: satisfied by construction, because this cycle ran them all
    const store = new RunStore({ db: join(root, LOCAL_DIR, "runs.db"), env: process.env });
    const measured = viewGuard(root, loadRegistry(root).entries, storeRuns(store));
    store.close();
    expect(measured).toMatchObject({ ok: true, runs: 2, readings: 3, unaccounted: [] }); // the hole, measured
    expect(report.proposalsView).toEqual({ held: 5, writing: 0, shrinks: true, written: false });
    expect(readFileSync(proposalsPath(root), "utf8")).toBe(committed);
  });

  /** Kills a constant in the header. */
  test("the header's holds: line equals the record count the render wrote", () => {
    const root = fixtureRoot();
    writeChains(root);
    const first = runCycle({ root, label: "c1" });
    expect(readFileSync(proposalsPath(root), "utf8")).toContain("holds: 0");

    answer(root, first.outcomes.find((o) => o.noun === "probe")!.requestKey!);
    runCycle({ root, label: "c2" });
    const text = readFileSync(proposalsPath(root), "utf8");
    expect(text).toContain("holds: 1");
    expect(countProposalRecords(text)).toBe(1);
  });

  /** Mine: kills a count that reads the plural header record as a proposal. */
  test("counts record: proposal sequences and never the plural header of the view", () => {
    const text = ["#!renown/1.1", "", "{<record: proposals", "schema: soverain/stack-sprints-proposals@1", "holds: 2", "^proposals ^generated>}", "", "{<record: proposal", "text: a", "^proposal>}", "", "{<record: proposal", "text: b", "^proposal>}", ""].join("\n");
    expect(countProposalRecords(text)).toBe(2);
    expect(countProposalRecords("#!renown/1.1\n# nothing here\n")).toBe(0);
  });

  /** The CLI seam: the refusal must reach an exit code and the flag must reach the option. */
  test("the CLI exits 3 on the refusal, prints both counts, and writes the shrink only under the flag", () => {
    const root = fixtureRoot();
    writeChains(root);
    const committed = committedProposals(2);
    writeFileSync(proposalsPath(root), committed);
    const cli = (extra: string[]) => Bun.spawnSync([process.execPath, "run", join(import.meta.dir, "cycle.ts"), "--root", root, "--label", "cli", "--only", "probe", ...extra], { stdout: "pipe", stderr: "pipe" });

    const refused = cli([]);
    expect(refused.exitCode).toBe(3);
    expect(refused.stderr.toString()).toContain("holds 2 record(s) and this cycle would write 0");
    expect(readFileSync(proposalsPath(root), "utf8")).toBe(committed);

    const allowed = cli(["--allow-view-shrink"]);
    expect(allowed.exitCode).not.toBe(3);
    expect(allowed.stdout.toString()).toContain("from 2 to 0");
    expect(countProposalRecords(readFileSync(proposalsPath(root), "utf8"))).toBe(0);
  });
});
