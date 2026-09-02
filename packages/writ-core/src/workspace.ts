import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { contentIdOf, desk as versionDesk, ruleIdOf, writing, type ContentId, type DeskId, type RuleId, type VersionId } from "@soverain/version-core";
import { matchGlobV1 } from "@soverain/soverain-kernel";
import { appendRecord, readRecords } from "./record.js";
import type { Shelf } from "./shelf.js";
import { canonicalJson } from "./json.js";

export interface TrackConfigurationRule {
  readonly pattern: string;
  readonly effect: "track" | "ignore";
}

export interface TrackedDesk {
  readonly schema: "writ/track@1";
  readonly root: string;
  readonly name: string;
  readonly ruleId: RuleId;
  readonly trackedAt: string;
}

export interface DefinedDesk {
  readonly schema: "writ/desk@1";
  readonly name: string;
  readonly ruleId: RuleId;
  readonly rule: unknown;
  readonly definedAt: string;
}

export interface KeptFile {
  readonly path: string;
  readonly contentId: ContentId;
  readonly versionId: VersionId;
  readonly executable: boolean;
}

export interface KeepReceipt {
  readonly schema: "writ/keep@1";
  readonly root: string;
  readonly name: string;
  readonly ruleId: RuleId;
  readonly deskId: DeskId;
  readonly antecedent: DeskId | null;
  readonly files: readonly KeptFile[];
  readonly message: string | null;
  readonly keptAt: string;
}

export interface KeepResult {
  readonly changed: boolean;
  readonly deskId: DeskId;
  readonly receipt: KeepReceipt | null;
}

export interface CapturedWriting {
  readonly path: string;
  readonly bytes: Uint8Array;
  readonly executable: boolean;
}

export interface WorkingChange {
  readonly path: string;
  readonly kind: "added" | "modified" | "removed" | "mode";
  readonly versionId: VersionId | null;
}

export interface NowResult {
  readonly desk: TrackedDesk;
  readonly head: DeskId | null;
  readonly files: readonly KeptFile[];
  readonly unkept: readonly WorkingChange[];
}

export interface FileDelta {
  readonly path: string;
  readonly before: VersionId | null;
  readonly after: VersionId | null;
  readonly kind: "added" | "modified" | "removed" | "mode";
}

export interface WritingHistoryEntry extends KeptFile {
  readonly deskId: DeskId;
  readonly keptAt: string;
  readonly message: string | null;
}

interface ConfigReceipt {
  readonly schema: "writ/config-track@1";
  readonly ruleId: RuleId;
  readonly rules: readonly TrackConfigurationRule[];
  readonly configuredAt: string;
}

function recordValues(shelf: Shelf): readonly unknown[] {
  return readRecords<unknown>(shelf).map((entry) => entry.value);
}

function tracks(shelf: Shelf): readonly TrackedDesk[] {
  return recordValues(shelf).flatMap((value): TrackedDesk[] => {
    const candidate = value as Partial<TrackedDesk>;
    return candidate.schema === "writ/track@1" ? [candidate as TrackedDesk] : [];
  });
}

function keeps(shelf: Shelf, rule?: RuleId): readonly KeepReceipt[] {
  return recordValues(shelf).flatMap((value): KeepReceipt[] => {
    const candidate = value as Partial<KeepReceipt>;
    if (candidate.schema !== "writ/keep@1") return [];
    if (rule !== undefined && candidate.ruleId !== rule) return [];
    return [candidate as KeepReceipt];
  });
}

function configurations(shelf: Shelf, rule: RuleId): readonly ConfigReceipt[] {
  return recordValues(shelf).flatMap((value): ConfigReceipt[] => {
    const candidate = value as Partial<ConfigReceipt>;
    return candidate.schema === "writ/config-track@1" && candidate.ruleId === rule ? [candidate as ConfigReceipt] : [];
  });
}

function normalizedRoot(path: string): string {
  const root = resolve(path);
  if (!existsSync(root)) throw new Error(`tracked path does not exist: ${root}`);
  const stats = lstatSync(root);
  if (!stats.isDirectory() || stats.isSymbolicLink()) throw new Error(`tracked path is not a real directory: ${root}`);
  return realpathSync(root);
}

function canonicalPath(path: string): string {
  let cursor = resolve(path);
  const suffix: string[] = [];
  while (!existsSync(cursor)) {
    const parent = dirname(cursor);
    if (parent === cursor) return resolve(path);
    suffix.unshift(basename(cursor));
    cursor = parent;
  }
  return resolve(realpathSync(cursor), ...suffix);
}

export function trackPath(shelf: Shelf, path: string, name = basename(resolve(path)), now = new Date()): TrackedDesk {
  const root = normalizedRoot(path);
  const ruleBytes = new TextEncoder().encode(canonicalJson({ kind: "folder", name, pattern: "**" }));
  const ruleId = ruleIdOf(ruleBytes);
  shelf.putBytes(ruleBytes);
  const existing = tracks(shelf).find((entry) => entry.root === root);
  if (existing !== undefined) return existing;
  const result: TrackedDesk = Object.freeze({
    schema: "writ/track@1",
    root,
    name,
    ruleId,
    trackedAt: now.toISOString(),
  });
  appendRecord(shelf, result);
  return result;
}

export function defineDesk(shelf: Shelf, name: string, rule: unknown = { pattern: "**" }, now = new Date()): DefinedDesk {
  if (!/^[a-z][a-z0-9-]*$/.test(name)) throw new Error(`invalid desk name ${JSON.stringify(name)}`);
  const ruleBytes = new TextEncoder().encode(canonicalJson({ kind: "desk", name, rule }));
  const ruleId = ruleIdOf(ruleBytes);
  shelf.putBytes(ruleBytes);
  const result: DefinedDesk = Object.freeze({
    schema: "writ/desk@1",
    name,
    ruleId,
    rule,
    definedAt: now.toISOString(),
  });
  appendRecord(shelf, result);
  return result;
}

export function resolveTrackedDesk(shelf: Shelf, path: string): TrackedDesk | null {
  const requested = canonicalPath(path);
  const candidates = tracks(shelf).filter((entry) => requested === entry.root || requested.startsWith(`${entry.root}${sep}`));
  candidates.sort((left, right) => left.root.length - right.root.length);
  return candidates.at(-1) ?? null;
}

export function resolveNamedDesk(shelf: Shelf, nameOrRule: string): TrackedDesk | null {
  return tracks(shelf).findLast((entry) => entry.name === nameOrRule || entry.ruleId === nameOrRule) ?? null;
}

function patternVariants(pattern: string): readonly string[] {
  const result = new Set<string>([pattern]);
  for (const candidate of [...result]) {
    const segments = candidate.split("/");
    for (let index = 0; index < segments.length; index += 1) {
      if (segments[index] === "**") result.add([...segments.slice(0, index), ...segments.slice(index + 1)].join("/"));
    }
  }
  return Object.freeze([...result]);
}

function matches(pattern: string, path: string): boolean {
  return patternVariants(pattern).some((candidate) => matchGlobV1(candidate, path));
}

function rulesFor(shelf: Shelf, desk: TrackedDesk): readonly TrackConfigurationRule[] {
  return configurations(shelf, desk.ruleId).at(-1)?.rules ?? Object.freeze([]);
}

export function trackingRules(shelf: Shelf, desk: TrackedDesk): readonly TrackConfigurationRule[] {
  return rulesFor(shelf, desk);
}

function admitted(path: string, rules: readonly TrackConfigurationRule[]): boolean {
  let result = true;
  for (const rule of rules) {
    if (matches(rule.pattern, path)) result = rule.effect === "track";
  }
  return result;
}

function walk(root: string, rules: readonly TrackConfigurationRule[]): readonly { readonly path: string; readonly bytes: Uint8Array; readonly executable: boolean }[] {
  const files: { readonly path: string; readonly bytes: Uint8Array; readonly executable: boolean }[] = [];
  const visit = (directory: string): void => {
    for (const entry of readdirSync(directory, { withFileTypes: true }).sort((left, right) => left.name.localeCompare(right.name))) {
      if (entry.name === ".git") continue;
      const absolute = join(directory, entry.name);
      const relativePath = relative(root, absolute).split(sep).join("/");
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        visit(absolute);
      } else if (entry.isFile() && admitted(relativePath, rules)) {
        const stat = lstatSync(absolute);
        files.push(Object.freeze({ path: relativePath, bytes: readFileSync(absolute), executable: (stat.mode & 0o111) !== 0 }));
      }
    }
  };
  visit(root);
  return Object.freeze(files);
}

function receiptAt(shelf: Shelf, deskId: DeskId | null): KeepReceipt | null {
  if (deskId === null) return null;
  return keeps(shelf).findLast((entry) => entry.deskId === deskId) ?? null;
}

function sameFiles(left: readonly KeptFile[], right: readonly KeptFile[]): boolean {
  return left.length === right.length && left.every((entry, index) => {
    const other = right[index];
    return other !== undefined && entry.path === other.path && entry.contentId === other.contentId && entry.executable === other.executable;
  });
}

export function keep(shelf: Shelf, desk: TrackedDesk, message: string | null = null, now = new Date()): KeepResult {
  const priorHead = shelf.head(desk.ruleId);
  const prior = receiptAt(shelf, priorHead);
  const priorFiles = new Map((prior?.files ?? []).map((file) => [file.path, file]));
  const files: KeptFile[] = [];
  for (const file of walk(desk.root, rulesFor(shelf, desk))) {
    const contentId = contentIdOf(file.bytes);
    const previous = priorFiles.get(file.path);
    if (previous !== undefined && previous.contentId === contentId) {
      files.push(Object.freeze({ ...previous, executable: file.executable }));
      continue;
    }
    const made = writing(previous?.versionId ?? null, file.bytes);
    shelf.putBytes(file.bytes);
    shelf.putVersion(made.version);
    files.push(Object.freeze({ path: file.path, contentId, versionId: made.id, executable: file.executable }));
  }
  files.sort((left, right) => left.path.localeCompare(right.path));
  if (priorHead !== null && prior !== null && sameFiles(prior.files, files)) {
    if (message !== null) appendRecord(shelf, Object.freeze({ schema: "writ/message@1", deskId: priorHead, message, writtenAt: now.toISOString() }));
    return Object.freeze({ changed: false, deskId: priorHead, receipt: null });
  }
  const snapshot = versionDesk(priorHead, desk.ruleId, files.map((file) => file.versionId));
  shelf.putVersion(snapshot.version);
  if (!shelf.advance(desk.ruleId, priorHead, snapshot.id)) throw new Error(`desk ${desk.name} changed while it was being kept`);
  const receipt: KeepReceipt = Object.freeze({
    schema: "writ/keep@1",
    root: desk.root,
    name: desk.name,
    ruleId: desk.ruleId,
    deskId: snapshot.id,
    antecedent: priorHead,
    files: Object.freeze(files),
    message,
    keptAt: now.toISOString(),
  });
  appendRecord(shelf, receipt);
  return Object.freeze({ changed: true, deskId: snapshot.id, receipt });
}

function capturedPath(path: string): string {
  const normalized = path.split("\\").join("/");
  if (normalized === "" || isAbsolute(normalized) || normalized.includes("\0") || normalized.split("/").some((part) => part === "" || part === "." || part === "..")) {
    throw new Error(`unsafe captured path ${JSON.stringify(path)}`);
  }
  return normalized;
}

export function keepCaptured(
  shelf: Shelf,
  desk: TrackedDesk,
  captured: readonly CapturedWriting[],
  message: string | null = null,
  now = new Date(),
): KeepResult {
  const priorHead = shelf.head(desk.ruleId);
  const prior = receiptAt(shelf, priorHead);
  const files = new Map((prior?.files ?? []).map((file) => [file.path, file]));
  const paths = new Set<string>();
  for (const entry of captured) {
    const path = capturedPath(entry.path);
    if (paths.has(path)) throw new Error(`captured path appears more than once: ${path}`);
    paths.add(path);
    const contentId = contentIdOf(entry.bytes);
    const previous = files.get(path);
    if (previous !== undefined && previous.contentId === contentId) {
      files.set(path, Object.freeze({ ...previous, executable: entry.executable }));
      continue;
    }
    const made = writing(previous?.versionId ?? null, entry.bytes);
    shelf.putBytes(entry.bytes);
    shelf.putVersion(made.version);
    files.set(path, Object.freeze({ path, contentId, versionId: made.id, executable: entry.executable }));
  }
  const nextFiles = [...files.values()].sort((left, right) => left.path.localeCompare(right.path));
  if (priorHead !== null && prior !== null && sameFiles(prior.files, nextFiles)) {
    if (message !== null) appendRecord(shelf, Object.freeze({ schema: "writ/message@1", deskId: priorHead, message, writtenAt: now.toISOString() }));
    return Object.freeze({ changed: false, deskId: priorHead, receipt: null });
  }
  const snapshot = versionDesk(priorHead, desk.ruleId, nextFiles.map((file) => file.versionId));
  shelf.putVersion(snapshot.version);
  if (!shelf.advance(desk.ruleId, priorHead, snapshot.id)) throw new Error(`desk ${desk.name} changed while captured writings were being kept`);
  const receipt: KeepReceipt = Object.freeze({
    schema: "writ/keep@1",
    root: desk.root,
    name: desk.name,
    ruleId: desk.ruleId,
    deskId: snapshot.id,
    antecedent: priorHead,
    files: Object.freeze(nextFiles),
    message,
    keptAt: now.toISOString(),
  });
  appendRecord(shelf, receipt);
  return Object.freeze({ changed: true, deskId: snapshot.id, receipt });
}

export function now(shelf: Shelf, desk: TrackedDesk): NowResult {
  const head = shelf.head(desk.ruleId);
  const prior = receiptAt(shelf, head);
  const stored = prior?.files ?? [];
  const before = new Map(stored.map((file) => [file.path, file]));
  const current = walk(desk.root, rulesFor(shelf, desk));
  const seen = new Set<string>();
  const changes: WorkingChange[] = [];
  for (const file of current) {
    seen.add(file.path);
    const previous = before.get(file.path);
    if (previous === undefined) {
      changes.push(Object.freeze({ path: file.path, kind: "added", versionId: null }));
    } else if (contentIdOf(file.bytes) !== previous.contentId) {
      changes.push(Object.freeze({ path: file.path, kind: "modified", versionId: previous.versionId }));
    } else if (file.executable !== previous.executable) {
      changes.push(Object.freeze({ path: file.path, kind: "mode", versionId: previous.versionId }));
    }
  }
  for (const file of stored) {
    if (!seen.has(file.path)) changes.push(Object.freeze({ path: file.path, kind: "removed", versionId: file.versionId }));
  }
  changes.sort((left, right) => left.path.localeCompare(right.path));
  return Object.freeze({ desk, head, files: stored, unkept: Object.freeze(changes) });
}

export function history(shelf: Shelf, desk: TrackedDesk, at?: Date): readonly KeepReceipt[] {
  const byId = new Map(keeps(shelf, desk.ruleId).map((entry) => [entry.deskId, entry]));
  const current = shelf.head(desk.ruleId);
  if (current === null) return Object.freeze([]);
  const result = shelf.was(current).flatMap((id): KeepReceipt[] => {
    const receipt = byId.get(id as DeskId);
    if (receipt === undefined) return [];
    return at === undefined || Date.parse(receipt.keptAt) <= at.getTime() ? [receipt] : [];
  });
  return Object.freeze(result);
}

export function historyForPath(shelf: Shelf, desk: TrackedDesk, path: string, at?: Date): readonly WritingHistoryEntry[] {
  const absolute = canonicalPath(path);
  if (absolute !== desk.root && !absolute.startsWith(`${desk.root}${sep}`)) throw new Error(`${absolute} is outside desk ${desk.name}`);
  const trackedPath = relative(desk.root, absolute).split(sep).join("/");
  const result: WritingHistoryEntry[] = [];
  let previous: VersionId | null | undefined;
  for (const receipt of history(shelf, desk, at)) {
    const file = receipt.files.find((entry) => entry.path === trackedPath);
    const current = file?.versionId ?? null;
    if (current === previous) continue;
    previous = current;
    if (file !== undefined) result.push(Object.freeze({ ...file, deskId: receipt.deskId, keptAt: receipt.keptAt, message: receipt.message }));
  }
  return Object.freeze(result);
}

export function betweenKept(shelf: Shelf, from: DeskId, to: DeskId): readonly FileDelta[] {
  const before = receiptAt(shelf, from);
  const after = receiptAt(shelf, to);
  if (before === null || after === null) throw new Error("both versions must be kept desk versions");
  const left = new Map(before.files.map((file) => [file.path, file]));
  const right = new Map(after.files.map((file) => [file.path, file]));
  const paths = [...new Set([...left.keys(), ...right.keys()])].sort();
  return Object.freeze(paths.flatMap((path): FileDelta[] => {
    const a = left.get(path);
    const b = right.get(path);
    if (a === undefined && b !== undefined) return [Object.freeze({ path, before: null, after: b.versionId, kind: "added" })];
    if (a !== undefined && b === undefined) return [Object.freeze({ path, before: a.versionId, after: null, kind: "removed" })];
    if (a === undefined || b === undefined) return [];
    if (a.contentId !== b.contentId) return [Object.freeze({ path, before: a.versionId, after: b.versionId, kind: "modified" })];
    if (a.executable !== b.executable) return [Object.freeze({ path, before: a.versionId, after: b.versionId, kind: "mode" })];
    return [];
  }));
}

function safeDestination(root: string, path: string): string {
  if (isAbsolute(path) || path.includes("\0")) throw new Error(`unsafe tracked path ${JSON.stringify(path)}`);
  const target = resolve(root, path);
  if (target !== root && !target.startsWith(`${root}${sep}`)) throw new Error(`tracked path escapes its root: ${path}`);
  return target;
}

function restorationRoot(path: string): string {
  const root = resolve(path);
  mkdirSync(root, { recursive: true });
  const stats = lstatSync(root);
  if (!stats.isDirectory() || stats.isSymbolicLink()) throw new Error(`restore root is not a real directory: ${root}`);
  return realpathSync(root);
}

function checkedDestination(root: string, path: string, createParents: boolean): string {
  const target = safeDestination(root, path);
  const parts = relative(root, target).split(sep).filter(Boolean);
  let cursor = root;
  for (const part of parts.slice(0, -1)) {
    cursor = join(cursor, part);
    if (!existsSync(cursor)) {
      if (!createParents) return target;
      mkdirSync(cursor, { mode: 0o700 });
      continue;
    }
    const stats = lstatSync(cursor);
    if (!stats.isDirectory() || stats.isSymbolicLink()) throw new Error(`restore path crosses a non-directory or symbolic link: ${cursor}`);
  }
  if (existsSync(target)) {
    const stats = lstatSync(target);
    if (!stats.isFile() || stats.isSymbolicLink()) throw new Error(`restore target is not a real file: ${target}`);
  }
  return target;
}

export function back(shelf: Shelf, id: VersionId, destination?: string): readonly string[] {
  const receipt = receiptAt(shelf, id as DeskId);
  if (receipt !== null) {
    const root = restorationRoot(destination ?? receipt.root);
    const restored: string[] = [];
    const targetPaths = new Set(receipt.files.map((file) => file.path));
    const current = resolveTrackedDesk(shelf, receipt.root);
    if (current !== null) {
      const currentReceipt = receiptAt(shelf, shelf.head(current.ruleId));
      for (const file of currentReceipt?.files ?? []) {
        if (targetPaths.has(file.path)) continue;
        const path = checkedDestination(root, file.path, false);
        if (existsSync(path) && lstatSync(path).isFile()) unlinkSync(path);
      }
    }
    for (const file of receipt.files) {
      const value = shelf.getVersion(file.versionId);
      if (value === null) throw new Error(`unresolved writing ${file.versionId}`);
      const bytes = shelf.getBytes(value[1] as ContentId);
      if (bytes === null) throw new Error(`unresolved content ${value[1]}`);
      const path = checkedDestination(root, file.path, true);
      writeFileSync(path, bytes);
      chmodSync(path, file.executable ? 0o755 : 0o644);
      restored.push(file.path);
    }
    return Object.freeze(restored);
  }

  for (const kept of keeps(shelf)) {
    const file = kept.files.find((candidate) => candidate.versionId === id);
    if (file === undefined) continue;
    const value = shelf.getVersion(file.versionId);
    const bytes = value === null ? null : shelf.getBytes(value[1] as ContentId);
    if (bytes === null) throw new Error(`unresolved writing ${id}`);
    const root = restorationRoot(destination === undefined ? kept.root : dirname(resolve(destination)));
    const path = destination === undefined
      ? checkedDestination(root, file.path, true)
      : checkedDestination(root, basename(resolve(destination)), true);
    writeFileSync(path, bytes);
    chmodSync(path, file.executable ? 0o755 : 0o644);
    return Object.freeze([file.path]);
  }
  throw new Error(`version ${id} is not a kept desk or writing`);
}

export function configureTracking(
  shelf: Shelf,
  desk: TrackedDesk,
  rules: readonly TrackConfigurationRule[],
  now = new Date(),
): readonly TrackConfigurationRule[] {
  for (const rule of rules) {
    if (rule.pattern === "") throw new Error("track pattern must not be empty");
    matchGlobV1(rule.pattern, "probe");
  }
  const receipt: ConfigReceipt = Object.freeze({
    schema: "writ/config-track@1",
    ruleId: desk.ruleId,
    rules: Object.freeze(rules.map((rule) => Object.freeze({ ...rule }))),
    configuredAt: now.toISOString(),
  });
  appendRecord(shelf, receipt);
  return receipt.rules;
}
