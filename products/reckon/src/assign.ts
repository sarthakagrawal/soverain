/**
 * `@soverain/reckon` — the assignment document: what should be worked out for
 * a kind, a context, or a project.
 *
 * {<The prompt IS the document, in renown, with rags — not a JSON field
 * holding a string. Reckon's own configuration is held to the rule it holds
 * everything else to, and the payoff is concrete: the brief is searchable by
 * the same corpus query as everything the brief will produce. `renown query
 * '^buy'` reaches the task, the brief, and every note ever written against it.
 * ^invariant ^prompts-are-renown>}
 *
 * {<`kind/`, `context/` and `project/` are read by ONE loader, resolve through
 * ONE runner registry, and are covered by the same tests. Nothing in the TUI
 * creates, shows or fires the last two: the only thing gating them is that the
 * `assign` mode is entered for kinds and not for the other two, which is one
 * condition in one place in `repl.ts`. Built dark is not built later — an
 * infrastructure that has never been exercised on its second case is an
 * infrastructure that will not work on it. ^scope ^built-dark>}
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import {
  markdownProfile,
  parseDocument,
  writtenTags,
  type DocumentId,
  type RenownGraph,
  type SequenceId,
} from "@soverain/renown-core";

import { ReckonError, escapeProse, unescapeProse } from "./model.js";
import { DEFAULT_AGENTS, DEFAULT_RUNNER, type Brief } from "./runner.js";
import { assignSubject } from "./subject.js";
import { commitFile, readTask, type SaveOutcome, type Store } from "./store.js";

export const ASSIGNMENTS_DIR = "assignments";
export const VOCABULARY_PATH = `${ASSIGNMENTS_DIR}/vocabulary.rn`;
export const ASSIGNMENT_SCHEMA = "soverain/reckon-assignment@1";

/**
 * {<Three facets, and they are DIRECTORIES rather than a field on one flat
 * namespace, because `buy` the kind and `buy` the project are different
 * assignable things that may both exist and must not collide. A directory per
 * facet also makes the built-dark half visible on disk: `ls assignments/` says
 * exactly which of the three anything has ever been written for.
 * ^decision ^a-facet-is-a-directory>}
 */
export type Facet = "kind" | "context" | "project";

export const FACETS: readonly Facet[] = ["kind", "context", "project"];

export interface Assignment {
  /** The assignable name — the kind, context or project this brief is for. */
  readonly id: string;
  readonly facet: Facet;
  /**
   * The transport that does the work. `runner:`, never `model:` — see
   * `^the-assignee-is-pluggable` in `src/runner.ts`.
   */
  readonly runner: string;
  /** The assignees the runner dispatches to — for `llm-cli`, the models. */
  readonly agents: readonly string[];
  readonly created: string;
  /** What should be worked out. The answer to the question the caret asked. */
  readonly brief: string;
  /** Standing instructions carried alongside the brief, each its own sequence. */
  readonly instructions: readonly string[];
}

/**
 * {<Every brief ships with the same standing instruction, written into the
 * document rather than concatenated at dispatch. A prompt assembled from
 * fragments at run time is a prompt nobody can read before it runs; a document
 * that holds its whole self can be opened, edited and versioned like anything
 * else in the corpus, which is the only way "the prompt is a record" means
 * anything. ^decision ^the-document-holds-its-whole-self>}
 */
export const RAG_YOUR_OUTPUT =
  "Rag every claim you make, so the answer is searchable beside the task that "
  + "asked for it. Use the vocabulary where it fits; add a rag where none does, "
  + "and say that you did.";

/** A new assignment, with the defaults the registry supplies. */
export function newAssignment(
  id: string,
  facet: Facet,
  brief: string,
  created: string,
): Assignment {
  return {
    id,
    facet,
    runner: DEFAULT_RUNNER,
    agents: [...DEFAULT_AGENTS],
    created,
    brief: brief.trim(),
    instructions: [RAG_YOUR_OUTPUT],
  };
}

/** `assignments/kind/buy.rn`, repo-relative and slash-separated. */
export function assignmentRelativePath(facet: Facet, id: string): string {
  return `${ASSIGNMENTS_DIR}/${facet}/${id}.rn`;
}

export function assignmentPath(store: Store, facet: Facet, id: string): string {
  return join(store.root, ASSIGNMENTS_DIR, facet, `${id}.rn`);
}

// ─── serialize ───────────────────────────────────────────────────────────────

function headerLine(key: string, value: string): string {
  return `${key}: ${escapeProse(value)}\n`;
}

/**
 * {<The brief and each instruction are their OWN sequences, ragged, rather than
 * prose inside the record sequence. A rag on a sequence is how renown says
 * "this span is a brief"; prose in the record would make the whole document one
 * undifferentiated blob that a query could only match as a document. The shape
 * is what lets `^brief` be a thing you can ask for. ^decision ^a-brief-is-a-sequence>}
 */
export function serializeAssignment(assignment: Assignment): string {
  let header = "";
  header += headerLine("record", "assignment");
  header += headerLine("schema", ASSIGNMENT_SCHEMA);
  header += headerLine("id", assignment.id);
  header += headerLine("facet", assignment.facet);
  header += headerLine("runner", assignment.runner);
  if (assignment.agents.length > 0) header += headerLine("agents", assignment.agents.join(", "));
  header += headerLine("created", assignment.created);

  const tag = `^${assignment.facet}(${assignment.id})`;
  const parts = [`{<${header}\n^assignment ${tag}>}`];
  parts.push(`{<${escapeProse(assignment.brief.trim())}\n^brief ${tag}>}`);
  for (const instruction of assignment.instructions) {
    if (instruction.trim() === "") continue;
    parts.push(`{<${escapeProse(instruction.trim())}\n^instruction ^rag-your-output>}`);
  }
  return `${parts.join("\n\n")}\n`;
}

// ─── parse ───────────────────────────────────────────────────────────────────

/** Every depth-1 sequence of the document, in source order. */
function topLevelSequences(graph: RenownGraph, documentRootId: SequenceId): readonly SequenceId[] {
  const tops: SequenceId[] = [];
  for (const [id, record] of graph.sequences) {
    if (record.virtualKind === null && record.sequence[0] === documentRootId) tops.push(id);
  }
  return tops;
}

function ragNames(graph: RenownGraph, seqId: SequenceId): readonly string[] {
  return [...writtenTags(graph, seqId)].map((pair) => pair.name);
}

function isFacet(word: string): word is Facet {
  return (FACETS as readonly string[]).includes(word);
}

export function parseAssignment(path: string, source: string): Assignment {
  const outcome = parseDocument(source, { documentId: path as DocumentId, profile: markdownProfile });
  if (!outcome.ok) {
    const first = outcome.diagnostics[0];
    throw new ReckonError(
      "RK005",
      `${path} does not parse as renown${first === undefined ? "" : `: ${first.code} ${first.message}`}`,
    );
  }
  const graph = outcome.graph;

  let header: Map<string, string> | null = null;
  let brief = "";
  const instructions: string[] = [];

  for (const seqId of topLevelSequences(graph, outcome.documentRootId)) {
    const record = graph.sequences.get(seqId);
    if (record === undefined) continue;
    const text = record.sequence[1];
    const names = ragNames(graph, seqId);
    if (names.includes("assignment")) {
      const read = new Map<string, string>();
      for (const line of text.split("\n")) {
        const colon = line.indexOf(":");
        if (line.trim() === "" || colon === -1) continue;
        read.set(line.slice(0, colon).trim(), unescapeProse(line.slice(colon + 1).trim()));
      }
      header = read;
      continue;
    }
    if (names.includes("brief")) {
      brief = unescapeProse(text.trim());
      continue;
    }
    if (names.includes("instruction")) instructions.push(unescapeProse(text.trim()));
  }

  if (header === null) {
    throw new ReckonError("RK005", `${path} holds no \`^assignment\` record sequence`);
  }
  const required = (key: string): string => {
    const value = header?.get(key);
    if (value === undefined || value === "") {
      throw new ReckonError("RK005", `${path} has no \`${key}:\` line`);
    }
    return value;
  };
  const facet = required("facet");
  if (!isFacet(facet)) {
    throw new ReckonError("RK005", `${path}: \`${facet}\` is not a facet — ${FACETS.join(", ")}`);
  }
  const agents = header.get("agents") ?? "";

  return {
    id: required("id"),
    facet,
    // {<`runner:` is REQUIRED and has no fallback to a model name. A document
    // that does not say who the work is assigned to is a document reckon
    // refuses to guess about, because the guess would be `llm-cli` every time
    // and the whole point of §3 is that a caret does not mean an LLM ran.
    // ^invariant ^a-brief-names-its-runner>}
    runner: required("runner"),
    agents: agents.split(",").map((a) => a.trim()).filter((a) => a !== ""),
    created: required("created"),
    brief,
    instructions,
  };
}

// ─── the store side ──────────────────────────────────────────────────────────

/**
 * {<The rag vocabulary is a DOCUMENT, not a constant in this file, because a
 * vocabulary the agent is merely told is a vocabulary that drifts. It is
 * loaded, injected into every brief, and then CHECKED against what came back —
 * see `src/note.ts`. Its seed lives here only so a fresh corpus has one; from
 * the first edit onward the file on disk is the authority.
 * ^decision ^the-vocabulary-is-a-document>}
 */
export const VOCABULARY_SEED = `{<record: vocabulary
schema: soverain/reckon-vocabulary@1
subject: the rags an assigned agent is asked to use, so that what it writes is
  findable by the same corpus query as everything else
^vocabulary ^reckon>}

{<Rag every claim you make. A rag is \`^name\` written inline in the sentence it
describes. Use these where they fit, and INVENT one where none does — a novel
rag is a signal that this list needs a word, not an error. ^instruction>}

- \`^purchase-type\` — a way of buying: new, used, rental, subscription, build.
- \`^cost\` — a price, a range, or what a tier buys over the one below it.
- \`^tradeoff\` — a thing gained against a thing given up, both named.
- \`^regret\` — what people who did this wish they had known.
- \`^prerequisite\` — what must be true or owned before this is possible.
- \`^opens-up\` — what becomes possible afterwards that is not possible now.
- \`^biohacking\` — a protocol or intervention aimed at the body's performance.
- \`^cost-saving\` — a way to spend less for the same or a better outcome.
- \`^vendor\` — a named supplier, shop or service.
- \`^risk\` — a way this goes wrong, with the condition that triggers it.
- \`^spec\` — a measurable property: a weight, a size, a material, a rating.
- \`^alternative\` — a different way to reach the same end.

{<Structure the answer as renown sequences — \`{< … ^rag>}\` — one per claim, so
each claim carries its own rags rather than a block carrying a list of them.
^instruction ^one-claim-one-sequence>}
`;

export function vocabularyPath(store: Store): string {
  return join(store.root, VOCABULARY_PATH);
}

export function readVocabulary(store: Store): string | null {
  const path = vocabularyPath(store);
  return existsSync(path) ? readFileSync(path, "utf8") : null;
}

/** Write the seed vocabulary if the corpus has none. Idempotent. */
export function seedVocabulary(store: Store): SaveOutcome | null {
  if (readVocabulary(store) !== null) return null;
  mkdirSync(join(store.root, ASSIGNMENTS_DIR), { recursive: true });
  writeFileSync(vocabularyPath(store), VOCABULARY_SEED, "utf8");
  return commitFile(store, vocabularyPath(store), "reckon: seed the rag vocabulary");
}

export function hasAssignment(store: Store, facet: Facet, id: string): boolean {
  return existsSync(assignmentPath(store, facet, id));
}

export function readAssignment(store: Store, facet: Facet, id: string): Assignment | null {
  const path = assignmentPath(store, facet, id);
  if (!existsSync(path)) return null;
  return parseAssignment(assignmentRelativePath(facet, id), readFileSync(path, "utf8"));
}

export function listAssignments(store: Store, facet: Facet): readonly string[] {
  const dir = join(store.root, ASSIGNMENTS_DIR, facet);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith(".rn"))
    .map((name) => name.slice(0, -3))
    .sort();
}

/**
 * {<Writing an assignment takes a Writ version, exactly as opening a task
 * does. The brief is the standing instruction every future run of that kind
 * will be given, so "when did this prompt change" is a question somebody will
 * ask the moment two runs of one brief disagree — and it is only answerable if
 * the prompt has a history. ^invariant ^a-brief-is-versioned>}
 */
export function saveAssignment(store: Store, assignment: Assignment): SaveOutcome {
  const path = assignmentPath(store, assignment.facet, assignment.id);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, serializeAssignment(assignment), "utf8");
  return commitFile(store, path, assignSubject(assignment.facet, assignment.id), {
    reckon: `${assignment.facet}/${assignment.id}`,
  });
}

/**
 * Which of these names has no brief behind it yet — the ones a front end would
 * have to ask about. Facet-agnostic on purpose: the TUI passes `"kind"` and
 * nothing else, and that single argument is the whole of §2.6's gate.
 */
export function unassigned(store: Store, facet: Facet, ids: readonly string[]): readonly string[] {
  return ids.filter((id) => !hasAssignment(store, facet, id));
}

// ─── dispatch ────────────────────────────────────────────────────────────────

/**
 * What a queued run holds: enough to RESOLVE a brief later, and never the
 * brief itself.
 *
 * {<This type is the seam the queue attaches to, and its poverty is the point.
 * A run that carried its `Brief` would have snapshotted the assignment, the
 * vocabulary and the corpus at the moment it was enqueued; because it carries
 * four names instead, run n reads what runs 1..n-1 wrote. The queue itself is
 * Phase C — this is the shape it must have when it arrives.
 * ^invariant ^resolve-at-dispatch>}
 */
export interface Dispatch {
  readonly runner: string;
  readonly facet: Facet;
  /** The assignable name whose brief this run answers. */
  readonly id: string;
  readonly taskId: string;
}

/**
 * Read a dispatch's brief FROM DISK, now. Called at dispatch, never at
 * enqueue; `revision` records what the corpus stood at when it was called.
 */
export function resolveBrief(store: Store, dispatch: Dispatch, at: string, revision: string | null = null): Brief {
  const assignment = readAssignment(store, dispatch.facet, dispatch.id);
  if (assignment === null) {
    throw new ReckonError(
      "RK005",
      `no brief for ${dispatch.facet} \`${dispatch.id}\` — ${assignmentRelativePath(dispatch.facet, dispatch.id)} does not exist`,
    );
  }
  return {
    assignment,
    task: readTask(store, dispatch.taskId),
    // Resolved at dispatch like everything else, so a rag added to the
    // vocabulary reaches the very next run rather than the next session.
    vocabulary: readVocabulary(store),
    revision,
    resolvedAt: at,
  };
}
