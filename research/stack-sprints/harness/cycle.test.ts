import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { FIXTURE_SPINE, fixtureRoot, setProbeValue } from "./chains.test.ts";
import { readChain, writeChains } from "./chains.ts";
import { CARRIED_MARKER, COMMISSIONS_DIR, HALT_FILE, JUDGMENTS_DIR, LOCAL_DIR, REQUESTS_DIR, commissionsIn, findCarry, loadJudgments, openRequests, runCycle, short } from "./cycle.ts";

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
