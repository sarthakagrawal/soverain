import { createHash } from "node:crypto";

import { canonicalJson, type EncryptedRecordStore } from "@soverain/private-store";

import { assertProcessPatch, assertProcessRecord, digestOf, makeProcessRecord, type ProcessInstruction, type ProcessPatch, type ProcessRecord } from "./agent-records.js";

const PRECEDENCE: Readonly<Record<ProcessRecord["level"], number>> = {
  feedback: 0,
  task: 1,
  project: 2,
  context: 3,
  kind: 4,
  global: 5,
};

export interface ProcessConflict {
  readonly level: ProcessRecord["level"];
  readonly instructionId: string;
  readonly candidates: readonly ProcessCandidate[];
}

export interface ProcessCandidate {
  readonly processId: string;
  readonly processDigest: string;
  readonly instruction: ProcessInstruction;
}

export interface ComposedProcess {
  readonly instructions: readonly ProcessInstruction[];
  readonly conflicts: readonly ProcessConflict[];
  readonly sourceDigests: readonly string[];
}

export interface ProcessSelection {
  readonly taskId: string;
  readonly projectId: string | null;
  readonly contextIds: readonly string[];
  readonly kindIds: readonly string[];
}

export interface LockedProcessPatch {
  readonly current: ProcessRecord;
  preview(appliedAt: string): ProcessRecord;
  apply(appliedAt: string): ProcessRecord;
}

export function composeProcesses(records: readonly ProcessRecord[]): ComposedProcess {
  const ordered = [...records].sort((left, right) => PRECEDENCE[left.level] - PRECEDENCE[right.level] || left.processId.localeCompare(right.processId));
  const conflicts: ProcessConflict[] = [];
  const accepted: ProcessInstruction[] = [];
  const claimed = new Set<string>();
  const suppressed = new Set<string>();

  for (const level of ["feedback", "task", "project", "context", "kind", "global"] as const) {
    const candidates = ordered.filter((record) => record.level === level)
      .flatMap((record) => record.instructions.map((instruction) => ({ processId: record.processId, processDigest: record.digest, instruction })));
    const supersededAtLevel = new Set(candidates.flatMap((candidate) => candidate.instruction.supersedes));
    const byId = new Map<string, ProcessCandidate[]>();
    for (const candidate of candidates) {
      const sameId = byId.get(candidate.instruction.id) ?? [];
      sameId.push(candidate);
      byId.set(candidate.instruction.id, sameId);
    }
    for (const [id, sameId] of [...byId.entries()].sort(([left], [right]) => left.localeCompare(right))) {
      if (claimed.has(id) || suppressed.has(id) || supersededAtLevel.has(id)) continue;
      const texts = new Set(sameId.map((candidate) => candidate.instruction.text));
      if (texts.size > 1) {
        conflicts.push({ level, instructionId: id, candidates: sameId });
        continue;
      }
      const instruction = sameId[0]?.instruction;
      if (instruction !== undefined) {
        accepted.push(instruction);
        claimed.add(id);
        for (const superseded of instruction.supersedes) suppressed.add(superseded);
      }
    }
  }
  return { instructions: accepted, conflicts, sourceDigests: ordered.map((record) => record.digest) };
}

export function feedbackProcess(taskId: string, feedback: string, at = new Date().toISOString(), instructionId = "current-feedback"): ProcessRecord {
  const text = feedback.trim();
  if (text === "") throw new Error("Current feedback must not be empty");
  if (instructionId.trim() === "") throw new Error("Current feedback instruction id must not be empty");
  const suffix = digestOf({ taskId, text, at, instructionId }).slice(0, 20);
  return makeProcessRecord({
    processId: `current-feedback-${suffix}`,
    level: "feedback",
    scopeId: taskId,
    instructions: [{ id: instructionId, text, supersedes: [] }],
    createdAt: at,
  });
}

export function applyProcessPatch(process: ProcessRecord, patch: ProcessPatch, at = new Date().toISOString()): ProcessRecord {
  if (patch.processId !== process.processId) throw new Error("Process patch targets another process");
  /** {<A process patch applies only to the exact standing bytes a person reviewed; later standing-process bytes require a new card. ^invariant ^process-base-binding ^human-boundary>} */
  if (patch.baseProcessDigest !== process.digest) throw new Error("Standing process changed after this decision card was prepared");
  const instructions = new Map(process.instructions.map((instruction) => [instruction.id, instruction]));
  for (const operation of patch.operations) {
    if (operation.op === "add") instructions.set(operation.instruction.id, operation.instruction);
    else if (!instructions.delete(operation.instructionId)) throw new Error(`Process patch cannot remove missing instruction ${operation.instructionId}`);
  }
  return makeProcessRecord({
    processId: process.processId,
    level: process.level,
    scopeId: process.scopeId,
    instructions: [...instructions.values()],
    createdAt: at,
  });
}

export function processConflictDigest(conflict: ProcessConflict): string {
  return digestOf(conflict);
}

function processRecordId(processId: string): string {
  return `process-${createHash("sha256").update(canonicalJson(processId), "utf8").digest("hex")}`;
}

const PROCESS_INDEX_ID = "process-index-v1";

interface ProcessIndex {
  readonly schema: "soverain/reckon-process-index@1";
  readonly processIds: readonly string[];
}

export class EncryptedProcessStore {
  readonly #records: EncryptedRecordStore;

  constructor(records: EncryptedRecordStore) {
    this.#records = records;
  }

  put(process: ProcessRecord): void {
    assertProcessRecord(process);
    this.#records.withExclusiveLock(processRecordId(process.processId), () => this.#putUnlocked(process));
  }

  #putUnlocked(process: ProcessRecord): void {
    this.#records.putJson(processRecordId(process.processId), process);
    const index = this.#index();
    if (!index.processIds.includes(process.processId)) {
      this.#records.putJson(PROCESS_INDEX_ID, {
        schema: "soverain/reckon-process-index@1",
        processIds: [...index.processIds, process.processId].sort(),
      } satisfies ProcessIndex);
    }
  }

  get(processId: string): ProcessRecord | null {
    const process = this.#records.getJson<ProcessRecord>(processRecordId(processId));
    if (process === null) return null;
    assertProcessRecord(process);
    return process;
  }

  all(): readonly ProcessRecord[] {
    return this.#index().processIds.map((processId) => {
      const process = this.get(processId);
      if (process === null) throw new Error(`Encrypted process index references missing process ${processId}`);
      return process;
    });
  }

  /** {<Process applicability is resolved locally from the encrypted index before any instruction projection enters a disclosed prompt. ^invariant ^process-learning ^privacy>} */
  select(selection: ProcessSelection): readonly ProcessRecord[] {
    if (selection.taskId.trim() === "" || selection.kindIds.length === 0 || selection.kindIds.some((kindId) => kindId.trim() === "") ||
      new Set(selection.kindIds).size !== selection.kindIds.length) {
      throw new Error("Process selection requires a task scope and distinct non-empty kind scopes");
    }
    const contexts = new Set(selection.contextIds);
    const kinds = new Set(selection.kindIds);
    return this.all().filter((process) => {
      if (process.level === "feedback") return false;
      if (process.level === "task") return process.scopeId === selection.taskId;
      if (process.level === "project") return selection.projectId !== null && process.scopeId === selection.projectId;
      if (process.level === "context") return contexts.has(process.scopeId);
      if (process.level === "kind") return kinds.has(process.scopeId);
      return process.scopeId === "global" || process.scopeId === "all";
    });
  }

  apply(patch: ProcessPatch, at = new Date().toISOString()): ProcessRecord {
    return this.commitPatch(patch, at, (apply) => apply());
  }

  preview(patch: ProcessPatch, at = new Date().toISOString()): ProcessRecord {
    assertProcessPatch(patch);
    const current = this.get(patch.processId);
    if (current === null) throw new Error(`No standing process ${patch.processId}`);
    return applyProcessPatch(current, patch, at);
  }

  /** {<The reviewed base check, human ruling, receipt consumption, and standing-process mutation share one exclusive record lock across review surfaces. ^invariant ^process-base-binding ^human-boundary>} */
  commitPatch<T>(patch: ProcessPatch, at: string, operation: (apply: () => ProcessRecord, target: ProcessRecord) => T): T {
    return this.withPatchLock(patch, (locked) => {
      const target = locked.preview(at);
      return operation(() => locked.apply(at), target);
    });
  }

  /** {<Restart reconciliation observes and repairs a process decision while holding the same exact process lock used by both review surfaces. ^invariant ^process-crash-reconciliation ^durability>} */
  withPatchLock<T>(patch: ProcessPatch, operation: (locked: LockedProcessPatch) => T): T {
    assertProcessPatch(patch);
    return this.#records.withExclusiveLock(processRecordId(patch.processId), () => {
      const current = this.get(patch.processId);
      if (current === null) throw new Error(`No standing process ${patch.processId}`);
      let applied = false;
      return operation({
        current,
        preview: (appliedAt) => applyProcessPatch(current, patch, appliedAt),
        apply: (appliedAt) => {
          if (applied) throw new Error("Process patch has already been applied");
          const updated = applyProcessPatch(current, patch, appliedAt);
          this.#putUnlocked(updated);
          applied = true;
          return updated;
        },
      });
    });
  }

  #index(): ProcessIndex {
    const value = this.#records.getJson<unknown>(PROCESS_INDEX_ID);
    if (value === null) return { schema: "soverain/reckon-process-index@1", processIds: [] };
    if (typeof value !== "object" || Array.isArray(value) || value === null) throw new Error("Encrypted process index is invalid");
    const index = value as Record<string, unknown>;
    if (Object.keys(index).sort().join(",") !== "processIds,schema" || index.schema !== "soverain/reckon-process-index@1" ||
      !Array.isArray(index.processIds) || !index.processIds.every((processId) => typeof processId === "string") ||
      new Set(index.processIds).size !== index.processIds.length) {
      throw new Error("Encrypted process index is invalid");
    }
    return index as unknown as ProcessIndex;
  }
}
