import type { AssistantMessage, Context } from "@earendil-works/pi-ai";
import { VersionedWorkspace, type WorkspaceEdit } from "@soverain/writ-core";
import { recallScoped } from "@soverain/renown-recall";
import { ScopeAuthority, ScopeDenied } from "./scope.js";
import { encodeCall, type Call, type ControllerTransport, type Reply } from "./protocol.js";
import { parseRenown, payload, project, renown, sha256, validateEdit } from "./renown.js";
import { evaluateMemoir, reflection } from "./memoir.js";

export interface CheckEvidence { readonly status: "passed" | "failed"; readonly stdout: string; readonly stderr: string; readonly exitCode: number | null; readonly nativeSpecDigest: string; readonly sourceDigest?: string; readonly generated?: readonly { path: string; content: string; digest: string; executable: boolean }[] }
export interface ControllerOptions {
  readonly workspace: VersionedWorkspace;
  readonly authority: ScopeAuthority;
  readonly temporaryDirectory: string;
  readonly model: (id: string, context: Context, settings: Record<string, unknown>, authorize: () => void) => Promise<AssistantMessage>;
  readonly check: (id: string, authorize: () => void) => Promise<CheckEvidence>;
  readonly assertWritable: (path: string) => void;
  readonly now?: () => number;
}
const text = (value: unknown, label: string): string => { if (typeof value !== "string" || value.length > 2_000_000) throw new Error(`${label} must be bounded text`); return value; };
const utf8 = (value: Uint8Array): string => new TextDecoder("utf8", { fatal: true }).decode(value);

export class Controller implements ControllerTransport {
  private queue: Promise<unknown> = Promise.resolve();
  private readonly now: () => number;
  constructor(readonly options: ControllerOptions) { this.now = options.now ?? Date.now; }
  call(call: Call): Promise<Reply> {
    const result = this.queue.then(() => this.perform(call));
    this.queue = result.catch(() => undefined); return result;
  }
  private path(name: string): string { return `records/pi/${this.options.authority.binding.run}/${name}.rn`; }
  private read(path: string) {
    this.options.authority.allows(path);
    return this.options.workspace.read(path);
  }
  private persist(request: string, path: string, source: string): void {
    const { workspace, authority } = this.options;
    parseRenown(source);
    const before = workspace.read(path);
    authority.allows(path, before.expected === null ? "fs.create" : "fs.write");
    this.options.assertWritable(path);
    const versionPath = this.path(`versions/${request}`);
    authority.allows(versionPath, "fs.create");
    this.options.assertWritable(versionPath);
    if (before.expected !== null && workspace.history(path).some(version => version.request === request)) {
      if (utf8(before.content) !== source) throw new Error("persistent request content changed on resume");
      return;
    }
    workspace.transact(request, [{ path, expected: before.expected, content: Buffer.from(source) }]);
    authority.refresh();
  }
  private async perform(call: Call): Promise<Reply> {
    const { authority, workspace } = this.options;
    try { authority.assert(call); } catch (error) { return { ok: false, status: "denied", error: String(error), binding: authority.binding }; }
    if (workspace.completionState() === "complete" && (call.method === "scope" || call.method === "history")) {
      const value = call.method === "scope" ? authority.approved : (() => { const path = text(call.params["path"], "path"); authority.allows(path); return workspace.history(path); })();
      return { ok: true, status: "ok", value, binding: authority.binding };
    }
    const checkAuthorization = () => authority.assert({ ...call, binding: authority.binding });
    const fingerprint = sha256(JSON.stringify({ method: call.method, params: call.params, scope: authority.approved }));
    const recordPath = this.path(`calls/${call.request}`);
    if (call.method !== "finish") {
      const saved = workspace.read(recordPath);
      if (saved.expected !== null) {
        const prior = payload<{ fingerprint: string; reply: Reply }>(utf8(saved.content), ["interaction"]);
        if (prior.fingerprint !== fingerprint) return { ok: false, status: "denied", error: "request id was reused for different input", binding: authority.binding };
        return { ...prior.reply, binding: authority.binding };
      }
    }
    let reply: Reply;
    try {
      const p = call.params;
      switch (call.method) {
        case "scope": reply = { ok: true, status: "ok", value: { approved: authority.approved, manifest: authority.grounded.manifest } }; break;
        case "context": {
          const pending = workspace.read(this.path("delivery"));
          if (pending.expected !== null) {
            const saved = payload<{ result: string; status: string }>(utf8(pending.content), ["delivery"]);
            const completed = await this.finish({ ...call, method: "finish", params: saved });
            return completed.status === "pending" ? completed : { ok: true, status: "ok", value: { completed }, binding: authority.binding };
          }
          const sources = authority.approved.instructions.map(path => project(path, utf8(this.read(path).content)));
          const observations = authority.approved.corpus.filter(path => path.endsWith("memoir.rn")).map(path => {
            const source = utf8(this.read(path).content); return { path, source, evaluation: evaluateMemoir(source, this.now()) };
          });
          const session = workspace.read(this.path("session"));
          reply = { ok: true, status: "ok", value: { sources, observations, session: session.expected === null ? null : payload(utf8(session.content), ["session"]) } }; break;
        }
        case "read": {
          const path = text(p["path"], "path"); const file = this.read(path);
          reply = { ok: true, status: "ok", value: { path, expected: file.expected, mode: file.mode, content: project(path, utf8(file.content)) } }; break;
        }
        case "search": {
          const question = text(p["question"], "question");
          const documents = authority.approved.corpus.map(path => { const content = utf8(this.read(path).content); return { path, renown: path.endsWith(".rn") ? content : project(path, content), sourceDigest: sha256(content) }; });
          const found = recallScoped({ documents, question, temporaryDirectory: this.options.temporaryDirectory, authorizeRead: path => { checkAuthorization(); authority.allows(path); } });
          if (found.debt.length) this.persist(`debt-${call.request}`, this.path(`retrieval/${call.request}`), renown("Text search found material absent from structured recall. Add the named rags to the attributed spans when authorized.", ["search-debt", "missing-rag", "evidence"], found.debt));
          reply = { ok: true, status: "ok", value: found }; break;
        }
        case "write": {
          const path = text(p["path"], "path");
          if (path.startsWith("records/pi/")) throw new Error("controller record paths are reserved");
          const content = p["content"] === null ? null : text(p["content"], "content");
          const expected = p["expected"] === null ? null : text(p["expected"], "expected");
          authority.allows(path, content === null ? "fs.delete" : expected === null ? "fs.create" : "fs.write");
          this.options.assertWritable(path);
          authority.allows(this.path(`versions/write-${call.request}`), "fs.create");
          if (content !== null) validateEdit(path, content);
          const edit: WorkspaceEdit = { path, expected, content: content === null ? null : Buffer.from(content), ...(p["executable"] === undefined ? {} : { mode: p["executable"] === true ? 0o100755 : 0o100644 }) };
          const receipt = workspace.transact(`write-${call.request}`, [edit]); authority.refresh();
          reply = { ok: true, status: "ok", value: receipt }; break;
        }
        case "import": {
          const sourceRequest = text(p["checkRequest"], "check request");
          if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(sourceRequest)) throw new Error("invalid generated artifact reference");
          const path = text(p["path"], "path");
          if (path.startsWith("records/pi/")) throw new Error("controller records are reserved");
          const evidence = payload<CheckEvidence>(utf8(this.read(this.path(`checks/${sourceRequest}`)).content), ["verification"]);
          const artifact = evidence.generated?.find(item => item.path === path);
          if (!artifact || sha256(artifact.content) !== artifact.digest) throw new Error("generated artifact digest mismatch or absent artifact");
          const expected = p["expected"] === null ? null : text(p["expected"], "expected");
          authority.allows(path, expected === null ? "fs.create" : "fs.write");
          authority.allows(this.path(`versions/import-${call.request}`), "fs.create");
          this.options.assertWritable(path); validateEdit(path, artifact.content);
          const receipt = workspace.transact(`import-${call.request}`, [{ path, expected, content: Buffer.from(artifact.content), mode: artifact.executable ? 0o100755 : 0o100644 }]);
          authority.refresh(); reply = { ok: true, status: "ok", value: receipt }; break;
        }
        case "check": {
          const id = text(p["id"], "check identifier");
          if (!authority.approved.checks.includes(id)) throw new ScopeDenied("check is outside approved scope");
          authority.allows(`checks/${id}`, "proc.exec");
          const sourceDigest = workspace.sourceDigest();
          const evidence = { ...await this.options.check(id, checkAuthorization), sourceDigest };
          if (workspace.sourceDigest() !== sourceDigest) throw new Error("source changed while verification was running");
          this.persist(`check-${call.request}`, this.path(`checks/${call.request}`), renown("Trusted native execution supplies this check outcome.", ["verification", "evidence"], { ...evidence, check: id }));
          reply = { ok: evidence.status === "passed", status: evidence.status === "passed" ? "ok" : "failed", value: evidence }; break;
        }
        case "history": reply = { ok: true, status: "ok", value: (() => { const path = text(p["path"], "path"); authority.allows(path); return workspace.history(path); })() }; break;
        case "model": {
          const id = text(p["id"], "model identifier");
          if (!authority.approved.models.includes(id)) throw new ScopeDenied("model is outside approved scope");
          authority.allows(`models/${id}`, "proc.exec");
          for (const path of authority.approved.instructions) authority.allows(path);
          const context = p["context"] as Context;
          parseRenown(context.systemPrompt ?? "");
          for (const message of context.messages) {
            if (typeof message.content === "string") parseRenown(message.content);
            else for (const part of message.content) if (part.type === "text") parseRenown(part.text);
          }
          const value = await this.options.model(id, context, (p["settings"] ?? {}) as Record<string, unknown>, checkAuthorization);
          checkAuthorization(); reply = { ok: true, status: "ok", value }; break;
        }
        case "save-session": {
          const session = text(p["session"], "session"); parseRenown(session, ["session"]);
          this.persist(`session-${call.request}`, this.path("session"), session);
          reply = { ok: true, status: "ok", value: { digest: sha256(session) } }; break;
        }
        case "finish": return await this.finish(call);
      }
    } catch (error) {
      if (call.method === "finish") return { ok: false, status: "pending", error: String(error), binding: authority.binding };
      reply = { ok: false, status: error instanceof ScopeDenied ? "denied" : "failed", error: String(error) };
    }
    try {
      checkAuthorization();
      this.persist(`call-${call.request}`, recordPath, renown("This scoped interaction records the request, response and its actual status.", ["interaction", "scope", "evidence"], { fingerprint, request: encodeCall(call), reply }));
    } catch (error) { return { ok: false, status: "pending", error: `Interaction persistence pending: ${String(error)}`, binding: authority.binding }; }
    return { ...reply, binding: authority.binding };
  }
  private async finish(call: Call): Promise<Reply> {
    const { workspace, authority } = this.options;
    const source = text(call.params["result"], "result"); parseRenown(source, ["result"]);
    let status = call.params["status"];
    if (status !== "passed" && status !== "failed") throw new Error("result status must be explicit");
    const deliveryPath = this.path("delivery");
    const prior = workspace.read(deliveryPath);
    if (prior.expected === null) {
      const finishPath = this.path("finish-intent");
      const previousIntent = workspace.read(finishPath);
      if (previousIntent.expected === null) this.persist("finish-intent", finishPath, renown("This finish intent pins result bytes, status and observation time before delivery records are written.", ["finish-intent", "scope"], { result: source, status, at: this.now(), metrics: call.params["metrics"] ?? {} }));
      const intent = payload<{ result: string; status: string; at: number; metrics: unknown }>(utf8(workspace.read(finishPath).content), ["finish-intent"]);
      if (intent.result !== source || intent.status !== status) throw new Error("finish intent changed on resume");
      this.persist("final-result", this.path("result"), source);
      const checks = workspace.versionedPaths().filter(path => path.startsWith(this.path("checks").slice(0, -3) + "/"));
      const observed = checks.map(path => payload<CheckEvidence & { check: string }>(utf8(this.read(path).content), ["verification"]));
      /** {<Verification attests the source snapshot, excluding this run's controller records. Every persistent task edit requires a current non-canary check; an older passing status cannot validate later bytes. ^invariant ^verification-freshness>} */
      const currentSource = workspace.sourceDigest();
      const evidence = [...new Map(observed.map(value => [value.check, value])).values()].map(value => ({ ...value, current: value.check === "native-escape" || value.sourceDigest === currentSource }));
      const confirmed = evidence.length > 0;
      const edited = workspace.versionedPaths().some(path => !path.startsWith(`records/pi/${authority.binding.run}/`));
      if (evidence.some(e => e.status === "failed" || !e.current) || (edited && !evidence.some(e => e.check !== "native-escape" && e.status === "passed" && e.current))) status = "failed";
      const memoir = reflection(authority.binding.run, intent.at, { confirmed, passed: status === "passed", evidence: JSON.stringify(evidence) });
      this.persist("final-memoir", this.path("memoir"), memoir);
      const evaluation = evaluateMemoir(memoir, intent.at + 1000);
      this.persist("final-evaluation", this.path("evaluation"), renown("This memoir and tide are reproducible advisory evaluations; they grant no authority.", ["memoir", "tide", "advisory"], evaluation));
      this.persist("final-delivery", deliveryPath, renown("Delivery remains pending until Writ verifies its CompletionReturn checkpoint.", ["delivery", "checkpoint", "scope"], { result: source, status, scope: authority.approved.id, policyDigest: authority.binding.policyDigest, metrics: intent.metrics, verification: evidence }));
    }
    const delivery = payload<{ result: string; status: string; metrics: unknown; verification: unknown }>(utf8(workspace.read(deliveryPath).content), ["delivery"]);
    if (delivery.result !== source) throw new Error("pending delivery differs from resumed result");
    status = delivery.status;
    authority.assert({ ...call, binding: authority.binding });
    try {
      const checkpoint = workspace.checkpoint("completion-return", renown(`CompletionReturn for ${authority.binding.run}; result status ${status}.`, ["checkpoint", "completion-return", "result"]));
      return { ok: status === "passed", status: status === "passed" ? "ok" : "failed", value: { result: source, status, ...checkpoint, metrics: delivery.metrics, verification: delivery.verification, witness: workspace.witnessReport() }, binding: authority.binding };
    } catch (error) { return { ok: false, status: "pending", error: String(error), binding: authority.binding }; }
  }
}
