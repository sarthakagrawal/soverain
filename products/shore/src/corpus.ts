/** Consent grants and clean-room packet materialization over public Writ reads. */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  desk,
  libraryState,
  openLibrary,
  readBlobText,
  readDeskStore,
  snapshotDeskAt,
  systemGitRunner,
} from "@soverain/writ-core";
import { canonicalJson, digestRecord, sha256 } from "./canonical.js";
import type { CorpusGrant } from "./contracts.js";
import { validateRecord } from "./contracts.js";

export interface GrantDeskInput {
  readonly root: string;
  readonly desk: string;
}

export interface CreateGrantInput {
  readonly name: string;
  readonly desks: readonly GrantDeskInput[];
  readonly enforcement?: "advisory" | "native";
  readonly modelEgress?: CorpusGrant["modelEgress"];
  readonly now: string;
}

export interface PacketDocument {
  readonly root: string;
  readonly desk: string;
  readonly commit: string;
  readonly path: string;
  readonly blobSha: string;
  readonly text: string;
}

export interface ModelPacket {
  readonly schema: "shore/model-packet@1";
  readonly grantId: string;
  readonly documents: readonly PacketDocument[];
  readonly digest: string;
}

export interface MaterializedPacket {
  readonly packet: ModelPacket;
  readonly directory: string;
  readonly path: string;
  dispose(): void;
}

function checkedGrant(value: unknown): CorpusGrant {
  return validateRecord("shore/corpus-grant@1", value) as CorpusGrant;
}

export function createCorpusGrant(input: CreateGrantInput): CorpusGrant {
  if (input.desks.length === 0) throw new Error("a Shore corpus grant must name at least one Writ desk");
  if (input.enforcement === "native") {
    throw new Error("native Shore containment is unavailable until the M12 Linux broker is implemented and verified");
  }
  const grants = input.desks.map((selected) => {
    const root = resolve(selected.root);
    const opened = openLibrary(root, systemGitRunner);
    if (!opened.ok) throw new Error(opened.errors.map((error) => error.message).join("; "));
    const sourceState = libraryState(opened.library);
    if (!sourceState.clean) throw new Error(`Writ library ${root} must be clean before Shore can freeze a corpus grant`);
    const store = readDeskStore(opened.library);
    if (!store.ok) throw new Error(store.errors.map((error) => error.message).join("; "));
    const entry = store.store.desks.find((candidate) => candidate.name === selected.desk);
    if (entry === undefined) throw new Error(`Writ desk ${JSON.stringify(selected.desk)} is not defined at ${root}`);
    const definition = desk({ name: entry.name, rule: entry.rule, guidance: entry.guidance });
    const current = sourceState.head;
    if (current === null) throw new Error(`desk ${entry.name} has no committed snapshot`);
    const snapshot = snapshotDeskAt(opened.library, definition, current);
    if (!snapshot.ok) throw new Error(snapshot.errors.map((error) => error.message).join("; "));
    return Object.freeze({
      root,
      desk: entry.name,
      definitionDigest: snapshot.snapshot.definitionDigest,
      treeRef: current,
      snapshotDigest: snapshot.snapshot.digest,
      members: snapshot.snapshot.members.length,
    });
  });
  grants.sort((left, right) => left.root.localeCompare(right.root) || left.desk.localeCompare(right.desk));
  const modelEgress = input.modelEgress ?? { mode: "none" as const, provider: null, model: null };
  const identity = digestRecord({ name: input.name, desks: grants, enforcement: input.enforcement ?? "advisory", modelEgress });
  return checkedGrant({
    schema: "shore/corpus-grant@1",
    grantId: `grant:${identity}`,
    name: input.name,
    desks: grants,
    enforcement: input.enforcement ?? "advisory",
    modelEgress,
    createdAt: input.now,
    revokedAt: null,
  });
}

export function materializePacket(grant: CorpusGrant): MaterializedPacket {
  if (grant.revokedAt !== null) throw new Error(`grant ${grant.grantId} is revoked`);
  const documents: PacketDocument[] = [];
  for (const selected of grant.desks) {
    const opened = openLibrary(selected.root, systemGitRunner);
    if (!opened.ok) throw new Error(opened.errors.map((error) => error.message).join("; "));
    const store = readDeskStore(opened.library);
    if (!store.ok) throw new Error(store.errors.map((error) => error.message).join("; "));
    const entry = store.store.desks.find((candidate) => candidate.name === selected.desk);
    if (entry === undefined) throw new Error(`granted desk ${selected.desk} no longer exists`);
    const definition = desk({ name: entry.name, rule: entry.rule, guidance: entry.guidance });
    const snapshot = snapshotDeskAt(opened.library, definition, selected.treeRef);
    if (!snapshot.ok) throw new Error(snapshot.errors.map((error) => error.message).join("; "));
    if (snapshot.snapshot.digest !== selected.snapshotDigest || snapshot.snapshot.definitionDigest !== selected.definitionDigest) {
      throw new Error(`granted desk ${selected.desk} no longer verifies against its snapshot`);
    }
    for (const member of snapshot.snapshot.members) {
      const blob = readBlobText(opened.library, member.blobSha);
      if (!blob.ok) throw new Error(blob.errors.map((error) => error.message).join("; "));
      documents.push(Object.freeze({
        root: selected.root,
        desk: selected.desk,
        commit: selected.treeRef,
        path: member.path,
        blobSha: member.blobSha,
        text: blob.text,
      }));
    }
  }
  documents.sort((left, right) => left.root.localeCompare(right.root) || left.path.localeCompare(right.path));
  const body = { schema: "shore/model-packet@1" as const, grantId: grant.grantId, documents };
  const packet = Object.freeze({ ...body, documents: Object.freeze(documents), digest: digestRecord(body) });
  const directory = mkdtempSync(join(tmpdir(), "shore-packet-"));
  const path = join(directory, `${packet.digest}.json`);
  writeFileSync(path, `${canonicalJson(packet)}\n`, { encoding: "utf8", mode: 0o600 });
  return Object.freeze({
    packet,
    directory,
    path,
    dispose: () => rmSync(directory, { recursive: true, force: true }),
  });
}

export function verifyPacket(path: string): ModelPacket {
  const value = JSON.parse(readFileSync(path, "utf8")) as ModelPacket;
  const { digest, ...body } = value;
  if (sha256(canonicalJson(body)) !== digest) throw new Error("model packet digest mismatch");
  return value;
}
