import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { newAssignment, saveAssignment, seedVocabulary, VOCABULARY_SEED } from "../src/assign.ts";
import { fileNote, readRags, stampOf, vocabularyRags } from "../src/note.ts";
import { RunQueue } from "../src/queue.ts";
import { openStore, readTask, saveTask, type Store } from "../src/store.ts";
import { scalarCompletion, type Task } from "../src/model.ts";
import type { Brief, Note, Runner } from "../src/runner.ts";

const TODAY = "2026-08-29";
const roots: string[] = [];

function corpus(): Store {
  const root = mkdtempSync(join(tmpdir(), "reckon-queue-"));
  roots.push(root);
  return openStore(root);
}

afterAll(() => { roots.length = 0; });

function task(overrides: Partial<Task> = {}): Task {
  return {
    id: "buy-a-kettlebell", title: "^buy a kettlebell", kind: "task", created: TODAY,
    due: null, defer: null, after: null, project: "wellness",
    completion: scalarCompletion("0"), rungs: null, priority: null, tags: ["garage"],
    body: "", question: null, options: [], recommendation: null,
    defaultIfUnanswered: null, answer: null, ...overrides,
  };
}

/** A runner that records the brief it was handed and answers with fixed text. */
function spy(answers: (brief: Brief) => string): { runner: Runner; seen: Brief[] } {
  const seen: Brief[] = [];
  return {
    seen,
    runner: {
      name: "llm-cli",
      what: "a test double",
      available: () => Promise.resolve({ ready: true, why: null }),
      run: (brief, forTask) => {
        seen.push(brief);
        const note: Note = {
          runner: "llm-cli", agent: "double", taskId: forTask.id,
          stamp: stampOf(brief.resolvedAt), body: answers(brief), revision: null, exitCode: 0,
        };
        return Promise.resolve([note]);
      },
    },
  };
}

const settled = (): Promise<void> => new Promise((r) => { setTimeout(r, 30); });

describe("a queued run resolves at DISPATCH, never at enqueue", () => {
  /**
   * {<This is the whole reason the queue is sequential. The runners are often
   * building the system they run inside, so run n must read what run n-1 wrote
   * — and a queue that snapshotted its inputs at enqueue would preserve the
   * ordering while destroying the benefit. ^regression ^resolve-at-dispatch>}
   */
  test("a run later in the line sees a brief rewritten while the one ahead ran", async () => {
    const store = corpus();
    saveTask(store, task(), "reckon: open buy-a-kettlebell");
    saveAssignment(store, newAssignment("buy", "kind", "THE FIRST BRIEF", TODAY));

    const seen: string[] = [];
    const runner: Runner = {
      name: "llm-cli", what: "a test double",
      available: () => Promise.resolve({ ready: true, why: null }),
      run: async (brief, forTask) => {
        seen.push(brief.assignment.brief);
        // While this one runs, the brief is rewritten — exactly the case the
        // queue exists for, where run n-1 changes what run n should be told.
        if (seen.length === 1) saveAssignment(store, newAssignment("buy", "kind", "THE SECOND BRIEF", TODAY));
        await new Promise((r) => { setTimeout(r, 5); });
        return [{
          runner: "llm-cli", agent: "double", taskId: forTask.id,
          stamp: `${stampOf(brief.resolvedAt)}-${String(seen.length)}`,
          body: "{<x ^spec>}", revision: null, exitCode: 0,
        }];
      },
    };

    const queue = new RunQueue(store, {}, () => runner);
    queue.enqueue({ runner: "llm-cli", facet: "kind", id: "buy", taskId: "buy-a-kettlebell" });
    queue.enqueue({ runner: "llm-cli", facet: "kind", id: "buy", taskId: "buy-a-kettlebell" });
    await new Promise((r) => { setTimeout(r, 120); });

    expect(seen).toEqual(["THE FIRST BRIEF", "THE SECOND BRIEF"]);
  });

  /**
   * {<`enqueue` is called from a keystroke handler, so it must read nothing.
   * Before this, `pump` ran synchronously up to its first await and resolved
   * the first dispatch's brief inside the call. ^regression ^enqueue-does-no-work>}
   */
  test("enqueue itself resolves nothing", () => {
    const store = corpus();
    saveTask(store, task(), "reckon: open buy-a-kettlebell");
    saveAssignment(store, newAssignment("buy", "kind", "b", TODAY));
    const double = spy(() => "{<x ^spec>}");
    const queue = new RunQueue(store, {}, () => double.runner);
    queue.enqueue({ runner: "llm-cli", facet: "kind", id: "buy", taskId: "buy-a-kettlebell" });
    expect(double.seen).toHaveLength(0);
    expect(queue.depth()).toBe(1);
  });

  test("the vocabulary is resolved at dispatch too", async () => {
    const store = corpus();
    saveTask(store, task(), "reckon: open buy-a-kettlebell");
    saveAssignment(store, newAssignment("buy", "kind", "b", TODAY));
    seedVocabulary(store);
    writeFileSync(join(store.root, "assignments/vocabulary.rn"), `${VOCABULARY_SEED}\n- \`^late-addition\` — added after the enqueue.\n`);

    const double = spy(() => "{<x ^late-addition>}");
    const queue = new RunQueue(store, {}, () => double.runner);
    queue.enqueue({ runner: "llm-cli", facet: "kind", id: "buy", taskId: "buy-a-kettlebell" });
    await settled();

    expect(double.seen[0]?.vocabulary ?? "").toContain("late-addition");
  });
});

describe("the line is per runner, and it is one at a time", () => {
  test("dispatches on one runner run in order, never overlapping", async () => {
    const store = corpus();
    saveTask(store, task(), "reckon: open buy-a-kettlebell");
    saveAssignment(store, newAssignment("buy", "kind", "b", TODAY));

    const order: string[] = [];
    let inFlight = 0;
    let overlapped = false;
    const runner: Runner = {
      name: "llm-cli", what: "a test double",
      available: () => Promise.resolve({ ready: true, why: null }),
      run: async (brief, forTask) => {
        inFlight += 1;
        if (inFlight > 1) overlapped = true;
        await new Promise((r) => { setTimeout(r, 5); });
        inFlight -= 1;
        order.push(brief.assignment.id);
        return [{
          runner: "llm-cli", agent: "double", taskId: forTask.id,
          stamp: `${stampOf(brief.resolvedAt)}-${String(order.length)}`,
          body: "{<x ^spec>}", revision: null, exitCode: 0,
        }];
      },
    };

    const queue = new RunQueue(store, {}, () => runner);
    for (let i = 0; i < 3; i += 1) {
      queue.enqueue({ runner: "llm-cli", facet: "kind", id: "buy", taskId: "buy-a-kettlebell" });
    }
    expect(queue.depth()).toBeGreaterThan(1);
    await new Promise((r) => { setTimeout(r, 120); });

    expect(order).toHaveLength(3);
    expect(overlapped).toBe(false);
    expect(queue.depth()).toBe(0);
  });

  test("a run that fails is reported, not swallowed", async () => {
    const store = corpus();
    saveTask(store, task(), "reckon: open buy-a-kettlebell");
    // No assignment written, so resolveBrief cannot find a brief.
    const outcomes: string[] = [];
    const queue = new RunQueue(store, { onDone: (o) => { outcomes.push(o.failed ?? "ok"); } });
    queue.enqueue({ runner: "llm-cli", facet: "kind", id: "nothing", taskId: "buy-a-kettlebell" });
    await settled();
    expect(outcomes).toHaveLength(1);
    expect(outcomes[0]).toContain("no brief");
  });
});

describe("what a note carries into the corpus", () => {
  test("it inherits the task's project and contexts, so one query finds both", () => {
    const store = corpus();
    const subject = task();
    saveTask(store, subject, "reckon: open buy-a-kettlebell");
    const note: Note = {
      runner: "llm-cli", agent: "double", taskId: subject.id, stamp: "2026-08-29T10-00-00Z",
      body: "{<a claim ^regret>}", revision: null, exitCode: 0,
    };
    const filing = fileNote(store, note, subject, VOCABULARY_SEED);
    const written = readFileSync(join(store.root, filing.path), "utf8");
    expect(written).toContain("^project(wellness)");
    expect(written).toContain("^garage");
    expect(written).toContain("agent: double");
    expect(written).toContain("runner: llm-cli");
    expect(filing.quarantined).toBeNull();
  });

  /**
   * {<Nothing unparseable enters the corpus as if it were renown, and the bytes
   * are never thrown away. ^regression ^parse-before-you-file>}
   */
  test("output that is not renown is quarantined, and the raw bytes are kept", () => {
    const store = corpus();
    const subject = task();
    saveTask(store, subject, "reckon: open buy-a-kettlebell");
    const note: Note = {
      runner: "llm-cli", agent: "double", taskId: subject.id, stamp: "2026-08-29T11-00-00Z",
      body: "here is an unclosed sequence {< and nothing else", revision: null, exitCode: 0,
    };
    const filing = fileNote(store, note, subject, VOCABULARY_SEED);
    expect(filing.quarantined).not.toBeNull();
    const written = readFileSync(join(store.root, filing.path), "utf8");
    expect(written).toContain("^quarantined");
    const raw = readFileSync(join(store.root, filing.path.replace(/\.rn$/, ".raw")), "utf8");
    expect(raw).toBe(note.body);
  });

  /**
   * {<A novel rag is KEPT and flagged, never dropped: it is the signal that the
   * vocabulary needs a word. ^regression ^check-do-not-constrain>}
   */
  test("a rag the vocabulary does not name is kept and marked novel", () => {
    const reading = readRags("{<a claim ^regret>} {<another ^kettlebell-specific>}", VOCABULARY_SEED);
    expect(reading.used).toContain("regret");
    expect(reading.used).toContain("kettlebell-specific");
    expect(reading.novel).toEqual(["kettlebell-specific"]);
  });

  test("the vocabulary's own rags are read off the document, not hardcoded", () => {
    const rags = vocabularyRags(VOCABULARY_SEED);
    expect(rags).toContain("purchase-type");
    expect(rags).toContain("cost-saving");
    expect(vocabularyRags(null)).toEqual([]);
  });
});
