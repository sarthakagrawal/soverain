/** Durable, append-only Shore records in a dedicated Writ library. */
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import {
  commitPaths,
  desk,
  deskHistory,
  initLibrary,
  libraryState,
  systemGitRunner,
  type Library,
  type WritMessage,
} from "@soverain/writ-core";
import { canonicalJson, sha256 } from "./canonical.js";
import { publicSchemas, validateRecord } from "./contracts.js";
import type { CandidateHypothesis, ReadingJudgeManifest } from "./reading.js";

const RECORD_FOLDERS = {
  "shore/corpus-grant@1": "grants",
  "shore/evidence@1": "evidence",
  "shore/reading@1": "readings",
  "shore/resolution@1": "resolutions",
  "shore/review-pack@1": "review-packs",
  "shore/calibration@1": "calibration",
} as const;

type SchemaName = keyof typeof RECORD_FOLDERS;

export interface StoredRecord {
  readonly path: string;
  readonly value: Record<string, unknown>;
}

export interface ShoreDraft {
  readonly schema: "shore/draft@1";
  readonly draftId: string;
  readonly readingSeal: string;
  readonly statementId: string;
  readonly resolverId: string;
  readonly resolverRole: "self" | "trusted-reader";
  readonly correctedText: string;
  readonly note: string;
  readonly editKind: "clarify" | "narrow" | "widen" | "split" | "merge";
  readonly updatedAt: string;
  readonly digest: string;
}

export interface ShoreJudgeOutput {
  readonly schema: "shore/judge-output@1";
  readonly outputId: string;
  readonly requestDigest: string;
  readonly grantId: string;
  readonly subject: string;
  readonly candidates: readonly CandidateHypothesis[];
  readonly judge: Required<ReadingJudgeManifest>;
  readonly createdAt: string;
  readonly digest: string;
}

export class ShoreStoreError extends Error {
  constructor(message: string, options?: { readonly cause?: unknown }) {
    super(message, options === undefined ? undefined : { cause: options.cause });
    this.name = "ShoreStoreError";
  }
}

function recordIdentity(schema: SchemaName, value: Record<string, unknown>): string {
  const field = {
    "shore/corpus-grant@1": "grantId",
    "shore/evidence@1": "evidenceId",
    "shore/reading@1": "readingId",
    "shore/resolution@1": "resolutionId",
    "shore/review-pack@1": "digest",
    "shore/calibration@1": "generatedAt",
  }[schema];
  const identity = value[field];
  if (typeof identity !== "string" || identity.length === 0) throw new ShoreStoreError(`${schema} has no ${field}`);
  return identity;
}

export class ShoreStore {
  readonly root: string;
  readonly library: Library;

  constructor(root: string) {
    this.root = resolve(root);
    mkdirSync(this.root, { recursive: true });
    const opened = initLibrary(this.root, systemGitRunner);
    if (!opened.ok) throw new ShoreStoreError(opened.errors.map((error) => error.message).join("; "));
    this.library = opened.library;
    if (!libraryState(this.library).clean) throw new ShoreStoreError("Shore state has uncommitted changes; inspect or restore its Writ history before continuing");
    for (const folder of Object.values(RECORD_FOLDERS)) mkdirSync(join(this.root, "records", folder), { recursive: true });
    mkdirSync(join(this.root, "records", "revocations"), { recursive: true });
    mkdirSync(join(this.root, "records", "drafts"), { recursive: true });
    mkdirSync(join(this.root, "records", "judge-outputs"), { recursive: true });
    mkdirSync(join(this.root, "renown", "entities"), { recursive: true });
    mkdirSync(join(this.root, "packets"), { recursive: true });
  }

  recordPath(schema: SchemaName, identity: string): string {
    return join(this.root, "records", RECORD_FOLDERS[schema], `${sha256(identity)}.json`);
  }

  append<T extends Record<string, unknown>>(schema: SchemaName, value: T, subject: string): { readonly value: T; readonly commitId: string; readonly created: boolean } {
    const validated = validateRecord(schema, value) as unknown as T;
    const identity = recordIdentity(schema, validated);
    const destination = this.recordPath(schema, identity);
    const bytes = `${canonicalJson(validated)}\n`;
    if (existsSync(destination)) {
      if (readFileSync(destination, "utf8") !== bytes) throw new ShoreStoreError(`${schema} identity ${identity} is immutable`);
      const current = libraryState(this.library).head;
      if (current === null) throw new ShoreStoreError("cannot resolve Shore history: the library has no commit");
      return { value: validated, commitId: current, created: false };
    }

    mkdirSync(dirname(destination), { recursive: true });
    const temporary = `${destination}.${process.pid}.tmp`;
    try {
      writeFileSync(temporary, bytes, { encoding: "utf8", flag: "wx" });
      renameSync(temporary, destination);
    } catch (error) {
      if (existsSync(temporary)) unlinkSync(temporary);
      throw new ShoreStoreError(`cannot persist ${schema}`, { cause: error });
    }
    const path = relative(this.root, destination).split("\\").join("/");
    const message: WritMessage = { verb: "track", subject, meta: { schema, identity } };
    const committed = commitPaths(this.library, [path], message);
    if (!committed.ok) {
      throw new ShoreStoreError(committed.errors.map((error) => error.message).join("; "));
    }
    return { value: validated, commitId: committed.commitId, created: true };
  }

  appendMany<T extends Record<string, unknown>>(schema: SchemaName, values: readonly T[], subject: string): readonly T[] {
    const prepared = values.map((value) => {
      const validated = validateRecord(schema, value) as unknown as T;
      const identity = recordIdentity(schema, validated);
      return { validated, identity, destination: this.recordPath(schema, identity), bytes: `${canonicalJson(validated)}\n` };
    });
    const unique = new Map<string, (typeof prepared)[number]>();
    for (const record of prepared) {
      const prior = unique.get(record.destination);
      if (prior !== undefined && prior.bytes !== record.bytes) throw new ShoreStoreError(`${schema} identity ${record.identity} is ambiguous`);
      unique.set(record.destination, record);
    }
    const pending = [...unique.values()].filter((record) => {
      if (!existsSync(record.destination)) return true;
      if (readFileSync(record.destination, "utf8") !== record.bytes) throw new ShoreStoreError(`${schema} identity ${record.identity} is immutable`);
      return false;
    });
    const temporary: string[] = [];
    try {
      for (const record of pending) {
        mkdirSync(dirname(record.destination), { recursive: true });
        const path = `${record.destination}.${process.pid}.${temporary.length}.tmp`;
        writeFileSync(path, record.bytes, { encoding: "utf8", flag: "wx" });
        temporary.push(path);
      }
      pending.forEach((record, index) => renameSync(temporary[index]!, record.destination));
      temporary.length = 0;
    } catch (error) {
      for (const path of temporary) if (existsSync(path)) unlinkSync(path);
      throw new ShoreStoreError(`cannot persist ${schema} batch`, { cause: error });
    }
    if (pending.length > 0) {
      const paths = pending.map((record) => relative(this.root, record.destination).split("\\").join("/"));
      const committed = commitPaths(this.library, paths, { verb: "track", subject, meta: { schema, records: String(paths.length) } });
      if (!committed.ok) throw new ShoreStoreError(committed.errors.map((error) => error.message).join("; "));
    }
    return Object.freeze(prepared.map((record) => record.validated));
  }

  list<T extends Record<string, unknown>>(schema: SchemaName): readonly T[] {
    const directory = join(this.root, "records", RECORD_FOLDERS[schema]);
    if (!existsSync(directory)) return Object.freeze([]);
    const records = readdirSync(directory)
      .filter((name) => name.endsWith(".json"))
      .sort()
      .map((name) => validateRecord(schema, JSON.parse(readFileSync(join(directory, name), "utf8"))) as unknown as T);
    return Object.freeze(records);
  }

  find<T extends Record<string, unknown>>(schema: SchemaName, predicate: (value: T) => boolean): T | null {
    return this.list<T>(schema).find(predicate) ?? null;
  }

  revokedAt(grantId: string): string | null {
    const path = join(this.root, "records", "revocations", `${sha256(grantId)}.json`);
    if (!existsSync(path)) return null;
    const value = JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
    const body = { schema: value["schema"], grantId: value["grantId"], revokedAt: value["revokedAt"] };
    if (
      value["schema"] !== "shore/grant-revocation@1" ||
      value["grantId"] !== grantId ||
      typeof value["revokedAt"] !== "string" ||
      value["digest"] !== sha256(canonicalJson(body))
    ) throw new ShoreStoreError(`invalid revocation record for ${grantId}`);
    return value["revokedAt"];
  }

  revokeGrant(grantId: string, revokedAt: string): { readonly revokedAt: string; readonly created: boolean } {
    const destination = join(this.root, "records", "revocations", `${sha256(grantId)}.json`);
    const prior = this.revokedAt(grantId);
    if (prior !== null) return { revokedAt: prior, created: false };
    const body = { schema: "shore/grant-revocation@1", grantId, revokedAt };
    const record = { ...body, digest: sha256(canonicalJson(body)) };
    const temporary = `${destination}.${process.pid}.tmp`;
    try {
      writeFileSync(temporary, `${canonicalJson(record)}\n`, { encoding: "utf8", flag: "wx" });
      renameSync(temporary, destination);
    } catch (error) {
      if (existsSync(temporary)) unlinkSync(temporary);
      throw new ShoreStoreError(`cannot revoke ${grantId}`, { cause: error });
    }
    const committed = commitPaths(this.library, [relative(this.root, destination).split("\\").join("/")], {
      verb: "track",
      subject: "revoke Shore corpus grant",
      meta: { grantId },
    });
    if (!committed.ok) throw new ShoreStoreError(committed.errors.map((error) => error.message).join("; "));
    return { revokedAt, created: true };
  }

  appendDraft(input: Omit<ShoreDraft, "schema" | "draftId" | "digest">): ShoreDraft {
    const body = { schema: "shore/draft@1" as const, ...input };
    const digest = sha256(canonicalJson(body));
    const draft = Object.freeze({ ...body, draftId: `draft:${digest}`, digest });
    const destination = join(this.root, "records", "drafts", `${digest}.json`);
    const bytes = `${canonicalJson(draft)}\n`;
    if (existsSync(destination)) {
      if (readFileSync(destination, "utf8") !== bytes) throw new ShoreStoreError(`draft identity ${draft.draftId} is immutable`);
      return draft;
    }
    const temporary = `${destination}.${process.pid}.tmp`;
    try {
      writeFileSync(temporary, bytes, { encoding: "utf8", flag: "wx" });
      renameSync(temporary, destination);
    } catch (error) {
      if (existsSync(temporary)) unlinkSync(temporary);
      throw new ShoreStoreError("cannot persist Shore draft", { cause: error });
    }
    const committed = commitPaths(this.library, [relative(this.root, destination).split("\\").join("/")], {
      verb: "track",
      subject: "record resolver draft",
      meta: { readingSeal: input.readingSeal, statementId: input.statementId, resolverId: input.resolverId },
    });
    if (!committed.ok) throw new ShoreStoreError(committed.errors.map((error) => error.message).join("; "));
    return draft;
  }

  drafts(): readonly ShoreDraft[] {
    const directory = join(this.root, "records", "drafts");
    const records = readdirSync(directory)
      .filter((name) => name.endsWith(".json"))
      .sort()
      .map((name): ShoreDraft => {
        const value = JSON.parse(readFileSync(join(directory, name), "utf8")) as Record<string, unknown>;
        const body = {
          schema: value["schema"], readingSeal: value["readingSeal"], statementId: value["statementId"],
          resolverId: value["resolverId"], resolverRole: value["resolverRole"], correctedText: value["correctedText"],
          note: value["note"], editKind: value["editKind"], updatedAt: value["updatedAt"],
        };
        const digest = sha256(canonicalJson(body));
        if (
          value["schema"] !== "shore/draft@1" || value["draftId"] !== `draft:${digest}` || value["digest"] !== digest ||
          typeof value["readingSeal"] !== "string" || typeof value["statementId"] !== "string" ||
          typeof value["resolverId"] !== "string" || (value["resolverRole"] !== "self" && value["resolverRole"] !== "trusted-reader") ||
          typeof value["correctedText"] !== "string" || typeof value["note"] !== "string" ||
          !["clarify", "narrow", "widen", "split", "merge"].includes(String(value["editKind"])) || typeof value["updatedAt"] !== "string"
        ) throw new ShoreStoreError(`invalid Shore draft at ${name}`);
        return Object.freeze(value as unknown as ShoreDraft);
      });
    return Object.freeze(records);
  }

  appendJudgeOutput(input: Omit<ShoreJudgeOutput, "schema" | "outputId" | "digest">): ShoreJudgeOutput {
    const body = { schema: "shore/judge-output@1" as const, ...input };
    const digest = sha256(canonicalJson(body));
    const output = Object.freeze({ ...body, outputId: `judge-output:${digest}`, digest });
    const destination = join(this.root, "records", "judge-outputs", `${digest}.json`);
    const bytes = `${canonicalJson(output)}\n`;
    if (existsSync(destination)) {
      if (readFileSync(destination, "utf8") !== bytes) throw new ShoreStoreError(`judge output identity ${output.outputId} is immutable`);
      return output;
    }
    const temporary = `${destination}.${process.pid}.tmp`;
    try {
      writeFileSync(temporary, bytes, { encoding: "utf8", flag: "wx" });
      renameSync(temporary, destination);
    } catch (error) {
      if (existsSync(temporary)) unlinkSync(temporary);
      throw new ShoreStoreError("cannot persist Shore judge output", { cause: error });
    }
    const committed = commitPaths(this.library, [relative(this.root, destination).split("\\").join("/")], {
      verb: "track",
      subject: "record approved hypothesis judge output",
      meta: { grantId: input.grantId, requestDigest: input.requestDigest },
    });
    if (!committed.ok) throw new ShoreStoreError(committed.errors.map((error) => error.message).join("; "));
    return output;
  }

  judgeOutputs(): readonly ShoreJudgeOutput[] {
    const directory = join(this.root, "records", "judge-outputs");
    const records = readdirSync(directory)
      .filter((name) => name.endsWith(".json"))
      .sort()
      .map((name): ShoreJudgeOutput => {
        const value = JSON.parse(readFileSync(join(directory, name), "utf8")) as Record<string, unknown>;
        const { outputId, digest, ...body } = value;
        const expected = sha256(canonicalJson(body));
        if (
          value["schema"] !== "shore/judge-output@1" || outputId !== `judge-output:${expected}` || digest !== expected ||
          typeof value["requestDigest"] !== "string" || typeof value["grantId"] !== "string" ||
          typeof value["subject"] !== "string" ||
          !Array.isArray(value["candidates"]) || value["judge"] === null || typeof value["judge"] !== "object" ||
          typeof value["createdAt"] !== "string"
        ) throw new ShoreStoreError(`invalid Shore judge output at ${name}`);
        return Object.freeze(value as unknown as ShoreJudgeOutput);
      });
    return Object.freeze(records);
  }

  history(): readonly { readonly commitId: string; readonly authoredAt: string; readonly subject: string }[] {
    const definition = desk({
      name: "shore-state",
      pattern: ["records/**", "renown/**", "legacy/**"],
      guidance: "Derived Shore records, proposition identities, and locally retained legacy evidence.",
    });
    const result = deskHistory(this.library, definition, 10_000);
    if (!result.ok) throw new ShoreStoreError(result.errors.map((error) => error.message).join("; "));
    return Object.freeze(result.entries.map((entry) => Object.freeze({
      commitId: entry.commitId,
      authoredAt: entry.authoredAt,
      subject: entry.subject,
    })));
  }
}

export { publicSchemas };
