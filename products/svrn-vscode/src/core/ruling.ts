import type { Diagnostic } from "./config.js";
import type { DecisionRecord } from "./records.js";

export interface RulingRequest {
  readonly text: string;
  readonly record: DecisionRecord;
  readonly verdict: "yes" | "no" | "alternative" | "answer";
  readonly words?: string;
  readonly decider: string;
  readonly date: string;
  readonly format?: "three-way" | "free";
  readonly trusted?: boolean;
  readonly expectedSource?: string;
}

export type RulingResult = { readonly ok: true; readonly text: string } | { readonly ok: false; readonly diagnostic: Diagnostic };

export function applyRuling(_request: RulingRequest): RulingResult {
  if (_request.trusted === false) return { ok: false, diagnostic: { class: "untrusted", message: "rulings are disabled in untrusted workspaces" } };
  if (_request.record.status !== "open") return { ok: false, diagnostic: { class: "not-open", message: `decision ${_request.record.id} is not open` } };
  if (_request.verdict !== "answer" && (_request.verdict === "yes" || _request.verdict === "no") && _request.record.recommendation.trim().toLowerCase() === "none") return { ok: false, diagnostic: { class: "no-recommendation", message: `decision ${_request.record.id} has no recommendation` } };
  if ((_request.verdict === "alternative" || _request.verdict === "answer") && (_request.words ?? "").trim() === "") return { ok: false, diagnostic: { class: "empty-alternative", message: "a written answer is required" } };
  if (_request.expectedSource !== undefined && _request.text !== _request.expectedSource) return { ok: false, diagnostic: { class: "stale", message: "the document changed since the decision was read" } };
  const current = Buffer.from(_request.text).subarray(_request.record.startByte, _request.record.endByte).toString("utf8");
  if (current !== _request.record.source) return { ok: false, diagnostic: { class: "stale", message: "the decision bytes changed since scan" } };
  const words = (_request.words ?? "").trim();
  const answer = _request.verdict === "answer" || _request.format === "free"
    ? `answer: (${_request.decider}, ${_request.date}) ${words}`
    : `answer: ${_request.verdict} — (${_request.decider}, ${_request.date})${words === "" ? "" : ` ${words}`}`;
  const ruled = current.replace(/^status: open$/m, "status: answered").replace(/^answer:.*$/m, answer);
  const before = Buffer.from(_request.text).subarray(0, _request.record.startByte).toString("utf8");
  const after = Buffer.from(_request.text).subarray(_request.record.endByte).toString("utf8");
  return { ok: true, text: `${before}${ruled}${after}` };
}
