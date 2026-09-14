import { compare, parseRational } from "./rational.ts";
import { replayTide, type WillTideReader } from "./tide.ts";
import { openDatabase } from "@soverain/soverain-sqlite";
import { validateWillEvent } from "./contracts.ts";
import { validateAttentionEvent } from "./attention.ts";
import type { MeshWillAdapter, MeshWillEvaluation } from "../../../packages/trust-core/src/will-view.ts";

const value = (view: MeshWillEvaluation) => {
  if (typeof view.exactValue !== "string" || view.exactValue.length > 4096) throw new Error("WILL_MESH_VALUE_INVALID");
  const parts = view.exactValue.split("/");
  if (parts.length !== 2) throw new Error("WILL_MESH_VALUE_INVALID");
  return parseRational({ numerator: parts[0]!, denominator: parts[1]! });
};

function orderViews(resources: readonly string[], evaluatorHouse: string, evaluations: readonly MeshWillEvaluation[], editionBound: boolean): readonly string[] {
  if (!evaluatorHouse) throw new Error("WILL_MESH_EVALUATOR_REQUIRED");
  const selected = new Map<string, MeshWillEvaluation>();
  for (const evaluation of evaluations) {
    value(evaluation);
    if (evaluation.evaluatorHouse !== evaluatorHouse || evaluation.status !== "complete") continue;
    const key = editionBound ? `${evaluation.resource}?rev=${evaluation.principleDigest}` : evaluation.resource;
    const previous = selected.get(key), time = Date.parse(evaluation.asOf);
    if (!Number.isFinite(time)) throw new Error("WILL_MESH_TIME_INVALID");
    if (previous && Date.parse(previous.asOf) === time && (previous.tide !== evaluation.tide || previous.exactValue !== evaluation.exactValue)) throw new Error("WILL_MESH_TIDE_AMBIGUOUS");
    if (!previous || Date.parse(previous.asOf) < time) selected.set(key, evaluation);
  }
  return [...resources].sort((left, right) => {
    const a = selected.get(left), b = selected.get(right);
    if (!a || !b) return a ? -1 : b ? 1 : 0;
    return -compare(value(a), value(b));
  });
}

/** {<Order only publisher-released historical views, bound to the exact public edition and selected house. Canonical rational comparison is shared with local Will; this public comparator does not assert independent replay or contact a private evaluator ledger. ^contract ^public-will ^exact-rational>} */
export function orderPublishedMeshWill(resources: readonly string[], evaluatorHouse: string, evaluations: readonly MeshWillEvaluation[]): readonly string[] {
  return orderViews(resources, evaluatorHouse, evaluations, true);
}

/** {<Will remains derived evidence about a principle under one evaluator principal. This adapter exposes existing tide results and canonical exact-rational ordering; it never mints value or grants a runtime capability. The public export is part of the protected mesh candidate. ^contract ^will>} */
export function createMeshWillAdapter(reader?: WillTideReader): MeshWillAdapter {
  return {
    project(resource, evaluatorHouse, input) {
      if (!reader) throw new Error("WILL_MESH_REPLAY_STORE_REQUIRED");
      const tideId = typeof input === "string" ? input : (input as { tideId?: unknown })?.tideId;
      if (typeof tideId !== "string") throw new Error("WILL_MESH_TIDE_REQUIRED");
      const replay = replayTide(reader, tideId);
      if (!replay.identical) throw new Error("WILL_MESH_REPLAY_CHANGED");
      const tide = replay.recomputed;
      if (tide.evaluatorPrincipal !== evaluatorHouse) throw new Error("WILL_MESH_EVALUATOR_MISMATCH");
      const exact = parseRational(tide.will);
      return Object.freeze({ schema: "trust-will-view@1", resource, evaluatorHouse, tide: tide.tideId, asOf: tide.asOf, principle: tide.principle.handle, principleRevision: tide.principle.revision, principleDigest: tide.principle.digest, status: tide.status, exactValue: `${exact.numerator}/${exact.denominator}`, verification: "canonical-replay" });
    },
    order(resources, evaluatorHouse, evaluations) {
      return orderViews(resources, evaluatorHouse, evaluations.filter(input => input.evaluatorHouse === evaluatorHouse).map(input => this.project(input.resource, evaluatorHouse, input.tide)), false);
    },
  };
}

/** {<The native bridge reads the existing canonical Will ledger through the canonical SQLite export. It performs no migration, insertion, implicit evaluation, or value minting. Its SELECTs implement WillTideReader, preserving the store's event order and validation. ^contract ^read-only-will>} */
export function openMeshWillAdapter(path: string): MeshWillAdapter {
  const db = openDatabase(path, { readonly: true, create: false });
  if (db.userVersion() !== 5) { db.close(); throw new Error("WILL_MESH_STORE_VERSION_UNSUPPORTED"); }
  const reader: WillTideReader = {
    tideById(tideId) { const row = db.prepare("SELECT payload_json FROM tides WHERE tide_id = ?").get(tideId); return row ? String(row.payload_json) : null; },
    events(filter = {}) {
      const principal = filter.evaluatorPrincipal;
      if (!principal) throw new Error("WILL_MESH_EVALUATOR_REQUIRED");
      const permitted = filter.maximumSensitivity === "public" ? ["public"] : filter.maximumSensitivity === "internal" ? ["public", "internal"] : ["public", "internal", "restricted"];
      return db.prepare("SELECT payload_json FROM evidence_events WHERE evaluator_principal = ? ORDER BY emitter, emitter_sequence, event_id").all(principal).map(row => validateWillEvent(JSON.parse(String(row.payload_json)))).filter(event => permitted.includes(event.visibility.sensitivity));
    },
    attentionEvents(principal) { return db.prepare("SELECT payload_json FROM attention_events WHERE evaluator_principal = ? ORDER BY observed_at, emitter, emitter_sequence").all(principal).map(row => validateAttentionEvent(JSON.parse(String(row.payload_json)))); },
  };
  return { ...createMeshWillAdapter(reader), close: () => db.close() };
}

/** {<Material influences, exact source pins, clauses, relation, and rationale are declared in fleet/type-change-proposals/wholenest-sovereign-mesh-influences.rn. They include will's ratified 2026-08-31 constitution and b&w-thinking, machine handle b-and-w-thinking, def-v4, digest 2ff39e613c6ca89dd6575f64e4203a612d93fc67b0ba3fbc56b8cb1261099827. This read adapter clarifies display and ranking without changing evaluation. Frozen audit and browser verification remain incomplete. ^influence ^provenance ^incomplete>} */
