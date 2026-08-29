import { describe, expect, test } from "bun:test";
import {
  adrStatusIsAccepted,
  adrStatusIsProposed,
  adrStatusVerdict,
  validateAdrDiff,
} from "../hooks/check-adr";

// {<The append-only rule exists to keep a RATIFIED decision from being rewritten
//  under a reader's feet. It was never meant to reach a document that is still
//  Proposed — a design under an ADR-0044 §2 gate is amended IN PLACE by
//  construction, because the alternative (corrections appended below while the
//  superseded sentences stand) is the exact defect shape the ADR-0045 gate spent
//  three passes finding. These tests pin the narrowed rule and, more
//  importantly, pin the thing that must NOT become possible: unlocking an
//  Accepted ADR's body by flipping its own Status in the same commit.
//  ^invariant ^why ^hazard>}

const PROPOSED_ADR = `# ADR-9001: A design still under its gate

## Status

**Proposed — amended 2026-08-29 against the independent Fable verdict** and
awaiting the design gate. Per ADR-0044 §2 this document is a DESIGN.

## Context

Accepted practice elsewhere is irrelevant here.
`;

const ACCEPTED_ADR = `# ADR-9002: A ratified decision

## Status

Accepted (user directive 2026-08-20, quoted verbatim below)

## Context

An earlier draft was Proposed for a while.
`;

const SUPERSEDED_ADR = `# ADR-9003: An old decision

## Status

Superseded by ADR-9002.

## Context

Proposed originally in June.
`;

const BODY_MODIFYING_DIFF = `--- a/adr/9001-x.rn
+++ b/adr/9001-x.rn
@@ -10,7 +10,7 @@
-| a checkpoint's message | the message-writing blob | none |
+| a checkpoint's message | the message-writing blob | the commit header |
`;

const STATUS_ONLY_DIFF = `--- a/adr/9002-x.rn
+++ b/adr/9002-x.rn
@@ -3,3 +3,3 @@
-Proposed
+Accepted (user directive 2026-08-29)
`;

describe("adrStatusIsProposed — reads the Status section, not the whole document", () => {
  test("an ADR whose Status section says Proposed is amendable", () => {
    expect(adrStatusIsProposed(PROPOSED_ADR)).toBe(true);
  });

  test("an Accepted ADR is NOT amendable even though 'Proposed' appears in its body", () => {
    expect(adrStatusIsProposed(ACCEPTED_ADR)).toBe(false);
  });

  test("a Superseded ADR is NOT amendable even though 'Proposed' appears in its body", () => {
    expect(adrStatusIsProposed(SUPERSEDED_ADR)).toBe(false);
  });

  test("a document with no Status section at all is NOT amendable", () => {
    expect(adrStatusIsProposed("# ADR-9004\n\nProposed, sort of.\n")).toBe(false);
  });

  test("the word must be the Status verdict, not merely inside the Status prose", () => {
    // A ratified ADR that explains what it was proposed against must stay locked.
    const ratifiedButChatty = `# ADR-9005\n\n## Status\n\nAccepted. It was Proposed on the 3rd and gated on the 5th.\n\n## Context\n\nx\n`;
    expect(adrStatusIsProposed(ratifiedButChatty)).toBe(false);
  });
});

describe("validateAdrDiff — append-only, except for a document still Proposed", () => {
  test("a body modification is REFUSED when the ADR is not amendable", () => {
    const result = validateAdrDiff(BODY_MODIFYING_DIFF, { amendable: false });
    expect(result.valid).toBe(false);
    expect(result.errors[0]).toContain("append-only");
  });

  test("a body modification is REFUSED when no options are passed at all", () => {
    // The default must stay the strict rule: a caller that forgets to say
    // 'amendable' gets the guarantee, not the exception.
    const result = validateAdrDiff(BODY_MODIFYING_DIFF);
    expect(result.valid).toBe(false);
  });

  test("a body modification is ALLOWED when the ADR is still Proposed", () => {
    const result = validateAdrDiff(BODY_MODIFYING_DIFF, { amendable: true });
    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);
  });

  test("a Status-only change is allowed either way", () => {
    expect(validateAdrDiff(STATUS_ONLY_DIFF, { amendable: false }).valid).toBe(true);
    expect(validateAdrDiff(STATUS_ONLY_DIFF, { amendable: true }).valid).toBe(true);
  });
});

describe("the hazard: amendability is decided by the COMMITTED status, never the staged one", () => {
  test("flipping Accepted to Proposed in the same commit does not unlock the body", () => {
    // This is the attack the CLI's read of `git show HEAD:<file>` defends
    // against, expressed at the unit the CLI calls: the HEAD content is
    // Accepted, so the body diff must be refused no matter what the working
    // copy now claims about itself.
    const headSaysAccepted = adrStatusIsProposed(ACCEPTED_ADR);
    const workingCopyClaimsProposed = adrStatusIsProposed(PROPOSED_ADR);

    expect(workingCopyClaimsProposed).toBe(true);
    expect(headSaysAccepted).toBe(false);

    const result = validateAdrDiff(BODY_MODIFYING_DIFF, { amendable: headSaysAccepted });
    expect(result.valid).toBe(false);
  });
});

/**
 * {<The acceptance check used to be `grep -qi accepted` over the WHOLE ADR file,
 * which any document whose prose contains the word satisfied. ADR-0046 would
 * have passed it while still marked Proposed, because its own Context says "an
 * accepted ADR reference" — a document citing the rule it was written to answer
 * would have unlocked itself by describing it. These pin the narrowed read, and
 * pin the thing that must stay impossible: a document that is BOTH amendable
 * and referenceable. ^regression ^one-reader-two-questions>}
 */
describe("adrStatusIsAccepted — the same reader, the other question", () => {
  test("an Accepted ADR may be referenced", () => {
    expect(adrStatusIsAccepted(ACCEPTED_ADR)).toBe(true);
  });

  test("a Proposed ADR may NOT be referenced, however much prose says 'accepted'", () => {
    const proseSaysAccepted = `# ADR-9006\n\n## Status\n\nProposed, awaiting the gate.\n\n## Context\n\nADR-0003 requires an accepted ADR reference on any commit touching a guarded surface.\n`;
    expect(proseSaysAccepted).toContain("accepted");
    expect(adrStatusIsAccepted(proseSaysAccepted)).toBe(false);
    expect(adrStatusIsProposed(proseSaysAccepted)).toBe(true);
  });

  test("a Superseded ADR may not be referenced either", () => {
    expect(adrStatusIsAccepted(SUPERSEDED_ADR)).toBe(false);
  });

  test("a document with no Status section may not be referenced", () => {
    expect(adrStatusIsAccepted("# ADR-9007\n\nAccepted, obviously.\n")).toBe(false);
  });

  /**
   * {<The load-bearing one: amendable and referenceable must be MUTUALLY
   * EXCLUSIVE. A document that were both could be rewritten under the commits
   * that cite it, which is the guarantee the append-only rule exists to give.
   * ^invariant ^never-both>}
   */
  test("no document is ever both amendable and referenceable", () => {
    for (const adr of [PROPOSED_ADR, ACCEPTED_ADR, SUPERSEDED_ADR, "# x\n\nno status\n"]) {
      expect(adrStatusIsProposed(adr) && adrStatusIsAccepted(adr)).toBe(false);
    }
  });

  test("the verdict is one word, and it is the Status section's first", () => {
    expect(adrStatusVerdict(PROPOSED_ADR)).toBe("proposed");
    expect(adrStatusVerdict(ACCEPTED_ADR)).toBe("accepted");
    expect(adrStatusVerdict(SUPERSEDED_ADR)).toBe("superseded");
    expect(adrStatusVerdict("# x\n\nno status section\n")).toBeNull();
  });
});
