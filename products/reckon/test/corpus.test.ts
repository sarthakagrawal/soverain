/**
 * Reckon records are ordinary renown documents, and this file is what keeps
 * that true. If a change here fails, reckon has invented a private format and
 * the whole premise is gone.
 */
import { describe, expect, test } from "bun:test";
import { markdownProfile, parseDocument, type DocumentId } from "@soverain/renown-core";

import { scalarCompletion, serializeTask, type Task } from "../src/model.ts";

function sample(overrides: Partial<Task> = {}): Task {
  return {
    id: "t",
    title: "A task",
    kind: "task",
    created: "2026-08-29",
    due: "2026-09-01",
    completion: scalarCompletion("0.5"),
    rungs: ["0", "0.5", "1"],
    priority: "0.9",
    tags: ["home"],
    body: "Body prose.",
    question: null,
    options: [],
    recommendation: null,
    defaultIfUnanswered: null,
    answer: null,
    ...overrides,
  };
}

function parse(task: Task) {
  return parseDocument(serializeTask(task), {
    documentId: "tasks/t.rn" as DocumentId,
    profile: markdownProfile,
  });
}

describe("a task record parses as renown", () => {
  test("the document parses", () => {
    expect(parse(sample()).ok).toBe(true);
  });

  test("RNL01 is the only diagnostic, and it is a lint, not a failure", () => {
    // The record is deliberately ONE sequence spanning a header block, a blank
    // line and a body, which crosses a Markdown block boundary. The renown
    // README blesses whole-file sequences ("delimiters live above Markdown's
    // block structure"), and `renown check` exits 0 on this. The assertion is
    // here so nobody "fixes" the lint by splitting the record into two
    // sequences, which would break `parseTask`'s single-record rule.
    const outcome = parse(sample());
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.lints.every((l) => l.code === "RNL01")).toBe(true);
  });

  test("a body full of renown delimiters still yields exactly one top-level sequence", () => {
    const outcome = parse(sample({ body: "{< ^tag >} {< nested >}" }));
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    const tops = [...outcome.graph.sequences.values()].filter(
      (r) => r.virtualKind === null && r.sequence[0] === outcome.documentRootId,
    );
    expect(tops).toHaveLength(1);
  });
});

describe("the rags reckon writes are the rags reckon declares", () => {
  test("every written rag is one the registry knows or a free tag", () => {
    const text = serializeTask(sample());
    // Structural rags, exactly as `renown-registry.json` declares them.
    expect(text).toContain("^reckon");
    expect(text).toContain("^completion[0.5](rungs{0,0.5,1})");
    expect(text).toContain("^prio[0.9]");
    expect(text).toContain("^due20697");
    // Free rags ride alongside and are not namespaced away — a project or a
    // person handle from the wider corpus works here unchanged.
    expect(text).toContain("^home");
  });

  test("a decision additionally carries ^decision", () => {
    expect(serializeTask(sample({ kind: "decision" }))).toContain("^decision");
  });
});
