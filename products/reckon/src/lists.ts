/**
 * `@soverain/reckon` — a saved list: a named, fixed snapshot of task ids,
 * staged by hand in the REPL (`A` in list mode) and filed away under `S`.
 *
 * {<A saved list remembers the IDS, not a rule that would re-select them. It is
 * the record of a deliberate, one-at-a-time pick across however many views the
 * picking took — a batch, not a query. Re-deriving it from shared rags would
 * silently grow or shrink the moment a task's tags changed, which is exactly
 * the kind of quiet drift `^saved-lists-are-snapshots` exists to rule out.
 * ^decision ^saved-lists-are-snapshots>}
 *
 * Persisted the same way an assignment is (`./assign.ts`): a renown document,
 * written and then versioned through Writ — see `^one-way-to-take-a-version`
 * in `./store.ts`.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import {
  markdownProfile,
  parseDocument,
  writtenTags,
  type DocumentId,
  type RenownGraph,
  type SequenceId,
} from "@soverain/renown-core";

import type { Facet } from "./filters.js";
import { ReckonError, escapeProse, unescapeProse } from "./model.js";
import { saveListSubject } from "./subject.js";
import { commitFile, type SaveOutcome, type Store } from "./store.js";

export const LISTS_DIR = "saved-lists";
export const SAVED_LIST_SCHEMA = "soverain/reckon-saved-list@1";

export interface SavedList {
  readonly name: string;
  readonly created: string;
  /** The exact task ids staged at the moment this was saved. */
  readonly ids: readonly string[];
}

export function newSavedList(name: string, ids: readonly string[], created: string): SavedList {
  return { name, created, ids: [...ids] };
}

/** `saved-lists/grocery-run.rn`, repo-relative and slash-separated. */
export function listRelativePath(name: string): string {
  return `${LISTS_DIR}/${name}.rn`;
}

export function listPath(store: Store, name: string): string {
  return join(store.root, LISTS_DIR, `${name}.rn`);
}

// ─── serialize ───────────────────────────────────────────────────────────────

function headerLine(key: string, value: string): string {
  return `${key}: ${escapeProse(value)}\n`;
}

export function serializeSavedList(list: SavedList): string {
  let header = "";
  header += headerLine("record", "saved-list");
  header += headerLine("schema", SAVED_LIST_SCHEMA);
  header += headerLine("name", list.name);
  header += headerLine("created", list.created);
  header += headerLine("ids", list.ids.join(", "));
  return `{<${header}\n^saved-list ^list(${list.name})>}\n`;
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

export function parseSavedList(path: string, source: string): SavedList {
  const outcome = parseDocument(source, { documentId: path as DocumentId, profile: markdownProfile });
  if (!outcome.ok) {
    const first = outcome.diagnostics[0];
    throw new ReckonError(
      "RK006",
      `${path} does not parse as renown${first === undefined ? "" : `: ${first.code} ${first.message}`}`,
    );
  }
  const graph = outcome.graph;

  let header: Map<string, string> | null = null;
  for (const seqId of topLevelSequences(graph, outcome.documentRootId)) {
    const record = graph.sequences.get(seqId);
    if (record === undefined) continue;
    if (!ragNames(graph, seqId).includes("saved-list")) continue;
    const read = new Map<string, string>();
    for (const line of record.sequence[1].split("\n")) {
      const colon = line.indexOf(":");
      if (line.trim() === "" || colon === -1) continue;
      read.set(line.slice(0, colon).trim(), unescapeProse(line.slice(colon + 1).trim()));
    }
    header = read;
    break;
  }

  if (header === null) throw new ReckonError("RK006", `${path} holds no \`^saved-list\` record sequence`);
  const required = (key: string): string => {
    const value = header?.get(key);
    if (value === undefined || value === "") throw new ReckonError("RK006", `${path} has no \`${key}:\` line`);
    return value;
  };

  const idsField = header.get("ids") ?? "";
  return {
    name: required("name"),
    created: required("created"),
    ids: idsField.split(",").map((id) => id.trim()).filter((id) => id !== ""),
  };
}

// ─── the store side ──────────────────────────────────────────────────────────

export function hasSavedList(store: Store, name: string): boolean {
  return existsSync(listPath(store, name));
}

export function readSavedList(store: Store, name: string): SavedList | null {
  const path = listPath(store, name);
  if (!existsSync(path)) return null;
  return parseSavedList(listRelativePath(name), readFileSync(path, "utf8"));
}

export function listAllSavedLists(store: Store): readonly SavedList[] {
  const dir = join(store.root, LISTS_DIR);
  if (!existsSync(dir)) return [];
  const names = readdirSync(dir).filter((name) => name.endsWith(".rn")).map((name) => name.slice(0, -3)).sort();
  const lists: SavedList[] = [];
  for (const name of names) {
    const list = readSavedList(store, name);
    if (list !== null) lists.push(list);
  }
  return lists;
}

/**
 * Write the list and take a Writ version of it — the same shape as
 * `saveAssignment` (`./assign.ts`). Refuses to overwrite an existing name;
 * the caller (the REPL's naming prompt) is expected to have already checked
 * `hasSavedList` and offered the person a chance to pick a different one
 * rather than silently losing whatever the old list held.
 */
export function saveSavedList(store: Store, list: SavedList): SaveOutcome {
  if (hasSavedList(store, list.name)) {
    throw new ReckonError("RK006", `a saved list named \`${list.name}\` already exists`);
  }
  const path = listPath(store, list.name);
  mkdirSync(join(store.root, LISTS_DIR), { recursive: true });
  writeFileSync(path, serializeSavedList(list), "utf8");
  return commitFile(store, path, saveListSubject(list.name, list.ids.length), { reckon: `list/${list.name}` });
}

// ─── the filter facet ────────────────────────────────────────────────────────

/**
 * {<A saved list narrows by ID MEMBERSHIP, the one thing every other facet in
 * `./filters.ts` deliberately avoids — they narrow by a property a task
 * carries. This is the exception because a saved list is not a property
 * either; it is a pick, and `Filter.ids` exists for exactly this.
 * ^decision ^one-facet-narrows-by-identity>}
 *
 * {<Takes the array BY REFERENCE and reads it lazily, in `offer`/`narrow`, so
 * a caller can keep pushing newly saved lists onto the same array after the
 * facet is registered and have them show up in the very next menu build —
 * `registerFacet` only runs once, at REPL startup. ^decision ^offer-reads-live>}
 */
export function savedListFacet(lists: readonly SavedList[]): Facet {
  return {
    group: "saved",
    cardinality: "one",
    fallback: null,
    offer: () => lists.map((list) => ({ key: list.name, label: list.name })),
    narrow: (key, into) => ({ ...into, ids: lists.find((list) => list.name === key)?.ids ?? [] }),
    counts: true,
    say: (key) => `saved:${key}`,
    // Membership in a hand-picked batch is not a property a new task can
    // carry. See `^imprint-or-say-you-cannot` in `./filters.ts`.
    imprint: null,
  };
}
