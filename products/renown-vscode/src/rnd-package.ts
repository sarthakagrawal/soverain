/**
 * VS Code product compatibility facade for the host-neutral `.rnd` engine.
 * New integrations should use `RndEngine` directly; these names keep the
 * extension's save-history and conformance seams stable during the v2 switch.
 */
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import {
  RND_DOCUMENT_SCHEMA,
  RND_LINEAGE_FILE,
  RND_REVISION_REF,
  RND_SEQUENCE_INDEX_FILE,
  RND_SEQUENCE_INDEX_SCHEMA,
  RndEngine,
  convertRnToRnd,
  createRnd,
  inspectUpdates,
  openRnd,
  parseLegacyGenerationManifest,
  parseLegacyPackageManifest,
  parseProjection,
  parseRndManifest,
  parseSequenceIndex,
  project,
  publishLegacyMigration,
  recordLooseHead,
  recoverRndTransactions,
  type IdentityResolution,
  type LegacyRndSnapshot,
  type MigrationPreview,
  type OpenRndSnapshot,
  type Outcome,
  type PlanPublishOptions,
  type Projection,
  type PublishPlan,
  type PublishPlanning,
  type PublishResult,
  type ReconcileRequired,
  type RndManifestV2,
  type RndMemberSnapshot,
  type RndSnapshot,
  type SequenceUpdate,
} from "../../../packages/renown-rnd/src/index.ts";

export {
  RND_DOCUMENT_SCHEMA,
  RND_LINEAGE_FILE,
  RND_REVISION_REF,
  RND_SEQUENCE_INDEX_FILE,
  RND_SEQUENCE_INDEX_SCHEMA,
  RndEngine,
  convertRnToRnd,
  createRnd,
  inspectUpdates,
  openRnd,
  parseProjection,
  parseRndManifest,
  parseSequenceIndex,
  project,
  publishLegacyMigration,
  recordLooseHead,
  recoverRndTransactions,
};
export type {
  IdentityResolution,
  LegacyRndSnapshot,
  MigrationPreview,
  OpenRndSnapshot,
  Outcome,
  PlanPublishOptions,
  Projection,
  PublishPlan,
  PublishPlanning,
  PublishResult,
  ReconcileRequired,
  RndManifestV2,
  RndMemberSnapshot,
  RndSnapshot,
  SequenceUpdate,
};

export type ReknownPackageOutcome<T> = Outcome<T>;
export type ReknownProjection = Projection;
export type ReknownSaveResult = PublishResult;

// Legacy parser exports are intentionally read-only migration aids.
export const parseReknownPackageManifest = parseLegacyPackageManifest;
export const parseReknownGenerationManifest = parseLegacyGenerationManifest;

const compatibilityEngine = new RndEngine();

export function readReknownPackage(path: string): Outcome<OpenRndSnapshot> {
  return compatibilityEngine.openRnd(path);
}

export function projectionForPackage(snapshot: OpenRndSnapshot): Projection {
  return project(snapshot);
}

export function sequencesFromProjection(text: string): Outcome<{ readonly title: string; readonly sequences: readonly string[] }> {
  return parseProjection(text);
}

export function saveReknownProjection(path: string, text: string, uuid: () => string = randomUUID): Outcome<PublishResult> {
  const opened = compatibilityEngine.openRnd(path);
  if (!opened.ok) return opened as Outcome<PublishResult>;
  if (opened.value.kind === "legacy") return { ok: false, message: "Legacy .rnd packages are read-only. Preview and run explicit migration first." };
  const planned = compatibilityEngine.planPublish(opened.value.token, text, {}, uuid);
  if (!planned.ok) return planned as Outcome<PublishResult>;
  if (planned.value.kind === "reconcile") return { ok: false, message: planned.value.message };
  return compatibilityEngine.publish(planned.value);
}

export function createReknownPackage(path: string, title: string, sources: readonly string[], uuid: () => string = randomUUID): Outcome<RndSnapshot> {
  return createRnd(path, title, sources, uuid);
}

/** Existing sources stay in place; composition is an explicit, non-destructive operation. */
export function adoptReknownPackage(path: string, title: string, looseFiles: readonly string[], uuid: () => string = randomUUID): Outcome<RndSnapshot> {
  try {
    return createRnd(path, title, looseFiles.map((file) => readFileSync(file, "utf8")), uuid);
  } catch (error) {
    return { ok: false, message: `Could not read selected .rn files (${error instanceof Error ? error.message : String(error)}).` };
  }
}
