import { renown, payload } from "./renown.js";

export interface ScopeBinding {
  readonly run: string;
  readonly principal: string;
  readonly workspace: string;
  readonly scope: string;
  readonly policyDigest: string;
  readonly groundingRevision: string;
}
export interface Call {
  readonly binding: ScopeBinding;
  readonly request: string;
  readonly method: "context" | "read" | "search" | "write" | "import" | "check" | "history" | "model" | "save-session" | "finish" | "scope";
  readonly params: Record<string, unknown>;
}
export interface Reply { readonly ok: boolean; readonly status: "ok" | "denied" | "failed" | "pending"; readonly value?: unknown; readonly error?: string; readonly binding?: ScopeBinding }
export interface ControllerTransport { call(call: Call): Promise<Reply> }
export function encodeCall(call: Call): string { return renown("This request is bound to the approved Harkness scope and one run.", ["request", "scope"], call); }
export function decodeCall(text: string): Call {
  const call = payload<Call>(text, ["request", "scope"]);
  const methods = ["context", "read", "search", "write", "import", "check", "history", "model", "save-session", "finish", "scope"];
  if (!call || !methods.includes(call.method) || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(call.request) || !call.params || typeof call.params !== "object" || Array.isArray(call.params)) throw new Error("invalid scoped request");
  if (!call.binding || ["run", "principal", "workspace", "scope", "policyDigest", "groundingRevision"].some(key => typeof call.binding[key as keyof ScopeBinding] !== "string")) throw new Error("missing Harkness binding");
  return call;
}
export function encodeReply(reply: Reply): string { return renown(reply.error ?? "The controller completed this scoped request.", ["response", reply.status], reply); }
export function decodeReply(text: string): Reply { return payload<Reply>(text, ["response"]); }

/** {<One JSON string frames one complete Renown document. Framing never introduces a second semantic record format. ^contract ^transport>} */
export const frame = (document: string): string => `${JSON.stringify(document)}\n`;
export const unframe = (line: string): string => { const value = JSON.parse(line); if (typeof value !== "string") throw new Error("Renown frame expected"); return value; };
