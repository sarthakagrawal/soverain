import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { posix } from "node:path";

import {
  occurrenceLexeme,
  parseDocument,
  profileForPath,
  type RagId,
  type RenownGraph,
  type SequenceRecord,
} from "@soverain/renown-core";
import {
  desk,
  libraryState,
  snapshotDesk,
  type Library,
} from "@soverain/writ-core";

export type RagQuery =
  | { readonly op: "rag"; readonly name: string }
  | { readonly op: "all" | "any"; readonly terms: readonly RagQuery[] }
  | { readonly op: "not"; readonly term: RagQuery };

export interface RenownReadSelection {
  readonly paths: readonly string[];
  readonly query: RagQuery | null;
}

export interface RenownReadFragment {
  readonly objectId: string;
  readonly path: string;
  readonly blobSha: string;
  readonly startByte: number;
  readonly endByte: number;
  readonly content: string;
  readonly contentSha256: string;
}

export interface RenownReadReceipt {
  readonly schemaVersion: "writ/renown-read@1";
  readonly head: string;
  readonly treeRef: string;
  readonly snapshotDigest: string;
  readonly selectionDigest: string;
  readonly fragments: readonly {
    readonly objectId: string;
    readonly path: string;
    readonly blobSha: string;
    readonly startByte: number;
    readonly endByte: number;
    readonly contentSha256: string;
  }[];
  readonly digest: string;
}

export interface WritRenownIssue {
  readonly code: "WRR001" | "WRR002" | "WRR003" | "WRR004" | "WRR005";
  readonly path: readonly (string | number)[];
  readonly message: string;
}

export type RenownReadOutcome =
  | { readonly ok: true; readonly fragments: readonly RenownReadFragment[]; readonly receipt: RenownReadReceipt }
  | { readonly ok: false; readonly errors: readonly WritRenownIssue[] };

function issue(code: WritRenownIssue["code"], path: readonly (string | number)[], message: string): WritRenownIssue {
  return Object.freeze({ code, path: Object.freeze([...path]), message });
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value !== null && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

function sha256(value: string | Buffer): string {
  return createHash("sha256").update(value).digest("hex");
}

function validPath(path: unknown): path is string {
  return typeof path === "string"
    && path !== ""
    && path.length <= 4096
    && !/[\\\0\r\n]/u.test(path)
    && !posix.isAbsolute(path)
    && posix.normalize(path) === path
    && path.split("/").every((segment) => segment !== "" && segment !== "." && segment !== "..")
    && path.endsWith(".rn");
}

function exactKeys(value: Readonly<Record<string, unknown>>, expected: readonly string[]): boolean {
  const actual = Object.keys(value).sort();
  return actual.length === expected.length && actual.every((key, index) => key === [...expected].sort()[index]);
}

function validQuery(query: unknown, state = { nodes: 0 }, depth = 0): query is RagQuery {
  if (depth > 32 || state.nodes >= 1024 || query === null || typeof query !== "object" || Array.isArray(query)) return false;
  state.nodes += 1;
  const node = query as Readonly<Record<string, unknown>>;
  if (node["op"] === "rag") {
    return exactKeys(node, ["name", "op"])
      && typeof node["name"] === "string"
      && /^[a-z]+(?:[-_](?:[a-z]+|[0-9]+))*$/.test(node["name"]);
  }
  if (node["op"] === "not") return exactKeys(node, ["op", "term"]) && validQuery(node["term"], state, depth + 1);
  if (node["op"] === "all" || node["op"] === "any") {
    const terms = node["terms"];
    return exactKeys(node, ["op", "terms"])
      && Array.isArray(terms)
      && terms.length > 0
      && terms.length <= 64
      && terms.every((term) => validQuery(term, state, depth + 1));
  }
  return false;
}

function readBlob(library: Library, blobSha: string): Buffer | null {
  const env: Record<string, string> = {};
  const path = process.env["PATH"];
  const home = process.env["HOME"];
  if (path !== undefined) env["PATH"] = path;
  if (home !== undefined) env["HOME"] = home;
  const result = spawnSync("git", ["cat-file", "blob", blobSha], {
    cwd: library.root,
    env,
    encoding: null,
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.error !== undefined || result.status !== 0 || !Buffer.isBuffer(result.stdout)) return null;
  return result.stdout;
}

function namesFor(record: SequenceRecord, graph: RenownGraph): ReadonlySet<string> {
  return new Set(record.sequence[2].map((id) => occurrenceLexeme(graph, id as RagId).name as unknown as string));
}

function matches(query: RagQuery, names: ReadonlySet<string>): boolean {
  if (query.op === "rag") return names.has(query.name);
  if (query.op === "not") return !matches(query.term, names);
  if (query.op === "all") return query.terms.every((term) => matches(term, names));
  return query.terms.some((term) => matches(term, names));
}

function decodeStrict(buffer: Buffer): string | null {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  } catch {
    return null;
  }
}

function fragment(
  path: string,
  blobSha: string,
  bytes: Buffer,
  startByte: number,
  endByte: number,
): RenownReadFragment | null {
  const selected = bytes.subarray(startByte, endByte);
  const content = decodeStrict(selected);
  if (content === null) return null;
  const contentSha256 = sha256(selected);
  return Object.freeze({
    objectId: `writ:${blobSha}:${String(startByte)}:${String(endByte)}:${contentSha256}`,
    path,
    blobSha,
    startByte,
    endByte,
    content,
    contentSha256,
  });
}

export function selectRenownRead(library: Library, selection: RenownReadSelection): RenownReadOutcome {
  if (selection === null || typeof selection !== "object" || Array.isArray(selection)
    || !Array.isArray(selection.paths) || selection.paths.length === 0 || selection.paths.length > 256) {
    return { ok: false, errors: [issue("WRR001", ["paths"], "at least one exact .rn path is required")] };
  }
  for (const [index, path] of selection.paths.entries()) {
    if (!validPath(path)) return { ok: false, errors: [issue("WRR001", ["paths", index], "invalid exact .rn path")] };
  }
  const paths = [...new Set(selection.paths as readonly string[])];
  paths.sort();
  if (selection.query !== null && !validQuery(selection.query)) {
    return { ok: false, errors: [issue("WRR002", ["query"], "invalid fixed rag-query AST")] };
  }

  const before = libraryState(library).head;
  if (before === null) return { ok: false, errors: [issue("WRR003", ["head"], "the Writ library has no committed HEAD")] };
  const definition = desk({ name: "renown-read", pattern: "**/*.rn", guidance: "Committed Renown source files selected for a read receipt." });
  const snapshot = snapshotDesk(library, definition);
  if (!snapshot.ok) return { ok: false, errors: snapshot.errors.map((error) => issue("WRR003", error.path, error.message)) };
  const after = libraryState(library).head;
  if (after !== before) return { ok: false, errors: [issue("WRR003", ["head"], "HEAD changed while constructing the Writ snapshot")] };

  const members = new Map(snapshot.snapshot.members.map((member) => [member.path, member]));
  const fragments: RenownReadFragment[] = [];
  for (const [pathIndex, path] of paths.entries()) {
    const member = members.get(path);
    if (member === undefined) return { ok: false, errors: [issue("WRR001", ["paths", pathIndex], `path is not a committed Renown member: ${path}`)] };
    const bytes = readBlob(library, member.blobSha);
    if (bytes === null) return { ok: false, errors: [issue("WRR003", ["paths", pathIndex], `cannot read committed blob ${member.blobSha}`)] };
    const source = decodeStrict(bytes);
    if (source === null || source.charCodeAt(0) === 0xfeff) return { ok: false, errors: [issue("WRR004", ["paths", pathIndex], "Renown reads require strict UTF-8 without BOM")] };

    if (selection.query === null) {
      const whole = fragment(path, member.blobSha, bytes, 0, bytes.length);
      if (whole === null) return { ok: false, errors: [issue("WRR004", ["paths", pathIndex], "committed blob is not strict UTF-8")] };
      fragments.push(whole);
      continue;
    }

    const profile = profileForPath(path);
    if (profile === null) return { ok: false, errors: [issue("WRR004", ["paths", pathIndex], "no Renown parser profile exists for path")] };
    const parsed = parseDocument(source, { documentId: path as never, profile });
    if (!parsed.ok) return { ok: false, errors: [issue("WRR004", ["paths", pathIndex], "committed Renown source does not parse")] };
    const spans = [...parsed.graph.sequences.values()]
      .filter((record) => record.span !== null && !parsed.graph.ragIds.has(record.id as RagId) && matches(selection.query!, namesFor(record, parsed.graph)))
      .map((record) => ({ startByte: record.span!.startByte, endByte: record.span!.endByte }))
      .sort((a, b) => a.startByte - b.startByte || a.endByte - b.endByte);
    for (let index = 1; index < spans.length; index += 1) {
      if (spans[index]!.startByte < spans[index - 1]!.endByte) {
        return { ok: false, errors: [issue("WRR005", ["paths", pathIndex], "rag query selected overlapping or nested sequences")] };
      }
    }
    for (const span of spans) {
      const selected = fragment(path, member.blobSha, bytes, span.startByte, span.endByte);
      if (selected === null) return { ok: false, errors: [issue("WRR004", ["paths", pathIndex], "parser span is not a UTF-8 boundary")] };
      fragments.push(selected);
    }
  }

  const selectionDigest = sha256(canonicalJson({ paths, query: selection.query }));
  const governed = {
    schemaVersion: "writ/renown-read@1" as const,
    head: before,
    treeRef: snapshot.snapshot.treeRef,
    snapshotDigest: snapshot.snapshot.digest,
    selectionDigest,
    fragments: fragments.map(({ objectId, path, blobSha, startByte, endByte, contentSha256 }) => ({ objectId, path, blobSha, startByte, endByte, contentSha256 })),
  };
  const receipt: RenownReadReceipt = Object.freeze({ ...governed, fragments: Object.freeze(governed.fragments), digest: sha256(canonicalJson(governed)) });
  return { ok: true, fragments: Object.freeze(fragments), receipt };
}

export function humanVocabulary(outcome: RenownReadOutcome): readonly string[] {
  if (!outcome.ok) return [];
  const words = new Set<string>();
  for (const fragmentValue of outcome.fragments) {
    const profile = profileForPath(fragmentValue.path);
    if (profile === null) continue;
    const parsed = parseDocument(fragmentValue.content, { documentId: fragmentValue.path as never, profile });
    if (!parsed.ok) continue;
    for (const record of parsed.graph.sequences.values()) {
      if (record.span === null || parsed.graph.ragIds.has(record.id as RagId)) continue;
      const names = namesFor(record, parsed.graph);
      if (names.has("machine-provenance")) continue;
      for (const match of record.sequence[1].normalize("NFC").matchAll(/[\p{L}\p{M}]+(?:[’'][\p{L}\p{M}]+)*/gu)) {
        words.add(match[0]!.toLowerCase());
      }
    }
  }
  return Object.freeze([...words].sort());
}
