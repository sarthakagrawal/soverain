/** One-way importer for the self-contained Mita prototype. Raw quotations remain local. */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  commitPaths,
  desk,
  generateDesksModule,
  readDeskStore,
  snapshotDesk,
  snapshotDeskAt,
  upsertDesk,
  writeDeskStore,
} from "@soverain/writ-core";
import { canonicalJson, digestRecord, sha256 } from "./canonical.js";
import type { CorpusGrant, Evidence, Reading, Resolution, ShoreStatement } from "./contracts.js";
import { validateRecord } from "./contracts.js";
import { evidenceSnapshotDigest, persistEvidence } from "./evidence.js";
import { ensurePropositionCards, propositionHandle, propositionVersion } from "./reading.js";
import { createResolution, persistResolution } from "./resolution.js";
import { ShoreStore } from "./store.js";

interface LegacyProvenance {
  readonly sourceId: string;
  readonly ref: string;
  readonly date: string;
  readonly quote: string;
}

interface LegacyStatement {
  readonly id: string;
  readonly proposition: string;
  readonly scope: string;
  readonly role: "anchor" | "wager";
  readonly provenance: readonly LegacyProvenance[];
  readonly confidence: number;
  readonly band: ShoreStatement["band"];
  readonly why: string;
}

interface LegacyReport {
  readonly reportId: string;
  readonly subjectId: string;
  readonly generatedAt: string;
  readonly scorerVersion: string;
  readonly statements: readonly LegacyStatement[];
}

function seconds(value: string): string {
  return new Date(value).toISOString().replace(/\.\d{3}Z$/, "Z");
}

function shoreFacingLegacyId(value: string): string {
  return value.replace(/mita/gi, "shore");
}

export function parseLegacyHtml(html: string): LegacyReport {
  const match = /const REPORT = (\{[\s\S]*?\});\s*\nconst S = REPORT\.statements;/.exec(html);
  if (match?.[1] === undefined) throw new Error("legacy Shore artifact contains no REPORT object");
  const report = JSON.parse(match[1]) as LegacyReport;
  if (!Array.isArray(report.statements) || typeof report.reportId !== "string") throw new Error("legacy REPORT has an invalid shape");
  return report;
}

interface LedgerSpan {
  readonly statementId: string;
  readonly provenance: LegacyProvenance;
  readonly startByte: number;
  readonly endByte: number;
}

function writeLedger(store: ShoreStore, report: LegacyReport): { readonly spans: readonly LedgerSpan[]; readonly commit: string; readonly blobSha: string } {
  let ledger = "# Imported legacy evidence\n\n";
  const spans: LedgerSpan[] = [];
  for (const statement of report.statements) {
    for (const provenance of statement.provenance) {
      const heading = `## ${statement.id} · ${provenance.sourceId} · ${provenance.ref} · ${provenance.date}\n\n`;
      ledger += heading;
      const startByte = Buffer.byteLength(ledger, "utf8");
      ledger += provenance.quote;
      const endByte = Buffer.byteLength(ledger, "utf8");
      ledger += "\n\n";
      spans.push(Object.freeze({ statementId: statement.id, provenance, startByte, endByte }));
    }
  }
  const relativeLedger = "legacy/source-ledger.md";
  mkdirSync(join(store.root, "legacy"), { recursive: true });
  writeFileSync(join(store.root, relativeLedger), ledger, "utf8");
  const committed = commitPaths(store.library, [relativeLedger], {
    verb: "track",
    subject: "import legacy evidence ledger",
    meta: { source: report.reportId },
  });
  if (!committed.ok) throw new Error(committed.errors.map((error) => error.message).join("; "));
  const ledgerDesk = desk({ name: "shore-legacy-ledger", pattern: relativeLedger, guidance: "The exact legacy evidence ledger." });
  const snapshot = snapshotDeskAt(store.library, ledgerDesk, committed.commitId);
  if (!snapshot.ok) throw new Error(snapshot.errors.map((error) => error.message).join("; "));
  const blobSha = snapshot.snapshot.members.find((member) => member.path === relativeLedger)?.blobSha;
  if (blobSha === undefined) throw new Error("committed legacy ledger is absent from its Writ snapshot");
  return { spans: Object.freeze(spans), commit: committed.commitId, blobSha };
}

function ensureLegacyDesk(store: ShoreStore) {
  const definition = desk({ name: "shore-legacy", pattern: "legacy/**", guidance: "Evidence imported from a legacy Shore artifact." });
  const current = readDeskStore(store.library);
  if (!current.ok) throw new Error(current.errors.map((error) => error.message).join("; "));
  const stored = upsertDesk(current.store, definition);
  writeDeskStore(store.library, stored);
  writeFileSync(join(store.root, "writ", "desks.ts"), generateDesksModule(stored), "utf8");
  const committed = commitPaths(store.library, ["writ/desks.json", "writ/desks.ts"], {
    verb: "desk-commit",
    subject: "define legacy import desk",
    meta: { desk: definition.name },
  });
  if (!committed.ok) throw new Error(committed.errors.map((error) => error.message).join("; "));
  const snapshot = snapshotDesk(store.library, definition);
  if (!snapshot.ok) throw new Error(snapshot.errors.map((error) => error.message).join("; "));
  return snapshot.snapshot;
}

export interface LegacyImportResult {
  readonly grant: CorpusGrant;
  readonly evidence: readonly Evidence[];
  readonly reading: Reading;
}

export function importLegacyHtml(store: ShoreStore, html: string): LegacyImportResult {
  const report = parseLegacyHtml(html);
  const existing = store.find<Reading & Record<string, unknown>>(
    "shore/reading@1",
    (reading) => reading.readingId === `legacy:${report.reportId}`,
  );
  if (existing !== null) {
    const grant = store.list<CorpusGrant & Record<string, unknown>>("shore/corpus-grant@1").find((candidate) => sha256(canonicalJson(candidate)) === existing.corpusGrantDigest);
    if (grant === undefined) throw new Error("legacy reading exists without its corpus grant");
    const evidence = store.list<Evidence & Record<string, unknown>>("shore/evidence@1").filter((record) => record.grantId === grant.grantId);
    return { grant, evidence, reading: existing };
  }
  const now = seconds(report.generatedAt);
  const ledger = writeLedger(store, report);
  const snapshot = ensureLegacyDesk(store);
  const grantBody = {
    name: `Legacy import: ${shoreFacingLegacyId(report.reportId)}`,
    desks: [{
      root: store.root,
      desk: snapshot.desk,
      definitionDigest: snapshot.definitionDigest,
      treeRef: snapshot.treeRef,
      snapshotDigest: snapshot.digest,
      members: snapshot.members.length,
    }],
    enforcement: "advisory" as const,
    modelEgress: { mode: "none" as const, provider: null, model: null },
  };
  const grant = validateRecord("shore/corpus-grant@1", {
    schema: "shore/corpus-grant@1",
    grantId: `grant:${digestRecord(grantBody)}`,
    ...grantBody,
    createdAt: now,
    revokedAt: null,
  }) as CorpusGrant;
  store.append("shore/corpus-grant@1", grant as unknown as Record<string, unknown>, "record legacy corpus grant");

  const evidence = ledger.spans.map((span) => {
    const source = {
      root: store.root,
      commit: ledger.commit,
      blobSha: ledger.blobSha,
      path: "legacy/source-ledger.md",
      startByte: span.startByte,
      endByte: span.endByte,
      quoteDigest: sha256(span.provenance.quote),
      eventDate: seconds(span.provenance.date).slice(0, 10),
    };
    const domain = report.statements.find((statement) => statement.id === span.statementId)?.scope ?? "general";
    const body = { grantId: grant.grantId, source, relation: "supports" as const, domain };
    return validateRecord("shore/evidence@1", {
      schema: "shore/evidence@1",
      evidenceId: `evidence:${digestRecord(body)}`,
      ...body,
      sourceCategory: "legacy-reading",
      domain,
      summary: `${span.provenance.sourceId} ${span.provenance.ref}`,
      createdAt: now,
    }) as Evidence;
  });
  persistEvidence(store, evidence);
  const byStatement = new Map<string, Evidence[]>();
  ledger.spans.forEach((span, index) => {
    const list = byStatement.get(span.statementId) ?? [];
    list.push(evidence[index]!);
    byStatement.set(span.statementId, list);
  });
  const statements: ShoreStatement[] = report.statements.map((legacy) => {
    const proposition = propositionVersion(legacy.proposition, propositionHandle(legacy.proposition));
    return {
      statementId: legacy.id,
      proposition,
      evidenceIds: (byStatement.get(legacy.id) ?? []).map((record) => record.evidenceId),
      supportStrength: Math.min(1, Math.max(0, legacy.confidence / 100)),
      bet: Math.min(0.95, Math.max(0.05, legacy.confidence / 100)),
      band: legacy.band,
      domain: legacy.scope,
      rationale: legacy.why,
      anchor: legacy.role === "anchor",
      competing: null,
    };
  });
  ensurePropositionCards(store, statements.map((statement) => statement.proposition));
  const evidenceDigest = evidenceSnapshotDigest(evidence);
  const months = [...new Set(evidence.map((record) => record.source.eventDate!.slice(0, 7)))].sort();
  const readingBody = {
    schema: "shore/reading@1" as const,
    readingId: `legacy:${report.reportId}`,
    subject: report.subjectId,
    corpusGrantDigest: sha256(canonicalJson(grant)),
    evidenceSnapshotDigest: evidenceDigest,
    scorerVersion: `legacy:${report.scorerVersion}`,
    judge: {
      provider: "recorded" as const,
      model: "legacy-unrecorded",
      promptVersion: "legacy",
      promptDigest: sha256("legacy prompt unavailable"),
      outputDigest: sha256(canonicalJson(report)),
      decoding: { temperature: "unknown", seed: null },
    },
    coverage: {
      visibleDesks: ["shore-legacy"],
      visiblePeriods: months,
      visibleMedia: ["legacy-reading"],
      visibleDomains: [...new Set(statements.map((statement) => statement.domain))].sort(),
      absent: ["The original source blobs and exact contradiction spans were unavailable to the importer."],
      excluded: [],
      band: "partial" as const,
    },
    statements,
    presentationSeed: sha256(report.reportId).slice(0, 32),
    sprintManifestDigest: sha256(`legacy:${report.reportId}:no-sprint-manifest`),
    generatedAt: now,
    lineage: { priorReadingSeal: null },
  };
  const reading = validateRecord("shore/reading@1", { ...readingBody, seal: sha256(canonicalJson(readingBody)) }) as Reading;
  store.append("shore/reading@1", reading as unknown as Record<string, unknown>, "import sealed legacy reading");
  return { grant, evidence: Object.freeze(evidence), reading };
}

interface LegacyAnswers {
  readonly reportId: string;
  readonly resolutions?: readonly { readonly statementId: string; readonly resolverId: string; readonly resolverRole: string; readonly verdict: string; readonly correctedText?: string; readonly note?: string; readonly resolvedAt?: string }[];
  readonly edits?: readonly { readonly statementId: string; readonly correctedText: string }[];
}

export function importLegacyAnswers(store: ShoreStore, reading: Reading, text: string, importedAt: string): readonly Resolution[] {
  const parsed = JSON.parse(text) as LegacyAnswers;
  if (reading.readingId !== `legacy:${parsed.reportId}`) throw new Error("legacy answers do not belong to this reading");
  const edits = new Map<string, string>();
  for (const edit of parsed.edits ?? []) {
    if (
      edit === null || typeof edit !== "object" ||
      typeof edit.statementId !== "string" ||
      typeof edit.correctedText !== "string" ||
      edit.correctedText.trim().length === 0 ||
      !reading.statements.some((statement) => statement.statementId === edit.statementId)
    ) continue;
    edits.set(edit.statementId, edit.correctedText.trim());
    store.appendDraft({
      readingSeal: reading.seal,
      statementId: edit.statementId,
      resolverId: "self",
      resolverRole: "self",
      correctedText: edit.correctedText.trim(),
      note: "",
      editKind: "clarify",
      updatedAt: importedAt,
    });
  }
  const records: Resolution[] = [];
  for (const legacy of parsed.resolutions ?? []) {
    const statement = reading.statements.find((candidate) => candidate.statementId === legacy.statementId);
    if (statement === undefined) continue;
    const verdict = legacy.verdict === "true" || legacy.verdict === "false" || legacy.verdict === "partly" ? legacy.verdict : "unclear";
    const correctedText = legacy.correctedText?.trim() || edits.get(legacy.statementId);
    const resolution = createResolution(store, {
      reading,
      statementId: statement.statementId,
      resolverId: legacy.resolverId || "self",
      resolverRole: legacy.resolverRole === "reader" ? "trusted-reader" : "self",
      verdict,
      ...(correctedText === undefined ? {} : { correctedText, editKind: "clarify" as const }),
      note: legacy.note ?? "",
      resolvedAt: legacy.resolvedAt === undefined ? importedAt : seconds(legacy.resolvedAt),
    });
    records.push(persistResolution(store, resolution));
  }
  return Object.freeze(records);
}

export function importLegacyFile(store: ShoreStore, path: string): LegacyImportResult {
  return importLegacyHtml(store, readFileSync(path, "utf8"));
}
