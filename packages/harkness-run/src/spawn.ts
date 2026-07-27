/**
 * Process hygiene under a grounded scope — the one seam a child process enters
 * the world through.
 *
 * Contract: specs/contracts/m3-interfaces.md §2.4 (binding, ADR-0006) — the
 * preflight order (HK001 on a template, `isCurrent` staleness, the audited
 * `proc.exec` decision), the hygiene rules (cwd pinned to the canonical root,
 * the eight-name `ENV_ALLOWLIST` plus the four `HARKNESS_*` bindings, no
 * inherited descriptors), `HARK_SHADOW` observe-only, and `superviseAgent` as
 * the single wrapper products and dispatch route agent runs through; §4 for
 * HK001/HK102. Normative: authority-model-1.0 §3 (advisory is a *cooperative
 * check*) and §4.1 (staleness and missing grants are denials with audit, never
 * throws).
 *
 * Advisory honesty, stated once and meant: nothing in this module contains a
 * child. The preflight decides whether the process is launched at all, and the
 * environment it is launched with is minimal and named — but once it runs, its
 * own filesystem behavior is not mediated in M3. That is what the CLI banner
 * says out loud, and it is why `HARK_SHADOW` exists: a denial that is recorded
 * and not enforced is an honest thing to ship, a denial that is claimed and not
 * enforced is not.
 */
import { spawnSync } from "node:child_process";

import { HarknessError, UNGROUNDED_SCOPE_ERROR } from "@soverain/harkness-core";
import type {
  AuditRecord,
  AuditSink,
  Broker,
  EnforcementMode,
  GroundedScope,
  ProposedAction,
  ProtectedManifest,
  ScopeDecision,
} from "@soverain/harkness-core";

// --- §2.4 the declared surface ----------------------------------------------

export interface SpawnRequest {
  readonly command: string;
  readonly args: readonly string[];
  readonly scope: GroundedScope;
  readonly broker: Broker;
  /** Request extras; filtered by the allowlist before the child sees them. */
  readonly env?: Readonly<Record<string, string>>;
  readonly stdio?: "inherit" | "pipe";
}

export interface SpawnReport {
  readonly ok: boolean;
  readonly exitCode: number | null;
  /** The audited `proc.exec` decision. */
  readonly preflight: ScopeDecision;
  /** `""` under `stdio: "inherit"`. */
  readonly stdout: string;
  readonly stderr: string;
}

export type SpawnOutcome =
  | { readonly ok: true; readonly report: SpawnReport }
  | { readonly ok: false; readonly preflight: ScopeDecision };

/**
 * Exactly the eight names §2.4 pins. Everything else in the parent environment
 * stops here — a secret the caller never meant to hand over is not handed over
 * because it happened to be exported.
 */
export const ENV_ALLOWLIST: readonly string[] = Object.freeze([
  "PATH",
  "HOME",
  "LANG",
  "LC_ALL",
  "TERM",
  "TMPDIR",
  "SOVERAIN_HOME",
  "HARK_SHADOW",
]);

export interface AgentRequest extends Omit<SpawnRequest, "command" | "args"> {
  readonly prompt: string;
  /** Default `"claude"`. */
  readonly agentCommand?: string;
  /** Default `["-p", prompt]`. */
  readonly agentArgs?: readonly string[];
}

/** Observe-only mode is opt-in and exact: the string `"1"`, nothing else. */
export function isShadow(env: Readonly<Record<string, string | undefined>>): boolean {
  return env?.["HARK_SHADOW"] === "1";
}

// --- pinned constants --------------------------------------------------------

/** M3 has exactly one mode (§0); M12's native mode reuses these types unchanged. */
const ENFORCEMENT: EnforcementMode = "advisory";

const EXEC_OPERATION = "proc.exec";

// --- the audit seam ----------------------------------------------------------

/**
 * `SpawnRequest` carries no sink — §2.4 declares it without one — so the trail
 * this module writes goes wherever the broker's does. A broker that publishes
 * its sink gets `"spawn"`/`"spawn-denied"` records alongside its own grounding
 * records; one that does not still gets the `"decision"` record, because that
 * one is appended by `scope.allows()` through the sink `ground()` was given.
 * Nothing here throws when the sink is absent: an audit gap is a defect, but a
 * spawn path that crashes because of one is a worse defect (§4.1 fail-closed).
 */
function sinkOf(broker: Broker): AuditSink | null {
  const published: unknown = (broker as { readonly sink?: unknown })?.sink;
  if (typeof published === "object" && published !== null && typeof (published as AuditSink).append === "function") {
    return published as AuditSink;
  }
  return null;
}

/** ISO-8601 UTC seconds, the `Clock` shape core injects everywhere else (§1.1). */
function now(): string {
  return `${new Date().toISOString().slice(0, 19)}Z`;
}

function audit(broker: Broker, record: AuditRecord): void {
  const sink = sinkOf(broker);
  if (sink === null) return;
  try {
    sink.append(Object.freeze(record));
  } catch {
    // A storage failure must not turn a decided spawn into an exception.
  }
}

function record(
  kind: "spawn" | "spawn-denied",
  manifest: ProtectedManifest,
  decision: ScopeDecision,
  command: string,
): AuditRecord {
  return {
    kind,
    timestamp: now(),
    policyDigest: manifest.policyDigest,
    workspaceIdentity: manifest.workspace.id,
    groundingRevision: manifest.groundingRevision,
    canonicalResourceDecision: `${EXEC_OPERATION} ${command} ${decision.allowed ? "allow" : "deny"} ${decision.reason}`,
    enforcement: ENFORCEMENT,
    shadowed: decision.shadowed,
    principalContext: manifest.principal,
  };
}

// --- preflight ---------------------------------------------------------------

/**
 * The §2.4.1(a) gate. A `ScopeTemplate` has a `paper` and no `allows`; a
 * `GroundedScope` has a frozen `manifest` and a total decision function. Being
 * handed the first where the second is required is programmer misuse, and it
 * is the single pinned throw in the whole harkness surface (§0).
 */
function requireGrounded(value: unknown): GroundedScope {
  const candidate = value as Partial<GroundedScope> | null | undefined;
  if (
    candidate === null ||
    candidate === undefined ||
    typeof candidate.allows !== "function" ||
    typeof candidate.manifest !== "object" ||
    candidate.manifest === null
  ) {
    throw new HarknessError("HK001", UNGROUNDED_SCOPE_ERROR);
  }
  return candidate as GroundedScope;
}

/** A denial the plan never got to weigh in on: the manifest itself is out of date. */
function staleDecision(manifest: ProtectedManifest, action: ProposedAction, shadowed: boolean): ScopeDecision {
  return Object.freeze({
    allowed: false,
    enforcement: ENFORCEMENT,
    shadowed,
    action: Object.freeze({ ...action }),
    canonical: null,
    reason: "stale-revision" as const,
    policyDigest: manifest.policyDigest,
    workspaceId: manifest.workspace.id,
    groundingRevision: manifest.groundingRevision,
  });
}

function shadowedCopy(decision: ScopeDecision): ScopeDecision {
  return Object.freeze({ ...decision, shadowed: true });
}

// --- hygiene -----------------------------------------------------------------

/**
 * §2.4.2. The child's environment is built up from nothing rather than filtered
 * down from the parent's, so a variable reaches it only by being named twice:
 * once in `ENV_ALLOWLIST` and once by whoever set it.
 */
function childEnv(manifest: ProtectedManifest, extras: Readonly<Record<string, string>>): Record<string, string> {
  const merged: Record<string, string | undefined> = { ...process.env, ...extras };
  const env: Record<string, string> = {};
  for (const name of ENV_ALLOWLIST) {
    const value = merged[name];
    if (typeof value === "string") env[name] = value;
  }
  env["HARKNESS_WORKSPACE"] = manifest.workspace.canonicalRoot;
  env["HARKNESS_POLICY_DIGEST"] = manifest.policyDigest;
  env["HARKNESS_ENFORCEMENT"] = manifest.enforcement;
  env["HARKNESS_REVISION"] = manifest.groundingRevision;
  return env;
}

// --- §2.4 spawnScoped --------------------------------------------------------

export function spawnScoped(request: SpawnRequest): SpawnOutcome {
  const scope = requireGrounded(request?.scope);
  const manifest = scope.manifest;
  const broker = request.broker;
  const command = request.command;
  const extras = request.env ?? {};
  const shadow = isShadow({ ...process.env, ...extras });
  const action: ProposedAction = { operation: EXEC_OPERATION, resource: command };

  // (b) staleness, before the plan is consulted: a manifest issued at a revision
  // the broker has moved past is not authority any more (§2.2.5).
  const current = broker.isCurrent(manifest.workspace.id, manifest.groundingRevision);
  const preflight = current ? scope.allows(action) : staleDecision(manifest, action, false);

  if (!preflight.allowed && !shadow) {
    audit(broker, record("spawn-denied", manifest, preflight, command));
    return { ok: false, preflight };
  }

  // §2.4.3: under shadow a denial is recorded and then *not* enforced. `allowed`
  // never changes — only whether the denial had an effect does.
  const effective = preflight.allowed ? preflight : shadowedCopy(preflight);
  if (!effective.allowed) audit(broker, record("spawn-denied", manifest, effective, command));

  const stdio = request.stdio ?? "pipe";
  const result = spawnSync(command, [...request.args], {
    cwd: manifest.workspace.canonicalRoot,
    env: childEnv(manifest, extras),
    stdio: stdio === "inherit" ? ["inherit", "inherit", "inherit"] : ["ignore", "pipe", "pipe"],
    encoding: "utf8",
  });

  if (result.error !== undefined && result.error !== null) {
    throw new HarknessError("HK102", `spawn failed after an allowed preflight: ${result.error.message}`, {
      cause: result.error,
    });
  }

  const report: SpawnReport = Object.freeze({
    ok: result.status === 0,
    exitCode: result.status,
    preflight: effective,
    stdout: stdio === "inherit" ? "" : (result.stdout ?? ""),
    stderr: stdio === "inherit" ? "" : (result.stderr ?? ""),
  });

  if (effective.allowed) audit(broker, record("spawn", manifest, effective, command));
  return { ok: true, report };
}

// --- §2.4.5 superviseAgent ---------------------------------------------------

/**
 * One seam for agent runs (§2.4.5). It adds no authority of its own — it is
 * `spawnScoped` with the agent's command shape — which is precisely the point:
 * M7's products and D2's dispatch wrap agents here, so there is exactly one
 * place where "an agent ran" becomes an audited event.
 */
export function superviseAgent(request: AgentRequest): SpawnOutcome {
  const command = request.agentCommand ?? "claude";
  const args = request.agentArgs ?? ["-p", request.prompt];
  const spawn: SpawnRequest = {
    command,
    args,
    scope: request.scope,
    broker: request.broker,
    ...(request.env === undefined ? {} : { env: request.env }),
    ...(request.stdio === undefined ? {} : { stdio: request.stdio }),
  };
  return spawnScoped(spawn);
}
