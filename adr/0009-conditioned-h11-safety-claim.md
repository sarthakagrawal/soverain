# ADR-0009: The ts-js H11 safety claim is conditioned on grammar-valid input; the divergence taxonomy gains a third direction

## Status

accepted (2026-08-13)

## Context

r1-interfaces §3.1.2 pinned the ts-js host profile's safety obligation as a
universal: the scanner "may never expose possible program text as prose." Four
adversarial merge-gate iterations against that universal (C2, 2026-08-13)
established: (a) the obligation is achievable unconditionally for inputs the
ECMA-262 grammar accepts — the shipped scanner, verified by the differential
oracle (`conformance/renown-profiles/ts-scanner-oracle.ts`, ts.createSourceFile
comment-trivia reference, prose-never-grows), meets it there; (b) on
grammar-REJECTED inputs there exists a residue reachable only through
value-bucket division misreads of text that cannot be a working program, where
the conforming reading is undefined and "program text" is not well-defined
either. Commit 0bd7fbc shipped the conditioned claim ("… provided the input is
a program the ECMA grammar accepts") inside the module doc — a contract
amendment without ratification, flagged by the gate as a should-fix. Separately,
the frozen two-direction divergence taxonomy (`prose-hidden-as-opaque`,
`loud-failure`) forced entry [6] of `divergences-ts-js.json` to file a
grammar-rejected-input residue under a direction label that does not honestly
describe it.

## Decision

1. **r1 §3.1.2's obligation is amended to its conditioned form**: on any input
   accepted by the ECMA-262 grammar (as approximated by the oracle's reference
   parse), the scanner never classifies program bytes as prose — unconditional
   within that envelope, differential-oracle-verified. On grammar-rejected
   inputs the scanner's obligations are: never silently mis-resync (loud RN102
   is sanctioned), and publish every known residue in the divergence set.
2. **The divergence taxonomy gains a third sanctioned direction**:
   `grammar-rejected-residue` — a classification effect reachable only on
   inputs the reference grammar rejects, where no conforming reading exists.
   Entries carrying it must name the rejecting construct. Entry [6] is restated
   under this direction (rides the iteration-5 disclosure commit,
   `[ADR-0009]`).
3. The oracle (fixtures + real-world corpus + seeded dangerous-grammar sweep,
   alphabet including all ECMA line terminators per iteration 5) is the
   permanent conformance mechanism for this obligation; enumerated vectors are
   regression pins, not the verification method.

## Consequences

- The H11 artifact set for ts-js = divergence entries (three directions) + the
  oracle + the safety suite; the conditioned claim is the published one.
- Future host profiles (python's claim, R3+ profiles) state their safety
  obligations in this conditioned form from the start, each with a
  reference-differential mechanism where a reference exists.
- Guarded-path commits restating divergence entries under the new direction
  cite this ADR.
