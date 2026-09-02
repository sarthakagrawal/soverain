import { writing, type VersionId } from "@soverain/version-core";
import {
  FileShelf,
  appendRecord,
  readRecords,
  type FileShelfOptions,
  type Shelf,
} from "@soverain/writ-core";
import {
  HarknessError,
  validateAuditRecord,
  type AuditKind,
  type AuditRecord,
  type AuditSink,
} from "@soverain/harkness-core";
import { SqliteAuditStore, type AuditStoreOptions } from "./audit-store.js";

export interface DecisionWriting {
  readonly schema: "harkness/decision@1";
  readonly groundedScope: {
    readonly workspaceIdentity: string;
    readonly groundingRevision: string;
  };
  readonly proposedAction: string;
  readonly decidingBranch: {
    readonly kind: AuditKind;
    readonly enforcement: string;
    readonly shadowed: boolean;
  };
  readonly policyPin: string;
  readonly concernedVersionId: VersionId;
  readonly record: AuditRecord;
}

export interface RecordAuditStoreOptions {
  readonly shelf?: Shelf;
  readonly shelfOptions?: FileShelfOptions;
}

function decision(record: AuditRecord): DecisionWriting {
  const prospective = writing(null, new TextEncoder().encode(record.canonicalResourceDecision));
  return Object.freeze({
    schema: "harkness/decision@1",
    groundedScope: Object.freeze({
      workspaceIdentity: record.workspaceIdentity,
      groundingRevision: record.groundingRevision,
    }),
    proposedAction: record.canonicalResourceDecision,
    decidingBranch: Object.freeze({
      kind: record.kind,
      enforcement: record.enforcement,
      shadowed: record.shadowed,
    }),
    policyPin: record.policyDigest,
    concernedVersionId: prospective.id,
    record,
  });
}

function sameRecord(left: AuditRecord, right: AuditRecord): boolean {
  return left.kind === right.kind
    && left.timestamp === right.timestamp
    && left.policyDigest === right.policyDigest
    && left.workspaceIdentity === right.workspaceIdentity
    && left.groundingRevision === right.groundingRevision
    && left.canonicalResourceDecision === right.canonicalResourceDecision
    && left.enforcement === right.enforcement
    && left.shadowed === right.shadowed
    && left.principalContext.principal === right.principalContext.principal
    && left.principalContext.tool === right.principalContext.tool;
}

export class RecordAuditStore implements AuditSink {
  readonly shelf: Shelf;

  constructor(options: RecordAuditStoreOptions = {}) {
    this.shelf = options.shelf ?? new FileShelf(options.shelfOptions);
  }

  append(record: AuditRecord): void {
    const outcome = validateAuditRecord(record);
    if (!outcome.ok) {
      throw new HarknessError("HK002", `refusing to store an invalid audit record: ${outcome.errors.map((error) => error.message).join("; ")}`);
    }
    try {
      appendRecord(this.shelf, decision(outcome.record));
    } catch (cause) {
      throw new HarknessError("HK101", "cannot append audit decision to the Writ record desk", { cause });
    }
  }

  tail(limit: number): readonly AuditRecord[] {
    if (!Number.isInteger(limit) || limit < 0) throw new HarknessError("HK101", "audit tail limit must be a non-negative integer");
    if (limit === 0) return Object.freeze([]);
    return Object.freeze(this.#records().slice(-limit).reverse());
  }

  query(filter: { readonly workspaceId?: string; readonly kind?: AuditKind; readonly since?: string }): readonly AuditRecord[] {
    return Object.freeze(this.#records().filter((record) => {
      if (filter.workspaceId !== undefined && record.workspaceIdentity !== filter.workspaceId) return false;
      if (filter.kind !== undefined && record.kind !== filter.kind) return false;
      if (filter.since !== undefined && record.timestamp < filter.since) return false;
      return true;
    }).reverse());
  }

  close(): void {}

  #records(): AuditRecord[] {
    return readRecords<unknown>(this.shelf).flatMap((entry): AuditRecord[] => {
      const value = entry.value as Partial<DecisionWriting>;
      return value.schema === "harkness/decision@1" && value.record !== undefined ? [value.record] : [];
    });
  }
}

export interface VersionedAuditStoreOptions extends AuditStoreOptions {
  readonly shelf?: Shelf;
}

export class VersionedAuditStore implements AuditSink {
  readonly #record: RecordAuditStore;
  #derived: SqliteAuditStore | null = null;
  #derivedError: HarknessError | null = null;

  constructor(options: VersionedAuditStoreOptions) {
    this.#record = new RecordAuditStore({
      ...(options.shelf === undefined ? {} : { shelf: options.shelf }),
      shelfOptions: { env: options.env },
    });
    try {
      this.#derived = new SqliteAuditStore(options);
      this.#synchronizeDerived();
    } catch (cause) {
      try {
        this.#derived?.close();
      } catch {}
      this.#derived = null;
      this.#derivedError = cause instanceof HarknessError
        ? cause
        : new HarknessError("HK101", "cannot initialize the derived audit index", { cause });
    }
  }

  append(record: AuditRecord): void {
    this.#record.append(record);
    if (this.#derived === null) return;
    try {
      this.#derived.append(record);
    } catch (cause) {
      this.#derivedError = cause instanceof HarknessError
        ? cause
        : new HarknessError("HK101", "cannot update the derived audit index", { cause });
      try {
        this.#derived.close();
      } catch {}
      this.#derived = null;
    }
  }

  get derivedAvailable(): boolean {
    return this.#derived !== null;
  }

  get derivedError(): HarknessError | null {
    return this.#derivedError;
  }

  tail(limit: number): readonly AuditRecord[] {
    return this.#record.tail(limit);
  }

  query(filter: { readonly workspaceId?: string; readonly kind?: AuditKind; readonly since?: string }): readonly AuditRecord[] {
    return this.#record.query(filter);
  }

  close(): void {
    this.#record.close();
    this.#derived?.close();
    this.#derived = null;
  }

  #synchronizeDerived(): void {
    if (this.#derived === null) return;
    const authoritative = [...this.#record.query({})].reverse();
    const indexed = [...this.#derived.query({})].reverse();
    if (indexed.length > authoritative.length || indexed.some((record, index) => !sameRecord(record, authoritative[index]!))) {
      throw new HarknessError("HK101", "derived audit index is not a prefix of the Writ record desk");
    }
    for (const record of authoritative.slice(indexed.length)) this.#derived.append(record);
  }
}
