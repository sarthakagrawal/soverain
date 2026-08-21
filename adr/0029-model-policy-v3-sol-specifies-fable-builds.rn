# ADR-0029: Model policy v3 — Opus orchestrates, sol specifies in renown, Fable builds

## Status

Accepted (user directive 2026-08-20)

## Context

PLAN v2 §8 (ADR-0023) set "design + review gates = Fable; ALL implementation =
gpt5.6 sol max on soverain-hetzner", with a recorded interim of Sonnet-5
executors for repo-side work. Live experience changed the picture: the box's
bounded host is an excellent *specification* environment (clean authority
snapshot per job, receipts, evidence mounted read-only) but routing all stack
engineering through it makes the box a single point of failure for the
program's own code — as the host-audit traversal defect demonstrated within
hours. Separately, the program's own operating law says consumers *demand* and
the stack *builds*; the demand queue is `.rn`. The model policy should mirror
that law rather than cut across it.

The user directive: "opus 5 is doing the orchestration, all requests by sol 5.6
max for what need to be built into the soverain2 stack are specified as written
renown documents, and all the engineering work in soverain2 is done by fable,
not sonnet."

## Decision

**Three roles, and the seam between two of them is renown.**

1. **Orchestration — Opus 5.** Planning, triage under the ADR-0024 bar,
   dispatch, gate adjudication, program bookkeeping, and the two viewers.

2. **Specification — sol (gpt-5.6-sol, xhigh) on soverain-hetzner.** Sol works
   the consumer side: characterizing consumers, mapping replicas, and deciding
   what a consumer needs from the stack. **Every request sol makes of the
   soverain2 stack is a written renown document** — a `.rn` capability demand
   (`fleet/capability-demand@1`) or characterization carrying the failing
   fixture, prohibition, acceptance command, and evidence. Sol does not write
   soverain2 stack code. Its output is specification, and specification is
   renown.

3. **Engineering — Fable.** All implementation inside soverain2 — packages,
   products, conformance, fleet, harness — is Fable's, executed through the
   dispatch harness (`--model claude-fable-5`). This supersedes the
   Sonnet-5 interim executor ruling (DECISIONS 2026-08-19) entirely; Sonnet-5
   is retired from this program.

**The seam:** sol writes `.rn` → the demand queue → Fable builds. The two model
tiers never share a working tree, and the artifact that crosses between them is
a renown document a human can read and rule on. This makes the demand queue
literally the interface, exactly as the operating law describes it.

**Acceptance independence is preserved:** whoever accepts work must not have
produced it. With Fable both authoring and gating, gate agents run fresh with
no session context and re-derive rather than trust (the R4 precedent), and
review-before-merge stays a distinct pass with its own prompt.

## Consequences

- Every dispatch in this program moves to `--model claude-fable-5`; the
  interim policy's automatic expiry at "Phase 0 + R4" is moot and withdrawn.
- The box stops being on the critical path for stack engineering. A box outage
  now delays specification, not construction — the failure mode that actually
  bit today.
- Sol job prompts are written to produce `.rn` deliverables only; any sol job
  that would touch stack code is rewritten as a demand document instead.
- Cost/latency: Fable executors are more expensive per task than Sonnet-5.
  Accepted deliberately — the user's stated priority is correctness of the
  stack and speed to real data.
- The wave-1 prompts already conform (they specify `.rn` characterization
  reports with embedded demand drafts and forbid stack edits); no rewrite
  needed.
