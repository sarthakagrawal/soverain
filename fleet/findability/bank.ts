import { createHash } from "node:crypto";
import { readFileSync, realpathSync, statSync } from "node:fs";
import { isAbsolute, posix, relative, resolve } from "node:path";

export const FINDABILITY_KINDS = ["entry", "law", "tool", "status", "history", "decision"] as const;

export type FindabilityKind = (typeof FINDABILITY_KINDS)[number];

export interface FindabilityItem {
  readonly id: string;
  readonly question: string;
  readonly answerPath: string;
  readonly answerAnchor: string;
  readonly whyItMatters: string;
  readonly kind: FindabilityKind;
}

export interface BankVerification {
  readonly items: number;
  readonly paths: number;
  readonly anchors: number;
  readonly byKind: Readonly<Record<FindabilityKind, number>>;
}

const REQUIRED_FIELDS = ["id", "question", "answer-path", "answer-anchor", "why-it-matters", "kind"] as const;

function fail(message: string, file: string, line: number): never {
  throw new Error(`${file}:${line}: ${message}`);
}

function recordBodies(source: string): Array<{ readonly body: string; readonly line: number }> {
  const records: Array<{ body: string; line: number }> = [];
  let cursor = 0;
  while (true) {
    const start = source.indexOf("{<", cursor);
    if (start < 0) return records;
    const end = source.indexOf(">}", start + 2);
    if (end < 0) throw new Error(`unclosed sequence at line ${source.slice(0, start).split("\n").length}`);
    records.push({ body: source.slice(start + 2, end), line: source.slice(0, start).split("\n").length });
    cursor = end + 2;
  }
}

function fieldsOf(body: string): ReadonlyMap<string, string> {
  const fields = new Map<string, string>();
  for (const raw of body.split("\n")) {
    const line = raw.trim();
    if (line.length === 0 || line.startsWith("^")) continue;
    const colon = line.indexOf(":");
    if (colon < 0) continue;
    const key = line.slice(0, colon).trim();
    const value = line.slice(colon + 1).trim();
    if (fields.has(key)) throw new Error(`duplicate field '${key}'`);
    fields.set(key, value);
  }
  return fields;
}

function relativeAnswerPath(value: string, file: string, line: number): string {
  if (value.length === 0) fail("answer-path is empty", file, line);
  if (isAbsolute(value) || value.includes("\\")) fail("answer-path must be repository-relative with forward slashes", file, line);
  const normalized = posix.normalize(value);
  if (normalized !== value || normalized === "." || normalized.startsWith("../")) {
    fail("answer-path must be a normalized repository-relative file path", file, line);
  }
  return value;
}

export function parseBank(source: string, file = "<memory>"): FindabilityItem[] {
  if (!source.startsWith("#!renown/1.1\n")) throw new Error(`${file}:1: bank must begin with #!renown/1.1`);
  const items: FindabilityItem[] = [];
  const ids = new Set<string>();
  const questions = new Set<string>();
  for (const record of recordBodies(source)) {
    let fields: ReadonlyMap<string, string>;
    try {
      fields = fieldsOf(record.body);
    } catch (error) {
      fail(error instanceof Error ? error.message : String(error), file, record.line);
    }
    if (fields.get("record") !== "findability-item") continue;
    const actual = [...fields.keys()].filter((key) => key !== "record");
    for (const field of REQUIRED_FIELDS) {
      if (!fields.has(field)) fail(`missing field '${field}'`, file, record.line);
    }
    for (const field of actual) {
      if (!(REQUIRED_FIELDS as readonly string[]).includes(field)) fail(`unknown field '${field}'`, file, record.line);
    }
    const id = fields.get("id")!;
    const question = fields.get("question")!;
    const answerPath = relativeAnswerPath(fields.get("answer-path")!, file, record.line);
    const answerAnchor = fields.get("answer-anchor")!;
    const whyItMatters = fields.get("why-it-matters")!;
    const kind = fields.get("kind")!;
    if (!/^[a-z][a-z0-9-]*$/.test(id)) fail(`invalid id '${id}'`, file, record.line);
    if (ids.has(id)) fail(`duplicate id '${id}'`, file, record.line);
    if (question.length === 0) fail("question is empty", file, record.line);
    if (questions.has(question)) fail("duplicate question", file, record.line);
    if (answerAnchor.length === 0) fail("answer-anchor is empty", file, record.line);
    if (whyItMatters.length === 0) fail("why-it-matters is empty", file, record.line);
    if (!(FINDABILITY_KINDS as readonly string[]).includes(kind)) fail(`invalid kind '${kind}'`, file, record.line);
    ids.add(id);
    questions.add(question);
    items.push({ id, question, answerPath, answerAnchor, whyItMatters, kind: kind as FindabilityKind });
  }
  if (items.length === 0) throw new Error(`${file}: no record: findability-item sequences found`);
  return items;
}

export function loadBank(path: string): { readonly source: string; readonly digest: string; readonly items: readonly FindabilityItem[] } {
  const source = readFileSync(path, "utf8");
  return { source, digest: createHash("sha256").update(source).digest("hex"), items: parseBank(source, path) };
}

function inside(root: string, candidate: string): boolean {
  const rel = relative(root, candidate);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

export function verifyBankGroundTruth(items: readonly FindabilityItem[], worktree: string): BankVerification {
  const root = realpathSync(worktree);
  const errors: string[] = [];
  let paths = 0;
  let anchors = 0;
  const byKind = Object.fromEntries(FINDABILITY_KINDS.map((kind) => [kind, 0])) as Record<FindabilityKind, number>;
  for (const item of items) {
    byKind[item.kind] += 1;
    const candidate = resolve(root, item.answerPath);
    try {
      const actual = realpathSync(candidate);
      if (!inside(root, actual)) {
        errors.push(`${item.id}: answer-path resolves outside the worktree`);
        continue;
      }
      if (!statSync(actual).isFile()) {
        errors.push(`${item.id}: answer-path is not a file: ${item.answerPath}`);
        continue;
      }
      paths += 1;
      if (!readFileSync(actual, "utf8").includes(item.answerAnchor)) {
        errors.push(`${item.id}: answer-anchor is absent from ${item.answerPath}`);
        continue;
      }
      anchors += 1;
    } catch {
      errors.push(`${item.id}: answer-path does not exist: ${item.answerPath}`);
    }
  }
  if (errors.length > 0) throw new Error(errors.join("\n"));
  return { items: items.length, paths, anchors, byKind };
}
