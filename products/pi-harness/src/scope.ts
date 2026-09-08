import { ground, scope, orScope, compileTemplate, memorySink, type GroundedScope, type ScopeTemplateInput } from "@soverain/harkness-core";
import { LocalBroker } from "@soverain/harkness-run";
import type { ScopeBinding, Call } from "./protocol.js";
import { sha256, parseRenown } from "./renown.js";
import { randomUUID } from "node:crypto";

export interface ApprovedScope {
  readonly id: string;
  readonly principal: string;
  readonly workspace: string;
  readonly revision: string;
  readonly expiresAt: string;
  readonly instructions: readonly string[];
  readonly corpus: readonly string[];
  readonly models: readonly string[];
  readonly checks: readonly string[];
  readonly clauses: readonly ScopeTemplateInput[];
}
export class ScopeDenied extends Error {}
export class ScopeAuthority {
  readonly approved: ApprovedScope;
  private readonly approvalDigest: string;
  grounded: GroundedScope;
  binding: ScopeBinding;
  private readonly broker: LocalBroker;
  constructor(approved: ApprovedScope, readonly root: string, run: string, private readonly current: () => ApprovedScope, private readonly now = () => Date.now()) {
    this.approved = structuredClone(approved);
    this.approvalDigest = sha256(JSON.stringify(this.approved));
    if (!approved.clauses.length || !approved.instructions.length) throw new Error("approved scope needs policy and instruction sources");
    const clock = { now: () => new Date(this.now()).toISOString() }; const sink = memorySink();
    this.broker = new LocalBroker({ clock, sink });
    for (const clause of approved.clauses) parseRenown(clause.guidance);
    const template = approved.clauses.map(clause => scope(clause)).reduce((a, b) => orScope(a, b));
    const outcome = ground(template, { root }, this.broker, { clock, sink, principal: { principal: approved.principal, tool: "svrn-pi" } });
    if (!outcome.ok) throw new Error(`Harkness grounding failed: ${JSON.stringify(outcome.errors)}`);
    this.grounded = outcome.scope;
    this.binding = { run, principal: approved.principal, workspace: approved.workspace, scope: approved.id,
      policyDigest: compileTemplate(template).digest, groundingRevision: `${approved.revision}:${randomUUID()}:${outcome.scope.manifest.groundingRevision}` };
  }
  refresh(): void {
    this.assert({ binding: this.binding, method: "scope", request: "re-ground", params: {} });
    const template = this.approved.clauses.map(clause => scope(clause)).reduce((a, b) => orScope(a, b));
    const clock = { now: () => new Date(this.now()).toISOString() };
    const outcome = ground(template, { root: this.root }, this.broker, { clock, sink: memorySink(), principal: { principal: this.approved.principal, tool: "svrn-pi" } });
    if (!outcome.ok) throw new Error("Harkness re-grounding failed");
    this.grounded = outcome.scope;
    this.binding = { ...this.binding, groundingRevision: `${this.approved.revision}:${randomUUID()}:${outcome.scope.manifest.groundingRevision}` };
  }
  assert(call: Call): void {
    if (!this.broker.isCurrent(this.grounded.manifest.workspace.id, this.grounded.manifest.groundingRevision)) throw new Error("Harkness grounding was revoked");
    if (Object.keys(this.binding).some(key => this.binding[key as keyof ScopeBinding] !== call.binding[key as keyof ScopeBinding])) throw new Error("missing or stale Harkness scope binding");
    const current = this.current();
    if (sha256(JSON.stringify(current)) !== this.approvalDigest || sha256(JSON.stringify(this.approved)) !== this.approvalDigest || !Number.isFinite(Date.parse(current.expiresAt)) || Date.parse(current.expiresAt) <= this.now()) throw new Error("approved scope expired or was revoked");
  }
  allows(path: string, operation: "fs.read" | "fs.write" | "fs.create" | "fs.delete" | "proc.exec" = "fs.read"): void {
    this.assert({ binding: this.binding, method: "scope", request: "authorize-resource", params: {} });
    const decision = this.grounded.allows({ resource: path, operation });
    if (!decision.allowed) throw new ScopeDenied(`Harkness denied ${operation} on ${path}: ${decision.reason}`);
  }
  revoke(): void { this.broker.revoke(this.grounded.manifest.workspace.id); }
}
